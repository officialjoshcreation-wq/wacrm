import { AiError, type AiConfig, type ChatMessage, type GenerateResult } from './types'
import { aiRequestTimeoutMs } from './defaults'
import { generateOpenAi } from './providers/openai'
import { generateAnthropic } from './providers/anthropic'
import { generateGoogle } from './providers/google'
import { generateGroq } from './providers/groq'
import { generateDeepSeek } from './providers/deepseek'
import { generateOpenRouter } from './providers/openrouter'
import { generateOllama } from './providers/ollama'

export interface GenerateArgs {
  config: AiConfig
  /** Fully-built system prompt (see `buildSystemPrompt`). */
  systemPrompt: string
  /** Recent conversation turns, oldest first. */
  messages: ChatMessage[]
}

/**
 * Generate the next reply from the account's configured provider.
 * Dispatches to the right adapter, then parses the XML-structured output.
 * Throws `AiError` on any provider/network failure.
 */
export async function generateReply(args: GenerateArgs): Promise<GenerateResult> {
  const { config, systemPrompt, messages } = args
  const timeoutMs = config.timeoutMs ?? aiRequestTimeoutMs()
  const providerArgs = {
    apiKey: config.apiKey,
    model: config.model,
    systemPrompt,
    messages,
    timeoutMs,
  }

  let raw: string
  switch (config.provider) {
    case 'openai':
      raw = await generateOpenAi(providerArgs)
      break
    case 'anthropic':
      raw = await generateAnthropic(providerArgs)
      break
    case 'google':
      raw = await generateGoogle(providerArgs)
      break
    case 'groq':
      raw = await generateGroq(providerArgs)
      break
    case 'deepseek':
      raw = await generateDeepSeek(providerArgs)
      break
    case 'openrouter':
      raw = await generateOpenRouter(providerArgs)
      break
    case 'ollama':
      raw = await generateOllama(providerArgs)
      break
    default:
      throw new AiError(`Unsupported AI provider: ${config.provider}`, {
        code: 'unsupported_provider',
        status: 400,
      })
  }

  return parseGeneration(raw)
}

/**
 * Parse the raw model output into structured intent, confidence, handoff status,
 * lead parameters, and the reply text itself. Extremely robust fallback handling.
 */
export function parseGeneration(raw: string): GenerateResult {
  // Extract content between <reply>...</reply>
  const replyMatch = raw.match(/<reply>([\s\S]*?)<\/reply>/i)
  const text = replyMatch ? replyMatch[1].trim() : raw.replace(/<[\s\S]*?>/g, '').trim()

  // Extract content between <analysis>...</analysis>
  const analysisMatch = raw.match(/<analysis>([\s\S]*?)<\/analysis>/i)
  const analysisContent = analysisMatch ? analysisMatch[1] : raw

  const getTag = (tag: string): string => {
    const m = analysisContent.match(new RegExp(`<${tag}>([\\s\\S]*?)<\/${tag}>`, 'i'))
    return m ? m[1].trim() : ''
  }

  const handoff = getTag('handoff').toLowerCase() === 'true'
  const handoffReason = getTag('handoff_reason')
  const confidence = parseFloat(getTag('confidence')) ?? 1.0
  const intent = getTag('intent') || 'Unknown'
  const language = getTag('language') || 'en'

  // Extract lead qualification parameters
  const leadInfo: Record<string, string> = {}
  const leadTags = [
    'lead_name',
    'lead_phone',
    'lead_business',
    'lead_location',
    'lead_category',
    'lead_product',
    'lead_size',
    'lead_thickness',
    'lead_quantity',
    'lead_custom',
    'lead_budget',
    'lead_date',
    'lead_notes',
  ]

  for (const tag of leadTags) {
    const val = getTag(tag)
    if (val) {
      leadInfo[tag] = val
    }
  }

  return {
    text,
    handoff,
    handoffReason: handoffReason || undefined,
    confidence: Number.isNaN(confidence) ? 1.0 : confidence,
    intent,
    language,
    leadInfo,
  }
}
