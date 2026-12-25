import { GROQ_MODELS, DEFAULT_GROQ_MODEL, GROQ_VISION_MODEL } from './constants'
import { hasAIConsent } from './aiPrivacy'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

// Free-tier requests can hang or get rate-limited — see TODO.md §1.2.
const REQUEST_TIMEOUT_MS = 30_000
const RETRYABLE_STATUSES = new Set([429, 503])
const DEFAULT_RETRY_DELAY_MS = 2_000
const MAX_RETRY_DELAY_MS = 10_000

export function getGroqKey(): string | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage.getItem('groq_api_key')?.trim() || null
}

export function clearGroqKey(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem('groq_api_key')
}

export function isGroqConfigured(): boolean {
  return !!getGroqKey()
}

export function isAIEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem('pencekeep_ai_enabled') !== 'false'
}

export function isAIReady(): boolean {
  return isAIEnabled() && isGroqConfigured() && hasAIConsent()
}

// The active model is user-configurable (Settings → AI Insights), not hardcoded —
// see TODO.md §1.1. Falls back to the default if the stored id isn't in GROQ_MODELS
// (e.g. this app shipped a new list after the stored model was itself decommissioned).
export function getGroqModel(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_GROQ_MODEL
  const stored = localStorage.getItem('groq_model')?.trim()
  if (stored && GROQ_MODELS.some((m) => m.id === stored)) return stored
  return DEFAULT_GROQ_MODEL
}

export function setGroqModel(modelId: string): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem('groq_model', modelId)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Groq's exact error shape for a retired model isn't pinned down here (no live
// verification from this environment) — matched defensively against a 404 and
// against the error body's code/message containing any of the phrasings Groq
// has used for "this model doesn't exist/was decommissioned".
function isModelUnavailable(status: number, body: unknown): boolean {
  if (status === 404) return true
  const error = (body as { error?: { message?: string; code?: string } } | undefined)?.error
  const text = `${error?.code ?? ''} ${error?.message ?? ''}`.toLowerCase()
  return (
    text.includes('decommission')
    || text.includes('model_not_found')
    || text.includes('does not exist')
    || text.includes('not supported')
  )
}

export interface GroqMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface GroqTool {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface GroqRequestOpts {
  maxTokens?: number
  temperature?: number
  signal?: AbortSignal
  history?: GroqMessage[]
  reasoningEffort?: 'low' | 'medium' | 'high'
  tool?: GroqTool
  model?: string // instead of the one chosen in Settings
  image?: string // data URL, only for GROQ_VISION_MODEL
  json?: boolean
  timeoutMs?: number
  // How long the caller is willing to wait out a rate limit. onWait gets the
  // wait when it starts and 0 when it ends, so the UI can say what is happening.
  maxWaitMs?: number
  onWait?: (ms: number) => void
}

interface RequestController {
  controller: AbortController
  didTimeout: () => boolean
  cleanup: () => void
}

function createRequestController(externalSignal?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): RequestController {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason)
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort()
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    },
  }
}

async function requestOnce(
  key: string,
  model: string,
  system: string,
  user: string,
  opts?: GroqRequestOpts,
  stream = false,
): Promise<{ res: Response; reqCtrl: RequestController }> {
  const reqCtrl = createRequestController(opts?.signal, opts?.timeoutMs)
  try {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: reqCtrl.controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...(opts?.history ?? []),
          {
            role: 'user',
            content: opts?.image
              ? [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: opts.image } }]
              : user,
          },
        ],
        temperature: opts?.temperature ?? 0.35,
        max_tokens: opts?.maxTokens ?? 700,
        // GPT-OSS spends max_tokens on hidden reasoning first; "low" leaves room for the answer
        ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: opts?.reasoningEffort ?? 'low' } : {}),
        ...(model === GROQ_VISION_MODEL ? { reasoning_effort: 'none' } : {}),
        ...(opts?.json ? { response_format: { type: 'json_object' } } : {}),
        ...(opts?.tool
          ? { tools: [{ type: 'function', function: opts.tool }], tool_choice: 'auto', parallel_tool_calls: false }
          : {}),
        ...(stream ? { stream: true } : {}),
      }),
    })
    return { res, reqCtrl }
  } catch (err) {
    reqCtrl.cleanup()
    if (opts?.signal?.aborted) {
      throw err instanceof Error ? err : new DOMException('Aborted', 'AbortError')
    }
    if (reqCtrl.didTimeout() || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new Error('The AI took too long to respond (30s timeout). Try again.', { cause: err })
    }
    throw new Error('Could not reach Groq. Check your internet connection and try again.', { cause: err })
  }
}

// Groq's rate-limit headers aren't readable from the browser (CORS), but the
// error text says how long to wait: "Please try again in 1m2.5s"
export function parseRetryDelayMs(message: string | undefined): number | null {
  const m = /try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i.exec(message ?? '')
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  const last = Number(m[3] ?? 0) * (m[4] === 'ms' ? 1 : 1000)
  return Math.ceil(Number(m[1] ?? 0) * 3_600_000 + Number(m[2] ?? 0) * 60_000 + last)
}

async function rateLimitDelayMs(res: Response): Promise<number | null> {
  const body = await res.clone().json().catch(() => undefined)
  return parseRetryDelayMs((body as { error?: { message?: string } } | undefined)?.error?.message)
}

async function fetchWithRetry(
  key: string,
  model: string,
  system: string,
  user: string,
  opts?: GroqRequestOpts,
  stream = false,
): Promise<{ res: Response; reqCtrl: RequestController }> {
  let attempt = await requestOnce(key, model, system, user, opts, stream)
  let waitBudget = opts?.maxWaitMs ?? 0

  // One retry on rate-limit / transient overload, honoring Retry-After when Groq sends it.
  // A caller that allows waiting gets up to three, as the first wait can fall just short.
  const maxRetries = opts?.maxWaitMs ? 3 : 1
  for (let retry = 0; retry < maxRetries && RETRYABLE_STATUSES.has(attempt.res.status); retry++) {
    const retryAfterHeader = attempt.res.headers.get('retry-after')
    const retryAfterMs = retryAfterHeader ? Number(retryAfterHeader) * 1000 : NaN
    let delay = Number.isFinite(retryAfterMs)
      ? Math.min(Math.max(retryAfterMs, 0), MAX_RETRY_DELAY_MS)
      : DEFAULT_RETRY_DELAY_MS
    const asked = attempt.res.status === 429 ? await rateLimitDelayMs(attempt.res) : null
    const waitOut = asked !== null && asked > delay
    if (waitOut) {
      // Retrying sooner than Groq asks can only fail again
      if (asked > waitBudget) return attempt
      delay = asked + 500
      waitBudget -= delay
      opts?.onWait?.(delay)
    }
    attempt.reqCtrl.cleanup()
    await sleep(delay)
    if (waitOut) opts?.onWait?.(0)
    if (opts?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    attempt = await requestOnce(key, model, system, user, opts, stream)
  }

  return attempt
}

async function handleErrorResponse(res: Response, fixedModel = false): Promise<never> {
  const body = await res.json().catch(() => undefined)
  if (isModelUnavailable(res.status, body)) {
    if (fixedModel) throw new Error("Groq has changed the model that reads photos, so this isn't available right now.")
    throw new Error('This AI model is no longer available. Pick a different one in Settings → AI Insights.')
  }
  if (res.status === 429) {
    const wait = parseRetryDelayMs((body as { error?: { message?: string } } | undefined)?.error?.message)
    const minutes = Math.ceil((wait ?? 0) / 60_000)
    throw new Error(
      minutes > 1
        ? `You have reached Groq's free limit. Try again in about ${minutes >= 90 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`}.`
        : 'Free-tier rate limit hit. Try again in a minute.',
    )
  }
  if (res.status === 503) {
    throw new Error('Groq is temporarily overloaded. Try again shortly.')
  }
  const message = (body as { error?: { message?: string } } | undefined)?.error?.message
  const lower = (message ?? '').toLowerCase()
  if (
    res.status === 413 ||
    lower.includes('request too large') ||
    lower.includes('tokens per minute') ||
    lower.includes('context_length')
  ) {
    throw new Error(
      'That request exceeded Groq free-tier size limits. Try switching scope to "This Year" or "Selected Month", or clear older chat messages.',
    )
  }
  throw new Error(message ?? `Groq error (HTTP ${res.status})`)
}

// Extracts the answer text from a successful (res.ok) response. Returns
// null instead of throwing when the model produced no usable content, so
// the caller can decide whether to retry before giving up.
async function extractContent(res: Response): Promise<{ content: string } | { emptyReason: 'length' | 'other' }> {
  const data = await res.json()
  const content: string = data.choices?.[0]?.message?.content?.trim() ?? ''
  if (content) return { content }
  const finishReason = data.choices?.[0]?.finish_reason
  return { emptyReason: finishReason === 'length' ? 'length' : 'other' }
}

export async function groqChat(
  system: string,
  user: string,
  opts?: GroqRequestOpts,
): Promise<string> {
  const key = getGroqKey()
  if (!key) throw new Error('No Groq API key. Go to Settings → AI Insights → add your free Groq key.')
  const model = opts?.model ?? getGroqModel()

  let { res, reqCtrl } = await fetchWithRetry(key, model, system, user, opts, false)
  let result: { content: string } | { emptyReason: 'length' | 'other' }
  try {
    if (!res.ok) {
      await handleErrorResponse(res, Boolean(opts?.model))
    }
    result = await extractContent(res)
  } finally {
    reqCtrl.cleanup()
  }
  if ('content' in result) return result.content

  // GPT-OSS's reasoning models (the current default/only Groq models — see
  // TODO.md §1.1) put hidden chain-of-thought in a separate `reasoning`
  // field before writing the actual answer into `content`. On a
  // token-hungry prompt they can burn the entire max_tokens budget on that
  // reasoning and never get to write anything into `content` — confirmed
  // live (Goal Planner, 2026-09-04): HTTP 200, `content: ""`,
  // finish_reason "length". It's not consistently reproducible (the same
  // prompt sometimes answers fine, sometimes doesn't — also confirmed
  // live), so one retry with extra token headroom clears it more often
  // than not, before bothering the user with an error. Only retried for
  // the "ran out of room" case — an actually-empty answer with a normal
  // finish_reason is a different, probably-not-transient problem.
  if (result.emptyReason === 'length' && !opts?.image) {
    const retry = await fetchWithRetry(key, model, system, user, { ...opts, maxTokens: (opts?.maxTokens ?? 700) + 400 }, false)
    res = retry.res
    reqCtrl = retry.reqCtrl
    try {
      if (res.ok) {
        result = await extractContent(res)
        if ('content' in result) return result.content
      }
    } finally {
      reqCtrl.cleanup()
    }
  }

  // Previously `?? 'No response received.'` only caught null/undefined, so
  // an empty string silently became the "successful" result — the Run
  // button would just go back to idle with no error and no result, the
  // worst possible outcome. Thrown as a real error instead so it surfaces
  // through the same error UI every feature already has.
  throw new Error(
    result.emptyReason === 'length'
      ? 'The AI ran out of room "thinking" before finishing an answer, even after a retry. Try again, or switch to a smaller/simpler question.'
      : 'No response received from Groq. Try again.',
  )
}

// Offers the model one function and returns the arguments it chose, or null if
// it answered without calling it. Only waits out a rate limit if the caller
// passes maxWaitMs.
export async function groqToolCall(
  system: string,
  user: string,
  tool: GroqTool,
  opts?: GroqRequestOpts,
): Promise<unknown> {
  const key = getGroqKey()
  if (!key) throw new Error('No Groq API key.')
  const send = opts?.maxWaitMs ? fetchWithRetry : requestOnce
  const request = { temperature: 0, timeoutMs: 12_000, ...opts, tool }
  let { res, reqCtrl } = await send(key, getGroqModel(), system, user, request)
  if (res.status === 400) {
    // Groq answers 400 when the model writes a malformed or cut-off call, which
    // is usually fine on a second go with more room
    reqCtrl.cleanup()
    ;({ res, reqCtrl } = await send(key, getGroqModel(), system, user, {
      ...request,
      maxTokens: (opts?.maxTokens ?? 700) + 300,
    }))
  }
  try {
    if (!res.ok) await handleErrorResponse(res)
    const data = await res.json()
    const call = data.choices?.[0]?.message?.tool_calls?.[0]?.function
    if (call?.name !== tool.name) return null
    return JSON.parse(call.arguments)
  } finally {
    reqCtrl.cleanup()
  }
}

type ChatExtractResult = { content: string } | { emptyReason: 'length' | 'other' }

async function readSseStream(
  res: Response,
  reqCtrl: RequestController,
  onDelta: (chunk: string) => void,
  externalSignal?: AbortSignal,
): Promise<ChatExtractResult> {
  if (!res.body) {
    return extractContent(res)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let accumulated = ''
  let finishReason: string | null | undefined

  const processLine = (rawLine: string): boolean => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (!line.startsWith('data:')) return false
    const payload = line.slice(5).trim()
    if (!payload) return false
    if (payload === '[DONE]') return true

    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>
      }
      const choice = parsed.choices?.[0]
      if (choice?.finish_reason) finishReason = choice.finish_reason
      const delta = choice?.delta?.content
      if (typeof delta === 'string' && delta.length > 0) {
        accumulated += delta
        onDelta(delta)
      }
    } catch {
      // Ignore malformed SSE JSON chunks rather than aborting the stream
    }
    return false
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let nlIdx: number
      while ((nlIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nlIdx)
        buffer = buffer.slice(nlIdx + 1)
        if (processLine(line)) {
          await reader.cancel().catch(() => {})
          buffer = ''
          break
        }
      }
    }
    buffer += decoder.decode()
    if (buffer) {
      for (const line of buffer.split('\n')) {
        if (processLine(line)) break
      }
    }
  } catch (err) {
    if (externalSignal?.aborted) {
      throw err instanceof Error ? err : new DOMException('Aborted', 'AbortError')
    }
    if (reqCtrl.didTimeout() || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new Error('The AI took too long to respond (30s timeout). Try again.', { cause: err })
    }
    throw new Error('Could not reach Groq. Check your internet connection and try again.', { cause: err })
  } finally {
    reader.releaseLock()
  }

  const trimmed = accumulated.trim()
  if (trimmed) return { content: trimmed }
  return { emptyReason: finishReason === 'length' ? 'length' : 'other' }
}

export async function groqChatStream(
  system: string,
  user: string,
  onDelta: (chunk: string) => void,
  opts?: GroqRequestOpts,
): Promise<string> {
  const key = getGroqKey()
  if (!key) throw new Error('No Groq API key. Go to Settings → AI Insights → add your free Groq key.')
  const model = getGroqModel()

  let { res, reqCtrl } = await fetchWithRetry(key, model, system, user, opts, true)
  let result: ChatExtractResult
  try {
    if (!res.ok) {
      await handleErrorResponse(res)
    }
    result = await readSseStream(res, reqCtrl, onDelta, opts?.signal)
  } finally {
    reqCtrl.cleanup()
  }
  if ('content' in result) return result.content

  if (result.emptyReason === 'length') {
    const retry = await fetchWithRetry(key, model, system, user, { ...opts, maxTokens: (opts?.maxTokens ?? 700) + 400 }, true)
    res = retry.res
    reqCtrl = retry.reqCtrl
    try {
      if (res.ok) {
        const retryResult = await readSseStream(res, reqCtrl, onDelta, opts?.signal)
        if ('content' in retryResult) return retryResult.content
      }
    } finally {
      reqCtrl.cleanup()
    }
  }

  throw new Error(
    result.emptyReason === 'length'
      ? 'The AI ran out of room "thinking" before finishing an answer, even after a retry. Try again, or switch to a smaller/simpler question.'
      : 'No response received from Groq. Try again.',
  )
}

// Lightweight connectivity check used by Settings → AI Insights → "Test key".
export async function testGroqConnection(
  overrideKey?: string,
  opts?: { signal?: AbortSignal },
): Promise<{ model: string; latencyMs: number }> {
  const key = overrideKey?.trim() || getGroqKey()
  if (!key) throw new Error('Enter a Groq API key first.')
  const model = getGroqModel()
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const { res, reqCtrl } = await requestOnce(
    key,
    model,
    'Reply with OK.',
    'ping',
    { maxTokens: 64, temperature: 0, signal: opts?.signal },
    false,
  )
  try {
    if (!res.ok) {
      await handleErrorResponse(res)
    }
    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    return { model, latencyMs: Math.max(1, Math.round(endedAt - startedAt)) }
  } finally {
    reqCtrl.cleanup()
  }
}

// Convenience: single-turn with no system prompt
export async function groqAsk(prompt: string, opts?: { maxTokens?: number }): Promise<string> {
  return groqChat('You are a concise personal finance assistant. Be specific and practical.', prompt, opts)
}
