import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  QuotaError,
  createCodexQuotaService,
  isLoopbackRequest,
  parseAuthDocument,
  parseUsageResponse,
  resolveAuthFile,
} from '../index.js'

test('parseAuthDocument reads nested Codex CLI auth and flat auth', () => {
  assert.deepEqual(parseAuthDocument({
    auth_mode: 'chatgpt',
    tokens: { access_token: 'a.b.c', refresh_token: 'r', account_id: 'acct-1' },
  }), { accessToken: 'a.b.c', accountId: 'acct-1' })
  assert.deepEqual(parseAuthDocument({ access_token: 'x.y.z', account_id: 'acct-2' }), {
    accessToken: 'x.y.z', accountId: 'acct-2',
  })
  assert.throws(() => parseAuthDocument({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk' }), (error) => {
    return error instanceof QuotaError && error.code === 'not-signed-in'
  })
  assert.throws(() => parseAuthDocument(null), (error) => error.code === 'auth-file-invalid')
})

test('parseUsageResponse maps the Plus payload to remaining windows', () => {
  const snapshot = parseUsageResponse({
    plan_type: 'plus',
    rate_limit: {
      allowed: true,
      limit_reached: false,
      primary_window: { used_percent: 9, limit_window_seconds: 18000, reset_at: 1797859555, reset_after_seconds: 12490 },
      secondary_window: { used_percent: 7, limit_window_seconds: 604800, reset_at: 1800000000, reset_after_seconds: 578373 },
    },
    credits: { has_credits: false, unlimited: false, balance: '0' },
  }, 1234)
  assert.equal(snapshot.ok, true)
  assert.equal(snapshot.planType, 'plus')
  assert.equal(snapshot.windows.length, 2)
  assert.equal(snapshot.windows[0].key, '5h')
  assert.equal(snapshot.windows[0].usedPercent, 9)
  assert.equal(snapshot.windows[0].remainingPercent, 91)
  assert.equal(snapshot.windows[0].resetAfterSeconds, 12490)
  assert.equal(snapshot.windows[1].key, 'week')
  assert.equal(snapshot.windows[1].remainingPercent, 93)
  assert.equal(snapshot.fetchedAt, 1234)
  assert.equal(snapshot.error, null)
})

test('parseUsageResponse rejects an unexpected payload', () => {
  assert.throws(() => parseUsageResponse({ plan_type: 'plus' }), (error) => error.code === 'unexpected-response')
  assert.throws(() => parseUsageResponse({ rate_limit: {} }), (error) => error.code === 'unexpected-response')
})

test('resolveAuthFile expands home and honors explicit config', () => {
  assert.equal(resolveAuthFile('~/.codex/auth.json'), path.join(homedir(), '.codex', 'auth.json'))
  assert.equal(resolveAuthFile('~/custom.json'), path.join(homedir(), 'custom.json'))
  assert.equal(resolveAuthFile('/tmp/codex-auth.json'), '/tmp/codex-auth.json')
})

test('service reports not-signed-in when the auth file is absent', async () => {
  const service = createCodexQuotaService({ authFile: '/tmp/dsh-codex-quota-missing-auth.json' })
  const snapshot = await service.load()
  assert.equal(snapshot.ok, false)
  assert.equal(snapshot.error.code, 'not-signed-in')
})

test('loopback guard accepts same-origin loopback and refuses the rest', () => {
  const request = (overrides = {}) => ({
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:55592', origin: 'http://127.0.0.1:55592' },
    ...overrides,
  })
  assert.equal(isLoopbackRequest(request()), true)
  assert.equal(isLoopbackRequest(request({ headers: { host: '127.0.0.1:55592' } })), true)
  assert.equal(isLoopbackRequest(request({ headers: { host: '127.0.0.1:55592', origin: 'http://evil.example' } })), false)
  assert.equal(isLoopbackRequest(request({ headers: { host: '127.0.0.1:55592', 'x-forwarded-for': '1.2.3.4' } })), false)
  assert.equal(isLoopbackRequest(request({ socket: { remoteAddress: '10.0.0.8' } })), false)
  assert.equal(isLoopbackRequest(request({ headers: { host: 'example.com' } })), false)
})

test('invalid percentages never become full quota and valid siblings survive', () => {
  for (const value of [null, '', '  ', false, [], -1, 101, Infinity, 'oops']) {
    const primary_window = { used_percent: value }
    assert.throws(() => parseUsageResponse({ rate_limit: { primary_window } }), { code: 'unexpected-response' })
    const secondary_window = { used_percent: '99.6', reset_at: 1e20, reset_after_seconds: null }
    const { windows } = parseUsageResponse({ rate_limit: { primary_window, secondary_window } })
    assert.equal(windows.length, 1)
    assert.equal(windows[0].remainingPercent, 0.4)
    assert.equal(windows[0].key, 'custom')
    assert.equal(windows[0].resetAt, null)
    assert.equal(windows[0].resetAfterSeconds, null)
  }
})

async function fixture(t, fetchImpl) {
  const dir = await mkdtemp(path.join(tmpdir(), 'quota-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const authFile = path.join(dir, 'auth.json')
  const login = (account_id, access_token = 'fake-token') =>
    writeFile(authFile, JSON.stringify({ account_id, access_token }))
  await login('first')
  return { login, ...createCodexQuotaService({ authFile, fetchImpl }) }
}

function usage(used_percent) {
  return Response.json({ rate_limit: { primary_window: { used_percent } } })
}

test('upstream login errors, access denial and throttling stay distinct', async t => {
  let status
  const { load } = await fixture(t, () => new Response(null, { status }))
  for (const [value, code] of [[401, 'auth-expired'], [403, 'access-denied'], [429, 'rate-limited']]) {
    status = value
    assert.equal((await load(true)).error.code, code)
  }
})

test('cache is scoped to both account and token, including logout', async t => {
  let calls = 0
  const { login, load } = await fixture(t, () => usage(++calls))
  const original = await load()
  assert.deepEqual(await load(), original)
  assert.doesNotMatch(JSON.stringify(original), /fake-token|first/)
  await login('second')
  assert.equal((await load()).windows[0].usedPercent, 2)
  await login('second', 'replacement')
  assert.equal((await load()).windows[0].usedPercent, 3)
  await login('second', null)
  assert.equal((await load()).error.code, 'not-signed-in')
  assert.equal(calls, 3)
})

test('late response cannot overwrite the next account cache', async t => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const { login, load } = await fixture(t, (_, { headers }) => {
    if (headers['chatgpt-account-id'] === 'second') return usage(80)
    started.resolve()
    return pending.promise
  })
  const first = load()
  await started.promise
  await login('second')
  assert.equal((await load()).windows[0].remainingPercent, 20)
  pending.resolve(usage(10))
  assert.equal((await first).error.code, 'login-changed')
  assert.equal((await load()).windows[0].remainingPercent, 20)
})

test('temporary failures keep the original timestamp only for the same login', async t => {
  let status = 200
  const { login, load } = await fixture(t, () => {
    if (!status) throw new Error('offline')
    return status === 200 ? usage(10) : new Response(null, { status })
  })
  const original = await load()
  status = 429
  assert.deepEqual(await load(true), { ...original, staleError: 'rate-limited' })
  status = 0
  assert.deepEqual(await load(true), { ...original, staleError: 'network' })
  await login('second')
  assert.equal((await load()).error.code, 'network')
})
