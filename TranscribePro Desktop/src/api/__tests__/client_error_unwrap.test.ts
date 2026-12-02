/**
 * Regression tests for api/client.ts error-unwrap logic (round 16).
 *
 * The daemon returns errors in a few shapes:
 *   - {"error": "..."}                 (most JSONResponse handlers)
 *   - {"status": "error", "message": "..."}   (history handlers)
 *   - {"detail": [...]}                 (FastAPI default validation)
 *   - plain text                        (rare, e.g. middleware 401)
 *
 * Before the fix the client only unwrapped {"error":...}, so any other
 * shape fell through to the bare "Daemon API {status}" envelope and the
 * user saw a useless status code instead of the actual reason.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Mock the shared module so we don't pull in the real DAEMON_PORT.
vi.mock('../../shared/constants', () => ({
  DAEMON_BASE: 'http://127.0.0.1:0',
}))

// We need to fetch the api client after mocking; import dynamically so
// the mock is in place before the module reads window.* / shared values.
async function freshApi() {
  const mod = await import('../client')
  return mod.api
}

interface MockResponse {
  ok: boolean
  status: number
  text: () => Promise<string>
  json: () => Promise<unknown>
}

function mockResponse(status: number, body: string | object, ok = false): MockResponse {
  const isJson = typeof body === 'object'
  return {
    ok: ok || (status >= 200 && status < 300),
    status,
    text: async () => (isJson ? JSON.stringify(body) : String(body)),
    json: async () => (isJson ? body : JSON.parse(String(body))),
  }
}

function installFetchMock(impl: () => Promise<MockResponse>) {
  global.fetch = impl as unknown as typeof fetch
}

describe('api/client error unwrap', () => {
  let originalFetch: typeof fetch
  let originalWindow: unknown

  beforeEach(() => {
    originalFetch = global.fetch
    originalWindow = (globalThis as Record<string, unknown>).window
    // The client module reads `window.electronAPI?.daemonToken` at request
    // time. Node test envs have no `window`, so provide a minimal stub.
    ;(globalThis as Record<string, unknown>).window = {
      electronAPI: { daemonToken: 'test-token' },
    }
  })

  afterEach(() => {
    global.fetch = originalFetch
    ;(globalThis as Record<string, unknown>).window = originalWindow
  })

  it('unwraps {"error": "..."} envelopes', async () => {
    installFetchMock(async () => mockResponse(422, { error: 'A Base URL is required.' }))
    const api = await freshApi()
    await expect(api.getGlossary()).rejects.toThrow('A Base URL is required.')
  })

  it('unwraps {"status": "error", "message": "..."} envelopes', async () => {
    installFetchMock(async () =>
      mockResponse(404, { status: 'error', message: 'No transcript for this session.' }),
    )
    const api = await freshApi()
    await expect(api.getGlossary()).rejects.toThrow('No transcript for this session.')
  })

  it('unwraps FastAPI {"detail": [{"msg": "..."}]} validation errors', async () => {
    installFetchMock(async () =>
      mockResponse(422, { detail: [{ loc: ['body', 'x'], msg: 'field required', type: 'value_error.missing' }] }),
    )
    const api = await freshApi()
    await expect(api.getGlossary()).rejects.toThrow('field required')
  })

  it('falls back to the raw text when the body is not JSON', async () => {
    installFetchMock(async () => mockResponse(502, 'Bad Gateway upstream'))
    const api = await freshApi()
    await expect(api.getGlossary()).rejects.toThrow('Bad Gateway upstream')
  })

  it('falls back to "Daemon API {status}" when both JSON and text are empty', async () => {
    installFetchMock(async () => mockResponse(500, ''))
    const api = await freshApi()
    await expect(api.getGlossary()).rejects.toThrow('Daemon API 500')
  })

  it('does NOT confuse a missing-message with the error envelope', async () => {
    // {"status": "ok"} is not an error; the client should not try to
    // re-extract a message from it. (The wrapper is on `ok: false` only.)
    installFetchMock(async () => mockResponse(200, { status: 'ok', message: 'fine' }))
    const api = await freshApi()
    const result = await api.getGlossary()
    // The actual return value comes from res.json(); just confirm the
    // happy path doesn't throw.
    expect(result).toBeDefined()
  })
})
