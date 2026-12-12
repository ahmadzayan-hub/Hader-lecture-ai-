import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
vi.mock("server-only", () => ({}))
import { GET as qwenStatus } from "@/app/api/qwen/status/route"
import { checkProviderAccess } from "@/lib/server/provider-auth"

const req = (url: string, init: RequestInit = {}) => new Request(url, init)

beforeEach(() => {
  vi.stubEnv("HADER_ACCESS_KEY", "")
  vi.stubEnv("NODE_ENV", "test")
  vi.stubEnv("VERCEL", "")
  vi.stubEnv("VERCEL_ENV", "")
  vi.stubEnv("HADER_PAID_PROVIDERS", "0")
  vi.stubGlobal("fetch", vi.fn())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("provider access guard", () => {
  it("allows local development when no key is configured", () => {
    expect(checkProviderAccess(req("https://hader.example/api/ai/answer", { method: "POST" }))).toBeNull()
  })

  it("fails closed in production when no key is configured", () => {
    vi.stubEnv("NODE_ENV", "production")
    const denied = checkProviderAccess(
      req("https://hader.example/api/asr/transcribe", { method: "POST", headers: { origin: "https://hader.example" } }),
    )
    expect(denied?.status).toBe(503)
    expect(denied?.code).toBe("PROVIDER_ACCESS_NOT_CONFIGURED")
  })

  it("still allows a loopback local installation in production", () => {
    vi.stubEnv("NODE_ENV", "production")
    expect(
      checkProviderAccess(
        req("http://localhost:3000/api/asr/transcribe", {
          method: "POST",
          headers: { origin: "http://localhost:3000" },
        }),
      ),
    ).toBeNull()
    // Cross-origin loopback POSTs are not a local installation.
    expect(
      checkProviderAccess(
        req("http://localhost:3000/api/asr/transcribe", {
          method: "POST",
          headers: { origin: "https://evil.example" },
        }),
      )?.status,
    ).toBe(503)
    // The loopback allowance never applies on Vercel.
    vi.stubEnv("VERCEL", "1")
    expect(checkProviderAccess(req("http://localhost:3000/api/qwen/status"))?.status).toBe(503)
  })

  it("enforces the key whenever one is set", () => {
    vi.stubEnv("HADER_ACCESS_KEY", "test-access-key")
    expect(checkProviderAccess(req("http://localhost:3000/api/qwen/status"))?.status).toBe(401)
    expect(
      checkProviderAccess(req("http://localhost:3000/api/qwen/status", { headers: { "x-hader-key": "wrong" } }))
        ?.status,
    ).toBe(401)
    expect(
      checkProviderAccess(
        req("http://localhost:3000/api/qwen/status", { headers: { "x-hader-key": "test-access-key" } }),
      ),
    ).toBeNull()
    expect(
      checkProviderAccess(
        req("http://localhost:3000/api/qwen/status", { headers: { authorization: "Bearer test-access-key" } }),
      ),
    ).toBeNull()
  })

  it("status route ignores ?probe=1 and never calls the provider", async () => {
    const response = await qwenStatus(req("http://localhost:3000/api/qwen/status?probe=1"))
    expect(response.status).toBe(200)
    expect((await response.json()).probe).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("status route does not disclose config in production without a key", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const response = await qwenStatus(req("https://hader.example/api/qwen/status?probe=1"))
    expect(response.status).toBe(503)
    expect(fetch).not.toHaveBeenCalled()
  })
})
