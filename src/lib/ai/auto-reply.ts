import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { generateReply } from './generate'
import { buildSystemPrompt } from './defaults'
import { latestUserMessage } from './query'
import { engineSendText } from '@/lib/flows/meta-send'
import { sendTextMessage } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string
  conversationId: string
  contactId: string
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string
}

/**
 * AI auto-reply for a freshly-arrived inbound message.
 *
 * Extends the auto-reply flow to support automated lead qualification
 * with structured notifications, pipeline deal creation, automatic tagging,
 * and direct WhatsApp notification to the main sales number.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs,
): Promise<void> {
  const { accountId, conversationId, contactId, configOwnerUserId } = args

  try {
    const db = supabaseAdmin()

    const config = await loadAiConfig(db, accountId)
    if (!config || !config.autoReplyEnabled) return

    // Stand down if another auto-responder is active
    const { data: autoResponders } = await db
      .from('automations')
      .select('id')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .in('trigger_type', ['new_message_received', 'keyword_match'])
      .limit(1)
    if (autoResponders && autoResponders.length > 0) return

    const { data: conv, error: convErr } = await db
      .from('conversations')
      .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr || !conv) return
    if (conv.assigned_agent_id) return // a human owns this thread
    if (conv.ai_autoreply_disabled) return // handed off / turned off here
    
    if (conv.ai_reply_count >= config.autoReplyMaxPerConversation) {
      // Disable auto-reply and transfer to unassigned/pending human queue
      await db
        .from('conversations')
        .update({
          ai_autoreply_disabled: true,
          assigned_agent_id: null,
          status: 'pending',
        })
        .eq('id', conversationId)

      // Fetch contact details
      const { data: contact } = await db
        .from('contacts')
        .select('phone, name')
        .eq('id', contactId)
        .maybeSingle()

      const customerPhone = contact?.phone || 'Unknown'
      const customerName = contact?.name || 'Unknown'

      // Send confirmation message to customer on WhatsApp
      await engineSendText({
        accountId,
        userId: configOwnerUserId,
        conversationId,
        contactId,
        text: `Our AI Assistant has reached its conversation limit. I have notified our sales team, and one of our product specialists will take over right here to help you shortly! Thank you! 🙏`
      })

      // Add a note to the contact timeline
      await db.from('contact_notes').insert({
        contact_id: contactId,
        account_id: accountId,
        user_id: configOwnerUserId,
        note_text: `⚠️ **AI Agent Handoff**: Max reply limit reached (${config.autoReplyMaxPerConversation} replies). Transferred to human agents.`,
      })

      // Send structured alert to the main sales number
      if (config.notificationPhone) {
        const { data: whatsappConfig } = await db
          .from('whatsapp_config')
          .select('*')
          .eq('account_id', accountId)
          .single()

        if (whatsappConfig) {
          const formattedAlert =
            `⚠️ **AUTO-REPLY LIMIT REACHED**\n\n` +
            `**Customer Name:**\n${customerName}\n\n` +
            `**Phone:**\n${customerPhone}\n\n` +
            `**Reason:**\nReached the maximum limit of ${config.autoReplyMaxPerConversation} replies without completion.\n\n` +
            `**Time:**\n${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`

          await sendTextMessage({
            phoneNumberId: whatsappConfig.phone_number_id,
            accessToken: decrypt(whatsappConfig.access_token),
            to: config.notificationPhone,
            text: formattedAlert
          }).catch((err) => console.error('[ai auto-reply] alert send failed:', err))
        }
      }
      return
    }

    const messages = await buildConversationContext(db, conversationId)
    if (messages.length === 0) return

    // Fetch contact details
    const { data: contact } = await db
      .from('contacts')
      .select('phone, name, company')
      .eq('id', contactId)
      .maybeSingle()

    const customerPhone = contact?.phone || 'Unknown'
    const customerName = contact?.name || 'Unknown'

    // Ground the reply in the account's knowledge base
    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      config,
      latestUserMessage(messages),
    )

    const systemPrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
      preferredLanguage: config.preferredLanguage,
    })

    // Execute with Retry Logic
    let parsed: any = null
    let error: any = null
    const maxRetries = config.retryCount ?? 2
    const startTime = Date.now()

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        parsed = await generateReply({
          config,
          systemPrompt,
          messages,
        })
        break
      } catch (err) {
        error = err
        console.warn(`[ai auto-reply] generation attempt ${attempt} failed:`, err)
        if (attempt === maxRetries) {
          throw err
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
      }
    }

    const latencyMs = Date.now() - startTime

    if (!parsed) return

    // Determine Handoff & Escalation conditions
    const isLeadQualifiedHandoff =
      parsed.handoff && parsed.handoffReason === 'Lead fully qualified'

    const shouldHandoff =
      parsed.handoff ||
      parsed.confidence < (config.confidenceThreshold ?? 0.6) ||
      !parsed.text

    if (shouldHandoff) {
      // 1. Escalation logic: disable auto-reply and mark pending for human
      await db
        .from('conversations')
        .update({
          ai_autoreply_disabled: true,
          assigned_agent_id: null,
          status: 'pending',
        })
        .eq('id', conversationId)

      // 2. Perform Handoff Actions based on type
      if (isLeadQualifiedHandoff) {
        const lead = parsed.leadInfo || {}
        
        // Update contact name/company if qualified
        const contactUpdates: Record<string, string> = {}
        if (lead.lead_name) contactUpdates.name = lead.lead_name
        if (lead.lead_business) contactUpdates.company = lead.lead_business
        if (Object.keys(contactUpdates).length > 0) {
          await db.from('contacts').update(contactUpdates).eq('id', contactId)
        }

        // Write lead summary note
        const leadNoteText =
          `🎯 **AI Lead Qualification Summary**\n` +
          Object.entries(lead)
            .map(([k, v]) => `- **${k.replace('lead_', '').toUpperCase()}**: ${v}`)
            .join('\n')

        await db.from('contact_notes').insert({
          contact_id: contactId,
          account_id: accountId,
          user_id: configOwnerUserId,
          note_text: leadNoteText,
        })

        // Create deal/lead in pipeline stage
        const { data: pipeline } = await db
          .from('pipelines')
          .select('id')
          .eq('user_id', configOwnerUserId)
          .limit(1)
          .maybeSingle()

        if (pipeline) {
          const { data: stage } = await db
            .from('pipeline_stages')
            .select('id')
            .eq('pipeline_id', pipeline.id)
            .order('position', { ascending: true })
            .limit(1)
            .maybeSingle()

          if (stage) {
            await db.from('deals').insert({
              user_id: configOwnerUserId,
              pipeline_id: pipeline.id,
              stage_id: stage.id,
              contact_id: contactId,
              conversation_id: conversationId,
              title: `${lead.lead_name || customerName} - New Lead`,
              value: parseFloat(lead.lead_budget) || 0,
              notes: `Location: ${lead.lead_location || ''}\nCategory: ${lead.lead_category || ''}\nProduct: ${lead.lead_product || ''}\nThickness: ${lead.lead_thickness || ''}\nSize: ${lead.lead_size || ''}\nQuantity: ${lead.lead_quantity || ''}\nCustom Design: ${lead.lead_custom || ''}\nDelivery Date: ${lead.lead_date || ''}\nCustomer Requirement: ${lead.lead_notes || ''}`,
              status: 'active'
            })
          }
        }

        // Apply Tags
        const tagsToApply = ['AI Lead']
        if (lead.lead_category) tagsToApply.push(lead.lead_category)

        for (const tagName of tagsToApply) {
          const { data: existingTag } = await db
            .from('tags')
            .select('id')
            .eq('user_id', configOwnerUserId)
            .eq('name', tagName)
            .maybeSingle()

          let tagId = existingTag?.id
          if (!tagId) {
            const { data: newTag } = await db
              .from('tags')
              .insert({
                user_id: configOwnerUserId,
                name: tagName,
                color: tagName === 'AI Lead' ? '#10b981' : '#3b82f6'
              })
              .select('id')
              .single()
            tagId = newTag?.id
          }

          if (tagId) {
            await db.from('contact_tags').insert({
              contact_id: contactId,
              tag_id: tagId
            }).catch(() => {}) // Safe ignore unique index collisions
          }
        }

        // Send confirmation message to customer on WhatsApp
        const customerConfirmation =
          `✅ Thank you for sharing your requirements.\n\n` +
          `Our AI Assistant has collected all the necessary information.\n` +
          `Your request has been forwarded to our sales team.\n` +
          `One of our product specialists will contact you shortly on WhatsApp.\n\n` +
          `Thank you for choosing Tokry. 😊`

        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text: customerConfirmation,
        })

        // Send structured WhatsApp notification to main number
        if (config.notificationPhone) {
          const { data: whatsappConfig } = await db
            .from('whatsapp_config')
            .select('*')
            .eq('account_id', accountId)
            .single()

          if (whatsappConfig) {
            const formattedLeadNotification =
              `🆕 **NEW LEAD RECEIVED**\n\n` +
              `**Customer Name:**\n${lead.lead_name || customerName}\n\n` +
              `**Phone:**\n${lead.lead_phone || customerPhone}\n\n` +
              `**Company:**\n${lead.lead_business || 'None'}\n\n` +
              `**Location:**\n${lead.lead_location || 'Not Specified'}\n\n` +
              `**Category:**\n${lead.lead_category || 'Not Specified'}\n\n` +
              `**Product:**\n${lead.lead_product || 'Not Specified'}\n\n` +
              `**Thickness:**\n${lead.lead_thickness || 'Not Specified'}\n\n` +
              `**Size:**\n${lead.lead_size || 'Not Specified'}\n\n` +
              `**Quantity:**\n${lead.lead_quantity || 'Not Specified'}\n\n` +
              `**Custom Design:**\n${lead.lead_custom || 'Not Specified'}\n\n` +
              `**Budget:**\n${lead.lead_budget || 'Not Specified'}\n\n` +
              `**Expected Delivery:**\n${lead.lead_date || 'Not Specified'}\n\n` +
              `**Customer Requirement:**\n${lead.lead_notes || 'None'}\n\n` +
              `**Lead Score:**\n⭐⭐⭐⭐☆\n\n` +
              `**Source:**\nWhatsApp AI\n\n` +
              `**Time:**\n${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`

            await sendTextMessage({
              phoneNumberId: whatsappConfig.phone_number_id,
              accessToken: decrypt(whatsappConfig.access_token),
              to: config.notificationPhone,
              text: formattedLeadNotification
            }).catch((err) => console.error('[ai auto-reply] notification send failed:', err))
          }
        }
      } else {
        // Standard handoff/escalation behavior
        const standardConfirmation =
          `Our support team has been notified. One of our agents will take over the conversation shortly to assist you. Thank you for your patience! 🙏`

        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text: standardConfirmation,
        })

        const handoffReason = parsed.handoffReason || (parsed.confidence < (config.confidenceThreshold ?? 0.6) ? 'Low AI confidence score' : 'Empty response')
        const summaryText =
          `🤖 **AI Agent Human Escalation Summary**\n` +
          `- **Intent**: ${parsed.intent}\n` +
          `- **Confidence**: ${parsed.confidence}\n` +
          `- **Language**: ${parsed.language}\n` +
          `- **Reason**: ${handoffReason}`

        await db.from('contact_notes').insert({
          contact_id: contactId,
          account_id: accountId,
          user_id: configOwnerUserId,
          note_text: summaryText,
        })

        // Alert main sales number of standard handoff
        if (config.notificationPhone) {
          const { data: whatsappConfig } = await db
            .from('whatsapp_config')
            .select('*')
            .eq('account_id', accountId)
            .single()

          if (whatsappConfig) {
            const formattedAlert =
              `⚠️ **HUMAN HANDOFF REQUESTED**\n\n` +
              `**Customer Name:**\n${customerName}\n\n` +
              `**Phone:**\n${customerPhone}\n\n` +
              `**Reason:**\n${handoffReason}\n\n` +
              `**Time:**\n${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`

            await sendTextMessage({
              phoneNumberId: whatsappConfig.phone_number_id,
              accessToken: decrypt(whatsappConfig.access_token),
              to: config.notificationPhone,
              text: formattedAlert
            }).catch((err) => console.error('[ai auto-reply] alert send failed:', err))
          }
        }
      }

      // Log Handoff Analytics
      if (config.loggingEnabled) {
        await db.from('ai_logs').insert({
          account_id: accountId,
          conversation_id: conversationId,
          provider: config.provider,
          model: config.model,
          latency_ms: latencyMs,
          confidence_score: parsed.confidence,
          detected_intent: parsed.intent,
          handoff_triggered: true,
        })
      }
      return
    }

    // Save Intent Classification onto the conversation
    if (parsed.intent) {
      await db
        .from('conversations')
        .update({ category: parsed.intent })
        .eq('id', conversationId)
    }

    // Lead Qualification: Save collected details to Contact fields / Notes
    if (parsed.leadInfo && Object.keys(parsed.leadInfo).length > 0) {
      const contactUpdates: Record<string, string> = {}
      if (parsed.leadInfo.lead_name) contactUpdates.name = parsed.leadInfo.lead_name
      if (parsed.leadInfo.lead_business) contactUpdates.company = parsed.leadInfo.lead_business

      if (Object.keys(contactUpdates).length > 0) {
        await db.from('contacts').update(contactUpdates).eq('id', contactId)
      }

      if (parsed.leadInfo.lead_category || parsed.leadInfo.lead_quantity) {
        const leadSummary =
          `🎯 **AI Lead Qualification Summary (Partial)**\n` +
          Object.entries(parsed.leadInfo)
            .map(([k, v]) => `- **${k.replace('lead_', '').toUpperCase()}**: ${v}`)
            .join('\n')

        await db.from('contact_notes').insert({
          contact_id: contactId,
          account_id: accountId,
          user_id: configOwnerUserId,
          note_text: leadSummary,
        })
      }
    }

    // Log Successful Interaction Analytics
    if (config.loggingEnabled) {
      await db.from('ai_logs').insert({
        account_id: accountId,
        conversation_id: conversationId,
        provider: config.provider,
        model: config.model,
        latency_ms: latencyMs,
        confidence_score: parsed.confidence,
        detected_intent: parsed.intent,
        handoff_triggered: false,
      })
    }

    // Atomically claim a reply slot and send response
    const { data: claimed, error: claimErr } = await db.rpc(
      'claim_ai_reply_slot',
      {
        conversation_id: conversationId,
        max_replies: config.autoReplyMaxPerConversation,
      },
    )
    if (claimErr) {
      console.error('[ai auto-reply] claim_ai_reply_slot failed:', claimErr)
      return
    }
    if (claimed !== true) return

    await engineSendText({
      accountId,
      userId: configOwnerUserId,
      conversationId,
      contactId,
      text: parsed.text,
    })
  } catch (err) {
    console.error('[ai auto-reply] dispatch failed:', err)
  }
}
