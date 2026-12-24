/**
 * Host half of dsh-codex-quota.
 *
 * Reads the local Codex CLI login (~/.codex/auth.json) and exposes the
 * ChatGPT / Codex subscription windows through a loopback-only API. The token
 * never leaves the host; only percentages, reset times and plan type are
 * returned to the browser.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'dsh-codex-quota'
export const inject = ['webServer']

export const API_PREFIX = '/api/dsh-codex-quota'

const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage'
const REQUEST_TIMEOUT_MS = 12000
const FIVE_HOURS_SECONDS = 18000
const ONE_WEEK_SECONDS = 604800
const DEFAULT_CACHE_TTL_MS = 30000
const ERROR_CACHE_TTL_MS = 5000

export class QuotaError extends Error {
  constructor(code, message = code) {
    super(message)
    this.name = 'QuotaError'
    this.code = code
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function clampPercent(value) {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10
}

/** Expands `~` and resolves the default Codex CLI auth file. */
export function resolveAuthFile(value) {
  const configured = nonEmptyString(value)
  if (configured !== undefined) {
    if (configured === '~') return homedir()
    if (configured.startsWith('~/')) return path.join(homedir(), configured.slice(2))
    return configured
  }
  const codexHome = nonEmptyString(process.env.CODEX_HOME)
  return codexHome !== undefined ? path.join(codexHome, 'auth.json') : path.join(homedir(), '.codex', 'auth.json')
}

/** Extracts the OAuth access token and account id from a Codex CLI auth document. */
export function parseAuthDocument(document) {
  if (!isRecord(document)) throw new QuotaError('auth-file-invalid')
  const tokens = isRecord(document.tokens) ? document.tokens : document
  const accessToken = nonEmptyString(tokens.access_token) ?? nonEmptyString(tokens.accessToken)
  if (accessToken === undefined) throw new QuotaError('not-signed-in')
  if (tokens.refresh_token === null && tokens.access_token === null) throw new QuotaError('not-signed-in')
  const accountId = nonEmptyString(tokens.account_id)
    ?? nonEmptyString(tokens.chatgpt_account_id)
    ?? nonEmptyString(document.account_id)
  return { accessToken, ...(accountId === undefined ? {} : { accountId }) }
}

function jwtExpiry(token) {
  const parts = token.split('.')
  if (parts.length < 2) return undefined
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return isRecord(payload) && typeof payload.exp === 'number' ? payload.exp : undefined
  } catch {
    return undefined
  }
}

function windowKey(seconds) {
  if (seconds === FIVE_HOURS_SECONDS) return '5h'
  if (seconds === ONE_WEEK_SECONDS) return 'week'
  return 'custom'
}

function numeric(value) {
  if (typeof value === 'number') return value
  return nonEmptyString(value) === undefined ? NaN : Number(value)
}

function readWindow(raw) {
  if (!isRecord(raw)) return undefined
  const used = numeric(raw.used_percent)
  if (!Number.isFinite(used) || used < 0 || used > 100) return undefined
  const usedPercent = clampPercent(used)
  const secondsValue = numeric(raw.limit_window_seconds)
  const windowSeconds = Number.isFinite(secondsValue) && secondsValue > 0 ? secondsValue : undefined
  const resetValue = numeric(raw.reset_at)
  const resetAfterValue = numeric(raw.reset_after_seconds)
  const resetDate = new Date(resetValue * 1000)
  return {
    key: windowKey(windowSeconds),
    windowSeconds: windowSeconds ?? null,
    usedPercent,
    remainingPercent: clampPercent(100 - used),
    resetAt: resetValue > 0 && Number.isFinite(resetDate.getTime()) ? resetDate.toISOString() : null,
    resetAfterSeconds: Number.isFinite(resetAfterValue) && resetAfterValue >= 0 ? Math.round(resetAfterValue) : null,
  }
}

/** Normalizes the ChatGPT usage payload into the snapshot returned by the API. */
export function parseUsageResponse(body, fetchedAt = Date.now()) {
  if (!isRecord(body)) throw new QuotaError('unexpected-response')
  const rateLimit = body.rate_limit
  if (!isRecord(rateLimit)) throw new QuotaError('unexpected-response')
  const windows = []
  for (const key of ['primary_window', 'secondary_window']) {
    const parsed = readWindow(rateLimit[key])
    if (parsed !== undefined) windows.push(parsed)
  }
  if (windows.length === 0) throw new QuotaError('unexpected-response')
  const credits = isRecord(body.credits)
    ? {
      hasCredits: body.credits.has_credits === true,
      unlimited: body.credits.unlimited === true,
      balance: nonEmptyString(body.credits.balance) ?? null,
    }
    : null
  return {
    ok: true,
    provider: 'codex',
    planType: nonEmptyString(body.plan_type) ?? null,
    windows,
    credits,
    fetchedAt,
    error: null,
  }
}

function errorSnapshot(code) {
  return {
    ok: false,
    provider: 'codex',
    planType: null,
    windows: [],
    credits: null,
    fetchedAt: Date.now(),
    error: { code },
  }
}

export function createCodexQuotaService(options = {}) {
  const authFile = resolveAuthFile(options.authFile)
  const requestedTtl = Number(options.cacheTtlMs)
  const cacheTtlMs = Number.isFinite(requestedTtl)
    ? Math.max(5000, Math.min(300000, requestedTtl))
    : DEFAULT_CACHE_TTL_MS
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : REQUEST_TIMEOUT_MS
  let session

  async function readAuth() {
    let raw
    try {
      raw = await readFile(authFile, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') throw new QuotaError('not-signed-in')
      throw new QuotaError('auth-file-invalid')
    }
    let document
    try {
      document = JSON.parse(raw)
    } catch {
      throw new QuotaError('auth-file-invalid')
    }
    const auth = parseAuthDocument(document)
    const expiry = jwtExpiry(auth.accessToken)
    if (expiry !== undefined && expiry * 1000 <= Date.now()) throw new QuotaError('auth-expired')
    const key = createHash('sha256').update(JSON.stringify(auth)).digest('hex')
    return { ...auth, key }
  }

  async function probe(auth) {
    try {
      const headers = {
        authorization: `Bearer ${auth.accessToken}`,
        'user-agent': 'codex-cli',
        accept: 'application/json',
      }
      if (auth.accountId !== undefined) headers['chatgpt-account-id'] = auth.accountId
      let response
      try {
        response = await fetchImpl(USAGE_URL, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw new QuotaError('timeout')
        throw new QuotaError('network')
      }
      if (response.status === 403) throw new QuotaError('access-denied')
      if (response.status === 401) throw new QuotaError('auth-expired')
      if (response.status === 429) throw new QuotaError('rate-limited')
      if (!response.ok) throw new QuotaError('upstream')
      let body
      try {
        body = await response.json()
      } catch {
        throw new QuotaError('unexpected-response')
      }
      return parseUsageResponse(body)
    } catch (error) {
      return errorSnapshot(error instanceof QuotaError ? error.code : 'unknown')
    }
  }

  async function load(force = false) {
    try {
      const auth = await readAuth()
      if (session?.key !== auth.key) session = { key: auth.key }
      const current = session
      if (current.inflight) return current.inflight
      if (!force && current.cached) {
        const ttl = current.cached.ok && !current.cached.staleError ? cacheTtlMs : ERROR_CACHE_TTL_MS
        if (Date.now() - current.checkedAt < ttl) return current.cached
      }

      current.inflight = probe(auth).then(async (snapshot) => {
        // A login change during the upstream request invalidates its result.
        if ((await readAuth()).key !== current.key || current !== session) {
          if (session === current) session = undefined
          return errorSnapshot('login-changed')
        }
        current.checkedAt = Date.now()
        const transient = ['network', 'timeout', 'rate-limited', 'upstream'].includes(snapshot.error?.code)
        current.cached = transient && current.cached?.ok
          ? { ...current.cached, staleError: snapshot.error.code }
          : snapshot
        return current.cached
      }).finally(() => {
        current.inflight = undefined
      })
      return await current.inflight
    } catch (error) {
      session = undefined
      return errorSnapshot(error instanceof QuotaError ? error.code : 'unknown')
    }
  }

  return { load, authFile, cacheTtlMs }
}

function isIPv4Loopback(value) {
  const parts = value.split('.')
  return parts.length === 4
    && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false
  const normalized = address.toLowerCase()
  if (normalized === '::1') return true
  if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice(7))
  return isIPv4Loopback(normalized)
}

function parseHostHeader(host) {
  if (typeof host !== 'string' || host.length === 0 || /[\s@/\\?#]/.test(host)) return undefined
  try {
    return new URL('http://' + host)
  } catch {
    return undefined
  }
}

/** Accepts only direct same-origin loopback requests; proxied headers force refusal. */
export function isLoopbackRequest(request) {
  if (!isLoopbackAddress(request.socket && request.socket.remoteAddress)) return false
  for (const header of ['cf-connecting-ip', 'x-forwarded-for', 'forwarded', 'x-real-ip', 'true-client-ip']) {
    if (request.headers[header] !== undefined) return false
  }
  const hostUrl = parseHostHeader(request.headers.host)
  if (hostUrl === undefined) return false
  const hostname = hostUrl.hostname
  if (!(hostname === 'localhost' || hostname === '[::1]' || isIPv4Loopback(hostname))) return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

function writeJson(response, status, payload) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

function forbiddenSnapshot() {
  return {
    ok: false,
    provider: 'codex',
    planType: null,
    windows: [],
    credits: null,
    fetchedAt: Date.now(),
    error: { code: 'forbidden' },
  }
}

export function apply(ctx, config = {}) {
  const ttlSeconds = Number(config && config.cacheTtlSec)
  const service = createCodexQuotaService({
    authFile: config && config.authFile,
    cacheTtlMs: Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds * 1000 : undefined,
  })

  const makeRoute = (subpath, method, force) => ({
    kind: 'exact',
    path: API_PREFIX + subpath,
    auth: 'anonymous',
    handler: async (request, response) => {
      if (!isLoopbackRequest(request)) {
        writeJson(response, 403, forbiddenSnapshot())
        return
      }
      if (request.method !== method) {
        writeJson(response, 405, { ok: false, error: { code: 'method-not-allowed' }, fetchedAt: Date.now() })
        return
      }
      try {
        writeJson(response, 200, await service.load(force))
      } catch {
        writeJson(response, 500, { ok: false, error: { code: 'unknown' }, fetchedAt: Date.now() })
      }
    },
  })

  ctx.effect(() => {
    const disposers = [
      ctx.webServer.register(makeRoute('/overview', 'GET', false)),
      ctx.webServer.register(makeRoute('/refresh', 'POST', true)),
    ]
    return () => {
      for (const dispose of disposers) {
        try {
          if (typeof dispose === 'function') dispose()
        } catch {
          // Route cleanup must not block plugin unload.
        }
      }
    }
  }, 'dsh-codex-quota: routes')
}
