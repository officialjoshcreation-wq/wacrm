import { AiError } from '../types'
import {
  mergeConsecutive,
  toNetworkError,
  type ProviderArgs,
} from './shared'

interface OllamaResponse {
  message?: { content?: string }
}

/**
 * Call Ollama's local chat API endpoint.
 * apiKey is used as the custom URL endpoint (e.g. http://localhost:11434).
 */
export async function generateOllama(args: ProviderArgs): Promise<string> {
  const { apiKey, model, systemPrompt, messages, timeoutMs } = args

  // If apiKey looks like a URL, use it; otherwise default to local instance.
  const baseUrl =
    apiKey && (apiKey.startsWith('http://') || apiKey.startsWith('https://'))
      ? apiKey.replace(/\/$/, '')
      : 'http://localhost:11434'

  const url = `${baseUrl}/api/chat`

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...mergeConsecutive(messages),
        ],
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new AiError(
      `Ollama returned error (${res.status})${text ? `: ${text}` : ''}`,
      {
        code: 'provider_error',
        status: 502,
      },
    )
  }

  const data = (await res.json().catch(() => null)) as OllamaResponse | null
  const text = data?.message?.content
  if (!text || typeof text !== 'string' || !text.trim()) {
    throw new AiError('Ollama returned an empty response.', {
      code: 'empty_response',
    })
  }
  return text.trim()
}
