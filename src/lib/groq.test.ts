import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groqChatStream } from '@/lib/groq'

function makeStorageMock(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => { store.delete(k) },
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
  }
}

function makeSseResponse(chunks: string[], status = 200, headers: Record<string, string> = {}): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream', ...headers },
  })
}

describe('groqChatStream', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorageMock())
    localStorage.setItem('groq_api_key', 'test-groq-key')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('throws missing-key error when groq_api_key is not configured', async () => {
    localStorage.removeItem('groq_api_key')
    await expect(groqChatStream('sys', 'user', () => {})).rejects.toThrow('No Groq API key')
  })

  it('streams multi-chunk SSE payloads split across lines and CRLF endings', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\r\n\r\n',
        'data: {"choices":[{"delta":{"content":" wor',
        'ld!"}}]}\n\ndata: [DONE]\n\n',
      ]),
    )
    vi.stubGlobal('fetch', fetchMock)

    const deltas: string[] = []
    const full = await groqChatStream('sys prompt', 'user prompt', (chunk) => deltas.push(chunk))

    expect(deltas).toEqual(['Hello', ' world!'])
    expect(full).toBe('Hello world!')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(body.stream).toBe(true)
  })

  it('retries once on 429 honoring retry-after: 0 and then streams', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
        status: 429,
        headers: { 'retry-after': '0' },
      }))
      .mockResolvedValueOnce(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Recovered"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
    vi.stubGlobal('fetch', fetchMock)

    const deltas: string[] = []
    const full = await groqChatStream('sys', 'user', (c) => deltas.push(c))

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(deltas).toEqual(['Recovered'])
    expect(full).toBe('Recovered')
  })

  it('throws retired-model message on 404 or decommissioned model error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'model_decommissioned', message: 'Model decommissioned' } }), {
        status: 400,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(groqChatStream('sys', 'user', () => {})).rejects.toThrow(
      'This AI model is no longer available',
    )
  })

  it('retries once with increased max_tokens when stream ends empty with finish_reason length', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeSseResponse([
          'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
      .mockResolvedValueOnce(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Completed after retry"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
    vi.stubGlobal('fetch', fetchMock)

    const deltas: string[] = []
    const full = await groqChatStream('sys', 'user', (c) => deltas.push(c), { maxTokens: 500 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string)
    expect(secondBody.max_tokens).toBe(900)
    expect(full).toBe('Completed after retry')
    expect(deltas).toEqual(['Completed after retry'])
  })
})
