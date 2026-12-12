import { errorResponse, noStore } from "@/lib/server/api"
import { checkProviderAccess } from "@/lib/server/provider-auth"
import { readQwenConfig } from "@/lib/server/qwen"
import { clientKey, rateLimit } from "@/lib/server/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Non-secret Qwen configuration summary. Powers the Settings screen.
 *
 * The former `?probe=1` live credential check was removed: an unauthenticated
 * request must not be able to trigger paid-provider calls or learn provider
 * configuration. `probe` is always null; verify credentials with a real,
 * authorised transcription/answer request instead.
 */
export async function GET(request: Request) {
  const limit = rateLimit(clientKey(request, "qwen-status"), 30, 60_000)
  if (!limit.allowed) {
    return errorResponse(429, "RATE_LIMITED", "Too many status requests.", {
      retryAfterSeconds: limit.retryAfterSeconds,
    })
  }

  const denied = checkProviderAccess(request)
  if (denied) return errorResponse(denied.status, denied.code, denied.message)

  const cfg = readQwenConfig()
  if (!cfg.ok) {
    return noStore({
      configured: false,
      missing: cfg.missing,
      provider: "Qwen",
      region: process.env.QWEN_REGION ?? "unset",
      asrModel: process.env.QWEN_ASR_MODEL ?? "unset",
      textModel: process.env.QWEN_TEXT_MODEL ?? "unset",
      workspaceConfigured: Boolean(process.env.QWEN_WORKSPACE_ID),
      probe: null,
    })
  }

  return noStore({
    configured: true,
    missing: [] as string[],
    provider: "Qwen",
    region: cfg.config.region,
    asrModel: cfg.config.asrModel,
    textModel: cfg.config.textModel,
    workspaceConfigured: Boolean(cfg.config.workspaceId),
    probe: null,
  })
}
