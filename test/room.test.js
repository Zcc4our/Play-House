import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { connectRoom } from '../src/room.js'

function setup(t, host = false, iceServers = []) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let peer
  const connections = []
  const errors = []
  const presence = []
  class TestPeer extends EventEmitter {
    constructor(id, options) {
      super()
      this.id = id
      this.options = options
      peer = this
    }
    reconnect() {
      this.disconnected = false
      this.open = true
      this.emit('open')
    }
    disconnect() {
      this.emit('error', { type: 'network' })
      this.open = false
      this.disconnected = true
      this.emit('disconnected')
    }
    connect() {
      const connection = Object.assign(new EventEmitter(), {
        peerConnection: {},
        close() { this.emit('close') }
      })
      connections.push(connection)
      return connection
    }
    destroy() { this.destroyed = true }
  }
  const session = connectRoom({
    host, code: 'ABCD2345', iceServers, onReady() {},
    onPresence: online => presence.push(online),
    onError: message => errors.push(message)
  }, TestPeer)
  t.after(() => session.close())
  return { peer, session, connections, errors, presence, tick: ms => t.mock.timers.tick(ms) }
}

test('room connections pass relay credentials to WebRTC while allowing direct connections', t => {
  const server = { urls: 'turns:relay.example.invalid:443', username: 'test', credential: 'test-only' }
  const { peer } = setup(t, true, [server])
  assert.ok(peer.options.config.iceServers.includes(server))
  assert.notEqual(peer.options.config.iceTransportPolicy, 'relay')
})

test('a waiting host keeps its ID after a network error and stops retrying on leave', t => {
  const { peer, session, tick, errors } = setup(t, true)
  peer.reconnect()
  peer.disconnect()
  tick(1000)
  assert.equal(peer.open, true)
  assert.equal(peer.id, 'duo-rainbow-v1-ABCD2345')
  assert.deepEqual(errors, [])
  peer.disconnect()
  session.close()
  tick(20000)
  assert.equal(peer.open, false)
})

test('a guest retries a stalled join, ignores late responses and rejoins a dropped game', t => {
  const { peer, connections, presence, tick, errors } = setup(t)
  peer.reconnect()
  tick(10000)
  tick(1000)
  const welcome = { kind: 'welcome' }
  connections[0].emit('data', welcome)
  assert.deepEqual(presence, [false])
  connections[1].emit('data', welcome)
  connections[1].close()
  tick(1000)
  connections[2].emit('data', welcome)
  tick(30000)
  assert.deepEqual(presence, [false, true, false, true])
  assert.deepEqual(errors, [])
})

test('a full room refuses the guest without another attempt', t => {
  const { peer, connections, tick, errors } = setup(t)
  peer.reconnect()
  connections[0].emit('data', { kind: 'full' })
  tick(30000)
  assert.equal(connections.length, 1)
  assert.match(errors[0], /已有两人/)
})

test('a signaling reconnect replaces an unanswered offer and ignores the old handshake', t => {
  const { peer, connections, presence, tick, errors } = setup(t)
  peer.reconnect()
  peer.disconnect()
  tick(1000)
  assert.equal(connections.length, 2)
  connections[0].emit('data', { kind: 'welcome' })
  assert.deepEqual(presence, [])
  connections[1].emit('data', { kind: 'welcome' })
  tick(30000)
  assert.deepEqual(presence, [true])
  assert.deepEqual(errors, [])
})

test('repeated signaling outages cannot extend the initial connection timeout', t => {
  const { peer, tick, errors } = setup(t)
  peer.reconnect = () => peer.disconnect()
  peer.disconnect()
  for (let i = 0; i < 20; i++) tick(1000)
  assert.match(errors[0], /房间服务超时/)
})

for (const answered of [true, false]) {
  test(`join timeout distinguishes a host response from a missing room (answered=${answered})`, t => {
    const { peer, connections, tick, errors } = setup(t)
    peer.reconnect()
    tick(10000)
    tick(1000)
    tick(10000)
    tick(2000)
    if (answered) connections[2].peerConnection.remoteDescription = { type: 'answer' }
    tick(15000)
    assert.match(errors[0], answered ? /无法直连/ : /暂未响应/)
    assert.equal(connections.length, 3)
  })
}
