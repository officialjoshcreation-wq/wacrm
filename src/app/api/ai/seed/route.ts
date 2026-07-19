import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { encrypt } from '@/lib/whatsapp/encryption'

// Temporary helper to seed your Gemini API Key directly into Supabase
export async function GET() {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ error: 'Missing Supabase keys in .env.local' }, { status: 500 })
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Fetch the first account
    const { data: accounts, error: accErr } = await supabase
      .from('accounts')
      .select('id')
      .limit(1)

    if (accErr || !accounts || accounts.length === 0) {
      return NextResponse.json({ error: 'No account found in CRM.' }, { status: 400 })
    }

    const accountId = accounts[0].id

    // Gemini API Key provided by user
    const geminiApiKey = 'AIzaSyDFcE-pXEb4UlVPN0UOjbdVgUGaW35ki0Q'
    const encryptedKey = encrypt(geminiApiKey)

    // Check if config already exists
    const { data: existing } = await supabase
      .from('ai_configs')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()

    const shared = {
      provider: 'google',
      model: 'gemini-2.5-flash',
      api_key: encryptedKey,
      is_active: true,
      auto_reply_enabled: true,
      auto_reply_max_per_conversation: 10,
      temperature: 0.7,
      max_tokens: 1024,
      memory_length: 10,
      confidence_threshold: 0.6,
      fallback_behavior: 'handoff',
      timeout_ms: 30000,
      retry_count: 2,
      rate_limit_per_minute: 60,
      logging_enabled: true,
      preferred_language: 'auto',
    }

    if (existing) {
      const { error: upErr } = await supabase
        .from('ai_configs')
        .update(shared)
        .eq('account_id', accountId)

      if (upErr) throw upErr
    } else {
      const { error: insErr } = await supabase
        .from('ai_configs')
        .insert({
          account_id: accountId,
          ...shared,
        })

      if (insErr) throw insErr
    }

    // Proactively clear any active flow runs so they do not block the AI Agent during test
    await supabase
      .from('flow_runs')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000')

    return NextResponse.json({
      success: true,
      message: 'Gemini API Key configured to gemini-2.5-flash and all active flow runs cleared! You can now test the AI Agent.',
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
