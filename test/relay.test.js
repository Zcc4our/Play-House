import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadRelayServers } from '../src/relay.js'

const url = 'https://example.invalid/credentials'
const relay = { urls: 'turns:relay.example.invalid:443?transport=tcp', username: 'test-user', credential: 'test-only' }

test('relay loading accepts the credential API response and disables HTTP caching', async () => {
  const controller = new AbortController()
  const result = await loadRelayServers(controller.signal, url, async (address, options) => {
    assert.equal(address, url)
    assert.equal(options.cache, 'no-store')
    return { ok: true, json: async () => [relay] }
  })
  assert.deepEqual(result, [relay])
})

test('a configured relay must return usable authenticated TURN entries', async () => {
  for (const data of [[], [{ urls: 'stun:example.invalid' }], [{ urls: relay.urls }], { error: 'quota' }]) {
    await assert.rejects(loadRelayServers(new AbortController().signal, url, async () => ({
      ok: true, json: async () => data
    })), /中继配置加载失败/)
  }
  await assert.rejects(loadRelayServers(new AbortController().signal, url, async () => ({
    ok: false
  })), /中继配置加载失败/)
})

test('canceling room entry aborts a pending relay request', async () => {
  const controller = new AbortController()
  const loading = loadRelayServers(controller.signal, url, async (address, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error()), { once: true }))
  )
  controller.abort()
  await assert.rejects(loading, /中继配置加载失败/)
})

test('an unconfigured local checkout can still connect directly', async () => {
  assert.deepEqual(await loadRelayServers(new AbortController().signal, ''), [])
})
