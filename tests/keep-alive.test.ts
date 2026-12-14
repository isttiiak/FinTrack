import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../api/keep-alive'

describe('GET /api/keep-alive', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.CRON_SECRET
    delete process.env.SUPABASE_URL
    delete process.env.VITE_SUPABASE_URL
    delete process.env.SUPABASE_ANON_KEY
    delete process.env.VITE_SUPABASE_ANON_KEY
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it('returns 500 when CRON_SECRET is not configured', async () => {
    const res = await GET(new Request('https://example.com/api/keep-alive'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ ok: false, error: 'CRON_SECRET is not configured' })
  })

  it('returns 401 when Authorization header is missing or invalid', async () => {
    process.env.CRON_SECRET = 'super-secret-token'

    const missing = await GET(new Request('https://example.com/api/keep-alive'))
    expect(missing.status).toBe(401)

    const wrong = await GET(
      new Request('https://example.com/api/keep-alive', {
        headers: { Authorization: 'Bearer wrong-token' },
      }),
    )
    expect(wrong.status).toBe(401)
  })

  it('returns 500 when Supabase env vars are missing', async () => {
    process.env.CRON_SECRET = 'super-secret-token'

    const res = await GET(
      new Request('https://example.com/api/keep-alive', {
        headers: { Authorization: 'Bearer super-secret-token' },
      }),
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      ok: false,
      error: 'Supabase environment variables are missing',
    })
  })

  it('returns 200 and pings Supabase when authorized', async () => {
    process.env.CRON_SECRET = 'super-secret-token'
    process.env.VITE_SUPABASE_URL = 'https://demo.supabase.co/'
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key-123'

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('[]', { status: 200 }))

    const res = await GET(
      new Request('https://example.com/api/keep-alive', {
        headers: { Authorization: 'Bearer super-secret-token' },
      }),
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await res.json()) as { ok: boolean; timestamp: string }
    expect(body.ok).toBe(true)
    expect(typeof body.timestamp).toBe('string')

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://demo.supabase.co/rest/v1/profiles?select=id&limit=1',
      expect.objectContaining({
        method: 'GET',
        headers: {
          apikey: 'anon-key-123',
          Authorization: 'Bearer anon-key-123',
        },
        cache: 'no-store',
      }),
    )
  })

  it('returns 502 when Supabase returns a non-OK response', async () => {
    process.env.CRON_SECRET = 'super-secret-token'
    process.env.VITE_SUPABASE_URL = 'https://demo.supabase.co'
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key-123'

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('error', { status: 503 }))

    const res = await GET(
      new Request('https://example.com/api/keep-alive', {
        headers: { Authorization: 'Bearer super-secret-token' },
      }),
    )

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      ok: false,
      error: 'Supabase ping failed',
      status: 503,
    })
  })
})
