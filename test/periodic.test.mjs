/**
 * Unit tests for the v1.5.1 additions: subagent notification switch, latest
 * activity summary, periodic timer lifecycle, and the "only new activity"
 * filter. Uses injected timers so the 30-minute interval runs instantly.
 *
 * Run: node test/periodic.test.mjs
 */
import assert from 'node:assert/strict'

import {
  activitySummary,
  allowsCompletion,
  normalizeState,
  PeriodicMonitor,
} from '../host.js'

let passed = 0
function ok(label) {
  passed += 1
  console.log(`PASS ${label}`)
}

// --- Settings normalization -------------------------------------------------
const defaults = normalizeState({})
assert.equal(defaults.notifyChild, false)
assert.equal(defaults.notifyPeriodic, false)
assert.equal(defaults.periodicInterval, 30)
assert.equal(defaults.periodicOnlyNew, false)
ok('new settings default to off with a 30-minute interval')

assert.equal(normalizeState({ periodicInterval: 1 }).periodicInterval, 5)
assert.equal(normalizeState({ periodicInterval: 99999 }).periodicInterval, 1440)
assert.equal(normalizeState({ periodicInterval: '45' }).periodicInterval, 45)
assert.equal(normalizeState({ periodicInterval: 'abc' }).periodicInterval, 30)
assert.equal(normalizeState({ periodicInterval: 30.6 }).periodicInterval, 31)
assert.equal(normalizeState({ notifyChild: 'yes' }).notifyChild, false)
assert.equal(normalizeState({ notifyPeriodic: 1 }).notifyPeriodic, false)
ok('interval is clamped to 5–1440 integer minutes and switches are strict')

// --- Completion gating for delegated children -------------------------------
const rootSession = { header: { isSeeded: false } }
const childSession = { header: { origin: 'subagent', parentSession: 'root', delegationDepth: 1, isSeeded: false } }
assert.equal(allowsCompletion({ notifyDone: true, notifyChild: false }, rootSession), true)
assert.equal(allowsCompletion({ notifyDone: true, notifyChild: false }, childSession), false)
assert.equal(allowsCompletion({ notifyDone: true, notifyChild: true }, childSession), true)
assert.equal(allowsCompletion({ notifyDone: false, notifyChild: true }, rootSession), false)
ok('subagent completion switch gates only child completion notifications')

// --- Latest activity summary ------------------------------------------------
function sessionWith(getEvents) {
  return { id: 's1', header: { cwd: 'C:\\work\\demo', isSeeded: false }, ownEvents: () => getEvents() }
}

let events = [
  { type: 'turn/start', seq: 1, data: { turn: 1 } },
  { type: 'tool/call', seq: 2, data: { name: 'pwsh', arguments: '{}' } },
  {
    type: 'assistant/message',
    seq: 3,
    data: { message: { content: [{ type: 'text', text: '正在运行测试。后面还有更多说明。' }] } },
  },
]
const activitySession = sessionWith(() => events)
let summary = activitySummary(activitySession, 200)
assert.match(summary.detail, /最近工具：pwsh/u)
assert.match(summary.detail, /最近回复：正在运行测试/u)
assert.equal(summary.signature, '2:3')

events = [...events, { type: 'tool/call', seq: 4, data: { name: 'read', arguments: '{}' } }]
summary = activitySummary(activitySession, 200)
assert.match(summary.detail, /最近工具：read/u)
assert.equal(summary.signature, '4:3')

events = [...events, { type: 'turn/start', seq: 5, data: { turn: 2 } }]
summary = activitySummary(activitySession, 200)
assert.equal(summary.detail, '暂无活动摘要')
assert.equal(summary.signature, 'none')

events = [
  { type: 'tool/call', seq: 1, data: { name: 'bash', arguments: '{}' } },
]
summary = activitySummary(activitySession, 200)
assert.equal(summary.detail, '最近工具：bash')
assert.equal(summary.signature, '1:none')
ok('activity summary combines the latest tool and reply, and respects turn boundaries')

// --- Periodic timer with fake clock -----------------------------------------
function fakeClock() {
  let now = 0
  let nextHandle = 1
  let tasks = []
  return {
    now: () => now,
    setTimer(callback, ms) {
      const handle = nextHandle++
      tasks.push({ handle, at: now + ms, callback })
      return handle
    },
    clearTimer(handle) {
      tasks = tasks.filter((task) => task.handle !== handle)
    },
    advance(ms) {
      const target = now + ms
      while (true) {
        const due = tasks.filter((task) => task.at <= target).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        tasks = tasks.filter((task) => task.handle !== due.handle)
        now = due.at
        due.callback()
      }
      now = target
    },
    pending: () => tasks.length,
  }
}

const MINUTE = 60 * 1000
const INTERVAL = 30 * MINUTE
const clock = fakeClock()
const state = { notifyPeriodic: true, periodicOnlyNew: false }
const due = []
let currentEvents = [
  { type: 'turn/start', seq: 1, data: { turn: 1 } },
  { type: 'tool/call', seq: 2, data: { name: 'pwsh', arguments: '{}' } },
  {
    type: 'assistant/message',
    seq: 3,
    data: { message: { content: [{ type: 'text', text: '正在检查构建结果。' }] } },
  },
]
const monitor = new PeriodicMonitor({
  getState: () => state,
  getIntervalMs: () => (state.notifyPeriodic ? INTERVAL : 0),
  getSession: () => monitorSession,
  now: clock.now,
  setTimer: clock.setTimer,
  clearTimer: clock.clearTimer,
  onDue: (sessionId, session, detail) => {
    due.push({ sessionId, session, detail })
  },
  onError: (error) => assert.fail(error),
})
const monitorSession = sessionWith(() => currentEvents)

monitor.start('s1', monitorSession)
clock.advance(INTERVAL - 1)
assert.equal(due.length, 0)
clock.advance(1)
assert.equal(due.length, 1)
assert.equal(due[0].sessionId, 's1')
assert.match(due[0].detail, /最近工具：pwsh/u)
clock.advance(INTERVAL)
assert.equal(due.length, 2, 'without only-new mode every interval sends')
ok('periodic timer fires at the configured interval')

// Pause preserves the remaining delay while approval/question waits.
due.length = 0
monitor.start('s1', monitorSession)
clock.advance(10 * MINUTE)
monitor.pause('s1')
clock.advance(2 * 60 * MINUTE)
assert.equal(due.length, 0)
monitor.resume('s1')
clock.advance(19 * MINUTE)
assert.equal(due.length, 0)
clock.advance(1 * MINUTE)
assert.equal(due.length, 1)
ok('pause/resume freezes and continues the countdown without resetting')

// Only-new mode skips unchanged ticks and empty turns, sends on new activity.
state.periodicOnlyNew = true
due.length = 0
monitor.start('s1', monitorSession)
clock.advance(INTERVAL)
assert.equal(due.length, 1)
clock.advance(INTERVAL)
assert.equal(due.length, 1, 'unchanged activity must not notify in only-new mode')
currentEvents = [...currentEvents, { type: 'tool/call', seq: 4, data: { name: 'read', arguments: '{}' } }]
clock.advance(INTERVAL)
assert.equal(due.length, 2)
assert.match(due[1].detail, /最近工具：read/u)
currentEvents = [...currentEvents, { type: 'turn/start', seq: 5, data: { turn: 2 } }]
clock.advance(INTERVAL)
assert.equal(due.length, 2, 'empty new turn has no activity summary and is skipped')
ok('only-new mode sends on changed summaries and skips idle ticks')

// Stop (task finished) cancels the pending timer.
state.periodicOnlyNew = false
monitor.start('s1', monitorSession)
monitor.stop('s1')
clock.advance(INTERVAL * 2)
assert.equal(due.length, 2)
assert.equal(clock.pending(), 0)
ok('stopping a session clears its periodic timer')

console.log(`\n${passed} checks passed`)
