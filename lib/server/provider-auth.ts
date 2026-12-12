import "server-only"

/**
 * Access guard for paid-provider routes (Qwen answer / transcribe / status).
 *
 * Hader is local-first and has no user-account auth, so this is a shared-key
 * guard, following the loopback pattern in lib/context/local-model.ts:
 *
 * - If HADER_ACCESS_KEY is set (server-only, never NEXT_PUBLIC), every request
 *   must send it as `x-hader-key` or `Authorization: Bearer <key>`.
 * - If it is unset in production (NODE_ENV or VERCEL_ENV is "production"),
 *   requests fail closed with 503 — except a loopback local installation
 *   (localhost / 127.0.0.1 / [::1], not on Vercel; POSTs must also be
 *   same-origin), so running Hader on your own machine keeps working.
 * - If it is unset outside production, local development is allowed.
 *
 * Tradeoff: the browser client does not send a key, so a public deployment
 * must either stay local-only / behind platform access control, or gain a
 * key-entry UI before paid providers are enabled there. Failing closed is
 * deliberate: an unauthenticated paid-provider proxy is not an option.
 */

export type ProviderAccessDenial = { status: number; code: string; message: string }

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function isLoopbackLocalRequest(request: Request): boolean {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false
  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return false
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return false
  // Same-origin check for state-changing requests, as in isLocalRequest().
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin) return false
  return true
}

/** Returns null when the request may proceed, or a denial to return as-is. */
export function checkProviderAccess(request: Request): ProviderAccessDenial | null {
  const key = process.env.HADER_ACCESS_KEY?.trim()
  if (key) {
    const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? ""
    const supplied = request.headers.get("x-hader-key") ?? bearer
    if (safeEqual(supplied, key)) return null
    return { status: 401, code: "UNAUTHORIZED", message: "A valid access key is required." }
  }

  const production =
    process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production"
  if (!production) return null
  if (isLoopbackLocalRequest(request)) return null
  return {
    status: 503,
    code: "PROVIDER_ACCESS_NOT_CONFIGURED",
    message:
      "Paid-provider routes are disabled until HADER_ACCESS_KEY is configured on the server.",
  }
}
