import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AccountManager } from "./account"
import type { AccountSession } from "./session-store"

// No Electron in a unit test, so authFetch falls through to the global fetch
// the cases below stub. See auth/http.ts.
vi.mock("electron", () => ({ net: {} }))

let stored: AccountSession | null = null

vi.mock("./session-store", async () => {
  const actual =
    await vi.importActual<typeof import("./session-store")>("./session-store")
  return {
    ...actual,
    loadSession: () => stored,
    saveSession: (s: AccountSession) => {
      stored = s
    },
    clearSession: () => {
      stored = null
    },
  }
})

const SESSION = {
  token: "local-session-jwt",
  email: "a@example.com",
  displayName: "A",
  expiresAt: Math.floor(Date.now() / 1000) + 30 * 86400,
}

const LOCAL = "http://localhost:18000"
const HOSTED = "https://endpoint.openagents.org"

/**
 * The self-hosted half of the password form: when the user has pointed the
 * launcher at their own server (Settings → workspace endpoint), that server
 * may own the accounts (POST /v1/auth/login|register on the workspace
 * endpoint itself). The hosted default keeps the hosted account service.
 */
describe("AccountManager local accounts (self-hosted endpoint)", () => {
  beforeEach(() => {
    stored = null
  })
  afterEach(() => vi.unstubAllGlobals())

  /** Route by full origin: local endpoints answer with a session, the hosted
   *  account service answers with the hosted three-step flow. Records calls. */
  function router(handlers: Record<string, () => { status: number; body: unknown }>) {
    const calls: string[] = []
    const fetchMock = vi.fn(async (url: string) => {
      calls.push(url)
      for (const [prefix, answer] of Object.entries(handlers)) {
        if (url.startsWith(prefix)) {
          const { status, body } = answer()
          return { ok: status < 400, status, json: async () => body }
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    return { calls, fetch: fetchMock as ReturnType<typeof vi.fn> }
  }

  const localLogin = () => ({
    status: 200,
    body: {
      code: 0,
      data: {
        session_token: SESSION.token,
        email: SESSION.email,
        display_name: SESSION.displayName,
        expires_at: new Date(SESSION.expiresAt * 1000).toISOString(),
      },
    },
  })

  const hostedLogin = () => ({
    status: 200,
    body: { code: 200, data: { access_token: "account-token" } },
  })

  function manager(endpoint?: string) {
    return new AccountManager({
      endpoint: () => endpoint,
      openExternal: vi.fn(),
      onChange: vi.fn(),
    })
  }

  it("signs in against the workspace endpoint's own account service", async () => {
    const { calls, fetch } = router({
      [`${LOCAL}/v1/auth/login`]: localLogin,
      [HOSTED]: hostedLogin,
    })
    vi.stubGlobal("fetch", fetch)

    const account = await manager(LOCAL).signInWithPassword("a@example.com", "pw")

    expect(account.email).toBe(SESSION.email)
    expect(stored?.kind).toBe("workspace")
    expect(stored?.token).toBe(SESSION.token)
    expect(calls).toEqual([`${LOCAL}/v1/auth/login`])
  })

  it("registers against the workspace endpoint's own account service", async () => {
    const { calls, fetch } = router({
      [`${LOCAL}/v1/auth/register`]: localLogin,
    })
    vi.stubGlobal("fetch", fetch)

    const account = await manager(LOCAL).signUpWithPassword("a@example.com", "NewAccount1!", "A")

    expect(account.email).toBe(SESSION.email)
    expect(stored?.token).toBe(SESSION.token)
    expect(calls).toEqual([`${LOCAL}/v1/auth/register`])
  })

  it("maps a local rejection to the shared bad-credentials code, without asking the hosted service", async () => {
    const { calls, fetch } = router({
      [`${LOCAL}/v1/auth/login`]: () => ({
        status: 401,
        body: { code: 401, message: "Incorrect email or password." },
      }),
      [HOSTED]: hostedLogin,
    })
    vi.stubGlobal("fetch", fetch)

    await expect(manager(LOCAL).signInWithPassword("a@example.com", "wrong")).rejects.toThrow(
      "SIGN_IN_BAD_CREDENTIALS",
    )
    expect(calls).toEqual([`${LOCAL}/v1/auth/login`])
    expect(stored).toBeNull()
  })

  it("maps a duplicate local registration to the shared email-exists code", async () => {
    const { calls, fetch } = router({
      [`${LOCAL}/v1/auth/register`]: () => ({
        status: 409,
        body: { code: 409, message: "This email is already registered. Try signing in." },
      }),
    })
    vi.stubGlobal("fetch", fetch)

    await expect(manager(LOCAL).signUpWithPassword("a@example.com", "NewAccount1!")).rejects.toThrow(
      "SIGN_UP_EMAIL_EXISTS",
    )
    expect(calls).toEqual([`${LOCAL}/v1/auth/register`])
    expect(stored).toBeNull()
  })

  it("falls back to the hosted account service when the server has no local accounts", async () => {
    // The hosted flow's session mint goes to apiBase(endpoint) — the same
    // self-hosted server — exactly as the hosted three-step flow prescribes.
    const { calls, fetch } = router({
      [`${LOCAL}/v1/auth/login`]: () => ({ status: 404, body: { detail: "Not Found" } }),
      [`${LOCAL}/v1/auth/session`]: () => ({
        status: 200,
        body: {
          data: {
            session_token: SESSION.token,
            email: SESSION.email,
            display_name: SESSION.displayName,
            expires_at: new Date(SESSION.expiresAt * 1000).toISOString(),
          },
        },
      }),
      [`${HOSTED}/v1/auth/login`]: hostedLogin,
      [`${HOSTED}/v1/auth/workspace-handoff`]: () => ({
        status: 200,
        body: { data: { custom_token: "ct-1" } },
      }),
    })
    vi.stubGlobal("fetch", fetch)

    const account = await manager(LOCAL).signInWithPassword("a@example.com", "pw")

    expect(account.email).toBe(SESSION.email)
    expect(calls[0]).toBe(`${LOCAL}/v1/auth/login`)
    expect(calls[1]).toBe(`${HOSTED}/v1/auth/login`)
    expect(calls[2]).toBe(`${HOSTED}/v1/auth/workspace-handoff`)
    expect(calls[3]).toBe(`${LOCAL}/v1/auth/session`)
  })

  it("leaves the hosted default untouched (no local attempt without a configured endpoint)", async () => {
    const { calls, fetch } = router({
      [`${HOSTED}/v1/auth/login`]: hostedLogin,
      [`${HOSTED}/v1/auth/workspace-handoff`]: () => ({
        status: 200,
        body: { data: { custom_token: "ct-1" } },
      }),
      "https://workspace-endpoint.openagents.org/v1/auth/session": () => ({
        status: 200,
        body: {
          data: {
            session_token: SESSION.token,
            email: SESSION.email,
            display_name: SESSION.displayName,
            expires_at: new Date(SESSION.expiresAt * 1000).toISOString(),
          },
        },
      }),
    })
    vi.stubGlobal("fetch", fetch)

    const account = await manager(undefined).signInWithPassword("a@example.com", "pw")

    expect(account.email).toBe(SESSION.email)
    expect(calls.every((u) => !u.startsWith(LOCAL))).toBe(true)
  })
})
