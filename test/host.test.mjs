/**
 * Behaviour test for the MeoW notification Host half, run outside DSH with a
 * fake Cordis context. It exercises the real module: event listeners, settings
 * load, notification composition, queueing, and the HTTP payload.
 *
 * Run: node test/host.test.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../host.js'

const home = await mkdtemp(join(tmpdir(), 'meow-notify-test-'))
await mkdir(join(home, 'meow-notify'), { recursive: true })
await writeFile(join(home, 'meow-notify', 'state.json'), JSON.stringify({
  nickname: '小明',
  category: 'DSH',
  notifyDone: true,
  notifyApproval: true,
  notifyQuestion: true,
}), 'utf8')

const calls = []
const warnings = []
const realFetch = globalThis.fetch

globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init })
  return new Response(JSON.stringify({ status: 200, data: true, msg: '发送成功' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

const sessions = new Map()

function session(id, overrides = {}) {
  const events = [
    { type: 'user/message', data: {} },
    {
      type: 'assistant/message',
      data: { message: { content: [{ type: 'text', text: '已完成登录页改造，测试通过。' }] } },
    },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  return {
    id,
    header: { cwd: 'C:\\work\\demo', isSeeded: false, ...overrides },
    ownEvents: () => events,
  }
}

const root = session('session-root')
const child = session('session-child', { parentSession: 'session-root', delegationDepth: 1 })
sessions.set(String(root.id), root)
sessions.set(String(child.id), child)

const listeners = new Map()
let webUrl = 'http://127.0.0.1:4966'
const ctx = {
  on(name, handler) {
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(handler)
    return () => {}
  },
  get(name) {
    if (name === 'profileContext') return { home }
    if (name === 'sessions') return { get: (id) => sessions.get(String(id)) }
    if (name === 'sessionTitle') return { get: (target) => ({ title: target === child ? '子任务标题' : '测试会话' }) }
    if (name === 'webApp') return { getAdvertisedUrl: () => webUrl }
    return undefined
  },
  timeout(callback, ms) {
    const timer = setTimeout(callback, ms)
    return () => clearTimeout(timer)
  },
  inject() {},
  effect(callback) {
    const dispose = callback()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  logger() {
    return { warn: (message) => warnings.push(String(message)) }
  },
}

apply(ctx)

function emit(name, payload) {
  for (const handler of listeners.get(name) ?? []) handler(payload)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate, timeout = 20000, label = 'condition') {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (predicate()) return
    await sleep(50)
  }
  throw new Error(`timeout waiting for ${label}; calls=${calls.length}`)
}

function bodyOf(index) {
  return JSON.parse(calls[index].init.body)
}

function titles() {
  return calls.map((_, index) => bodyOf(index).title)
}

let passed = 0
function ok(label) {
  passed += 1
  console.log(`PASS ${label}`)
}

try {
  // 1. Running -> idle reports one completion with session title and snippet.
  emit('agent/status', { agent: root, status: 'running' })
  emit('agent/status', { agent: root, status: 'idle' })
  await waitFor(() => calls.length === 1, 15000, 'completion push')

  assert.equal(calls[0].url, 'https://api.chuckfang.com/%E5%B0%8F%E6%98%8E')
  assert.equal(calls[0].init.method, 'POST')
  const completion = bodyOf(0)
  assert.equal(completion.title, 'DSH · 任务完成')
  assert.match(completion.msg, /测试会话/)
  assert.match(completion.msg, /已完成登录页改造/)
  assert.match(completion.msg, /demo/)
  assert.equal(completion.category, 'DSH')
  assert.equal(completion.url, undefined, 'a loopback GUI URL is not useful in a push')
  assert.ok(
    Array.from(completion.title + completion.msg).length <= 180,
    `compact notification must fit 180 characters, got ${Array.from(completion.title + completion.msg).length}`,
  )
  assert.match(completion.msg, /^已完成 · /u)
  ok('completion push is composed and sent')

  // 2. A delegated child going idle does not send a completion push.
  emit('agent/status', { agent: child, status: 'running' })
  emit('agent/status', { agent: child, status: 'idle' })
  await sleep(900)
  assert.equal(calls.length, 1, 'child completion must be silent')
  ok('child session completion is suppressed')

  // 3. A pending approval notifies, suppresses the idle report, and the turn
  //    reports completion once the approval is answered.
  emit('agent/status', { agent: root, status: 'running' })
  const approval = listeners.get('approval/request')[0]
  let settleApproval
  const approvalPending = approval(
    { agent: root, toolName: 'pwsh', displayReason: { en: 'Run a command', zh: '执行命令' } },
    () => new Promise((resolve) => { settleApproval = resolve }),
  )
  await waitFor(() => calls.length === 2, 20000, 'approval push')
  assert.equal(bodyOf(1).title, 'DSH · 等待你确认')
  assert.match(bodyOf(1).msg, /执行命令/)
  assert.match(bodyOf(1).msg, /pwsh/)

  emit('agent/status', { agent: root, status: 'idle' })
  await sleep(900)
  assert.ok(!titles().slice(2).includes('DSH · 任务完成'), 'idle must be suppressed while an approval is pending')

  settleApproval({ outcome: 'allowed-once' })
  await approvalPending
  emit('agent/status', { agent: root, status: 'running' })
  emit('agent/status', { agent: root, status: 'idle' })
  await waitFor(() => calls.length === 3, 20000, 'completion after approval')
  assert.equal(bodyOf(2).title, 'DSH · 任务完成')
  ok('approval push, idle suppression, and follow-up completion')

  // 4. A pending question notifies with its header and question text, and a
  //    reachable (non-loopback) GUI URL rides along for the tap action.
  webUrl = 'https://dsh.example.com/app/'
  emit('agent/status', { agent: root, status: 'running' })
  const question = listeners.get('user-questions/request')[0]
  let settleQuestion
  const questionPending = question(
    { agent: root, questions: [{ id: 'q1', header: '选择范围', question: '要通知哪些事件？' }] },
    () => new Promise((resolve) => { settleQuestion = resolve }),
  )
  await waitFor(() => calls.length === 4, 20000, 'question push')
  assert.equal(bodyOf(3).title, 'DSH · 需要你的回答')
  assert.match(bodyOf(3).msg, /选择范围/)
  assert.match(bodyOf(3).msg, /要通知哪些事件/)
  assert.equal(bodyOf(3).url, 'https://dsh.example.com/app/')
  settleQuestion({ answers: [] })
  await questionPending
  ok('question push is composed and the waterfall settles')

  // 5. A question request without an agent still waits for a human and must
  //    notify; DSH 0.4 allows this shape in its public question service.
  const agentlessQuestion = listeners.get('user-questions/request')[0]
  let settleAgentless
  const agentlessPending = agentlessQuestion(
    { questions: [{ id: 'q2', header: '未绑定会话', question: '要如何处理？' }] },
    () => new Promise((resolve) => { settleAgentless = resolve }),
  )
  await waitFor(() => calls.length === 5, 20000, 'agentless question push')
  assert.equal(bodyOf(4).title, 'DSH · 需要你的回答')
  assert.match(bodyOf(4).msg, /未绑定会话/)
  assert.match(bodyOf(4).msg, /要如何处理/)
  assert.match(bodyOf(4).msg, /需要回答 · /)
  assert.doesNotMatch(bodyOf(4).msg, /子任务/)
  settleAgentless({ answers: [] })
  await agentlessPending
  ok('agentless question push is composed and the waterfall settles')

  // 6. A side conversation may retain parentSession metadata but is still a
  //    user's own session (DSH 0.4: presence alone is not a subagent marker).
  const side = session('session-side', { parentSession: 'session-root', origin: 'side' })
  sessions.set(String(side.id), side)
  emit('agent/status', { agent: side, status: 'running' })
  emit('agent/status', { agent: side, status: 'idle' })
  await waitFor(() => calls.length === 6, 20000, 'side conversation completion push')
  assert.equal(bodyOf(5).title, 'DSH · 任务完成')
  assert.match(bodyOf(5).msg, /测试会话/)
  ok('side conversation with parent metadata still notifies')

  // 7. The manifest tells DSH which client versions this bundle supports. The
  //    range must keep admitting 0.2 and open the 0.3 and 0.4 lines; widening or
  //    narrowing support is a compatibility decision that belongs in this test.
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const dshRange = manifest.engines?.dsh
  assert.equal(typeof dshRange, 'string', 'package.json must declare engines.dsh')
  assert.match(dshRange, />=\s*0\.2\.0/, 'engines.dsh must still admit the Harness 0.2 line')
  assert.match(dshRange, /<\s*0\.5\.0-0/, 'engines.dsh must admit 0.4 and exclude 0.5 prereleases')
  ok('manifest declares the supported DSH client versions')

  assert.ok(warnings.length === 0, `unexpected warnings: ${warnings.join(' | ')}`)
  ok('no warnings were logged')

  console.log(`\n${passed} checks passed`)
} finally {
  globalThis.fetch = realFetch
  await rm(home, { recursive: true, force: true })
}
