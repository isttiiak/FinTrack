import { createHash, timingSafeEqual } from 'node:crypto'

const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
} as const

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  })
}

function isAuthorized(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false
  const actualDigest = createHash('sha256').update(authHeader).digest()
  const expectedDigest = createHash('sha256').update(`Bearer ${expectedSecret}`).digest()
  return timingSafeEqual(actualDigest, expectedDigest)
}

/**
 * Vercel Serverless Function invoked on a schedule by cron-job.org to keep the
 * Supabase free-tier Postgres database active (preventing the 7-day inactivity pause).
 *
 * Route: GET /api/keep-alive
 * Auth:  Authorization: Bearer <CRON_SECRET>
 */
export async function GET(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET?.trim() ?? ''
  if (!cronSecret) {
    return jsonResponse({ ok: false, error: 'CRON_SECRET is not configured' }, 500)
  }

  if (!isAuthorized(request.headers.get('authorization'), cronSecret)) {
    return jsonResponse({ ok: false, error: 'Unauthorized' }, 401)
  }

  const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '')
    .trim()
    .replace(/\/+$/, '')
  const supabaseAnonKey = (
    process.env.SUPABASE_ANON_KEY ??
    process.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim()

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ ok: false, error: 'Supabase environment variables are missing' }, 500)
  }

  try {
    // Lightweight PostgREST query against Postgres. RLS on `profiles` ensures
    // zero rows are returned for the anon role while still executing a real DB query.
    const res = await fetch(`${supabaseUrl}/rest/v1/profiles?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })

    if (!res.ok) {
      return jsonResponse(
        { ok: false, error: 'Supabase ping failed', status: res.status },
        502,
      )
    }

    return jsonResponse({ ok: true, timestamp: new Date().toISOString() }, 200)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return jsonResponse({ ok: false, error: `Supabase ping error: ${message}` }, 502)
  }
}
