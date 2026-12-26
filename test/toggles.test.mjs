/**
 * Integration test for the v1.5.1 settings toggles through the real Host
 * plugin: the saved subagent switch gates child completion pushes, and the new
 * periodic fields survive a settings round-trip via the real HTTP handler.
 *
 * Run: node test/toggles.test.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../host.js'

const home = await mkdtemp(join(tmpdir(), 'meow-notify-toggle-'))
await mkdir(join(home, 'meow-notify'), { recursive: true })
await writeFile(join(home, 'meow-notify', 'state.json'), JSON.stringify({
  nickname: '小明',
  category: 'DSH',
  notifyDone: true,
  notifyApproval: true,
  notifyQuestion: true,
  notifyChild: false,
  notifyPeriodic: false,
  periodicInterval: 30,
  periodicOnlyNew: false,
}), 'utf8')

const calls = []
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init })
  return new Response(JSON.stringify({ status: 200, data: true, msg: '发送成功' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

const sessions = new Map()
function makeSession(id, overrides = {}) {
  return {
    id,
    header: { cwd: 'C:\\work\\demo', isSeeded: false, ...overrides },
    ownEvents: () => [
      { type: 'user/message', data: {} },
      {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '子任务已经完成。' }] } },
      },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ],
  }
}
const child = makeSession('child-1', { origin: 'subagent', parentSession: 'root-1', delegationDepth: 1 })
sessions.set(String(child.id), child)

const listeners = new Map()
const routes = new Map()
const webServer = {
  register(route) {
    routes.set(route.path, route.handler)
    return () => {}
  },
}
const ctx = {
  on(name, handler) {
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(handler)
    return () => {}
  },
  get(name) {
    if (name === 'profileContext') return { home }
    if (name === 'sessions') return { get: (id) => sessions.get(String(id)) }
    if (name === 'sessionTitle') return { get: () => ({ title: '子任务标题' }) }
    if (name === 'webApp') return { getAdvertisedUrl: () => 'http://127.0.0.1:1998' }
    return undefined
  },
  timeout(callback, ms) {
    const timer = setTimeout(callback, ms)
    return () => clearTimeout(timer)
  },
  inject(_deps, callback) {
    callback({
      webServer,
      effect(cb) {
        const dispose = cb()
        return typeof dispose === 'function' ? dispose : () => {}
      },
      get: (name) => ctx.get(name),
    })
  },
  effect(callback) {
    const dispose = callback()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  logger() {
    return { warn: () => {} }
  },
}

function emit(name, payload) {
  for (const handler of listeners.get(name) ?? []) handler(payload)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let passed = 0
function ok(label) {
  passed += 1
  console.log(`PASS ${label}`)
}

async function postState(patch) {
  const handler = routes.get('/meow-notify/api/state')
  assert.ok(handler, 'the settings route is registered')
  let status
  let body
  const request = {
    method: 'POST',
    headers: { host: '127.0.0.1:1998' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(patch))
    },
  }
  const response = {
    writeHead(value) { status = value },
    end(text) { body = text },
  }
  await handler(request, response)
  return { status, body: JSON.parse(body) }
}

try {
  apply(ctx)
  await sleep(50)

  // 1. Default (notifyChild false): child completion stays silent.
  emit('agent/status', { agent: child, status: 'running' })
  emit('agent/status', { agent: child, status: 'idle' })
  await sleep(800)
  assert.equal(calls.length, 0, 'child completion must be suppressed while the switch is off')

  // 2. Turning the switch on through the real route enables child completion.
  const enabled = await postState({ notifyChild: true })
  assert.equal(enabled.status, 200)
  assert.equal(enabled.body.ok, true)
  assert.equal(enabled.body.state.notifyChild, true)
  emit('agent/status', { agent: child, status: 'running' })
  emit('agent/status', { agent: child, status: 'idle' })
  const started = Date.now()
  while (calls.length < 1 && Date.now() - started < 5000) await sleep(50)
  assert.equal(calls.length, 1, 'child completion must be sent after the switch is enabled')
  const body = JSON.parse(calls[0].init.body)
  assert.equal(body.title, 'DSH · 任务完成')
  assert.match(body.msg, /子任务/)
  assert.match(body.msg, /子任务已经完成/)
  ok('subagent switch from the real settings route controls child completion')

  // 3. Periodic settings round-trip through normalizeState.
  const periodic = await postState({
    notifyChild: true,
    notifyPeriodic: true,
    periodicInterval: 7,
    periodicOnlyNew: true,
  })
  assert.equal(periodic.status, 200)
  assert.equal(periodic.body.state.notifyPeriodic, true)
  assert.equal(periodic.body.state.periodicInterval, 7)
  assert.equal(periodic.body.state.periodicOnlyNew, true)
  const clamped = await postState({ periodicInterval: 1 })
  assert.equal(clamped.body.state.periodicInterval, 5)
  const defaulted = await postState({ periodicInterval: 'not-a-number' })
  assert.equal(defaulted.body.state.periodicInterval, 30)
  ok('periodic settings round-trip and clamp through the real route')

  // 4. Closing notifyDone still suppresses ordinary completions.
  await postState({ notifyDone: false, notifyPeriodic: false })
  emit('agent/status', { agent: child, status: 'running' })
  emit('agent/status', { agent: child, status: 'idle' })
  await sleep(800)
  assert.equal(calls.length, 1, 'notifyDone false must suppress completion even for an allowed child')
  ok('notifyDone still gates completion')

  console.log(`\n${passed} checks passed`)
} finally {
  globalThis.fetch = realFetch
  await rm(home, { recursive: true, force: true })
}
