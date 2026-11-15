/**
 * Unit test for the three notification styles. `composeMessage` is the pure
 * formatter the Host half uses, exported so this contract can be tested
 * without a Cordis runtime.
 *
 * Run: node test/style.test.mjs
 */
import assert from 'node:assert/strict'

import { composeMessage } from '../host.js'

const length = (value) => Array.from(value).length

const parts = {
  statusLabel: '已完成',
  header: '会话',
  sessionTitle: '重构登录页与权限校验',
  project: 'apk解包',
  detail: '已完成登录页改造，测试通过。这是后面更长的补充说明，不应该出现在精简版里。',
}

// Full keeps the historical layout with the whole detail.
const full = composeMessage('full', parts)
assert.match(full, /^会话：重构登录页与权限校验/u)
assert.match(full, /项目：apk解包/u)
assert.match(full, /这是后面更长的补充说明/u)
assert.ok(length(full) >= 60, `full style should keep the whole detail, got ${length(full)}`)
console.log('PASS full style keeps the whole detail')

// Compact fits the 180-character notification budget and keeps one sentence.
const compact = composeMessage('compact', parts)
assert.match(compact, /^已完成 · 重构登录页与权限校验/u)
assert.match(compact, /项目：apk解包/u)
assert.match(compact, /已完成登录页改造，测试通过。/u)
assert.ok(!compact.includes('这是后面更长的补充说明'), 'compact must keep only one sentence')
assert.ok(length(compact) + 8 <= 180, `compact must fit 180 characters, got ${length(compact)}`)
console.log('PASS compact style fits 180 characters with one sentence')

// Compact stays inside the budget even with a long session title and project.
const long = composeMessage('compact', {
  ...parts,
  sessionTitle: '一个非常非常长的会话标题'.repeat(10),
  project: 'a-very-long-project-folder-name'.repeat(3),
  detail: '很长的回复内容'.repeat(200),
})
assert.ok(length(long) <= 160, `long compact body must stay within budget, got ${length(long)}`)
console.log('PASS compact style stays bounded with long inputs')

// Status drops the reply entirely.
const status = composeMessage('status', parts)
assert.equal(status, '已完成 · 重构登录页与权限校验')
assert.ok(!status.includes('登录页改造'))
assert.ok(length(status) < 40)
console.log('PASS status style sends only the state and session')

// Unknown styles fall back to compact at the caller; the formatter itself
// treats anything that is not `full` or `status` as compact.
assert.equal(composeMessage('nonsense', parts), compact)
console.log('PASS unknown style behaves as compact')

console.log('\n5 checks passed')
