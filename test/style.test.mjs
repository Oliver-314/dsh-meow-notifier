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
  detail: '已完成登录页改造，测试通过。这是后面更长的补充说明，也应该出现在精简版里。',
}

// Full keeps the historical layout with the whole detail.
const full = composeMessage('full', parts)
assert.match(full, /^会话：重构登录页与权限校验/u)
assert.match(full, /项目：apk解包/u)
assert.match(full, /这是后面更长的补充说明/u)
assert.ok(length(full) >= 60, `full style should keep the whole detail, got ${length(full)}`)
console.log('PASS full style keeps the whole detail')

// Compact fits the 180-character notification bar and keeps more than one
// sentence when the reply has room.
const noticeTitle = 'DSH · 任务完成'
const compact = composeMessage('compact', parts, { notificationTitle: noticeTitle })
assert.match(compact, /^已完成 · 重构登录页与权限校验/u)
assert.match(compact, /项目：apk解包/u)
assert.match(compact, /已完成登录页改造，测试通过。/u)
assert.match(compact, /这是后面更长的补充说明，也应该出现在精简版里。/u)
assert.ok(length(compact) + length(noticeTitle) <= 180, `compact plus title must fit 180 characters, got ${length(compact) + length(noticeTitle)}`)
console.log('PASS compact style fits 180 characters with more of the reply')

// Compact stays inside the bar budget even with a long session title, project,
// reply, and notification title, cutting only at the end with an ellipsis.
const long = composeMessage('compact', {
  ...parts,
  sessionTitle: '一个非常非常长的会话标题'.repeat(10),
  project: 'a-very-long-project-folder-name'.repeat(3),
  detail: '很长的回复内容'.repeat(200),
}, { notificationTitle: noticeTitle })
assert.ok(length(long) + length(noticeTitle) <= 180, `long compact plus title must stay within budget, got ${length(long) + length(noticeTitle)}`)
assert.ok(long.endsWith('…'), 'a truncated compact body must end with an ellipsis')
console.log('PASS compact style stays bounded with long inputs')

// Full is capped at MeoW's 1490-character message limit.
const longFull = composeMessage('full', { ...parts, detail: 'a'.repeat(3000) })
assert.equal(length(longFull), 1490, `full must fit 1490 characters, got ${length(longFull)}`)
assert.ok(longFull.endsWith('…'), 'a truncated full body must end with an ellipsis')
console.log('PASS full style is capped at 1490 characters')

// ntfy's byte allowance is independent of MeoW's character ceiling.
const asciiNtfy = composeMessage('full', { ...parts, detail: 'a'.repeat(5000) }, { maxBytes: 4096 })
assert.ok(length(asciiNtfy) > 1490, `ntfy full must use its own byte budget, got ${length(asciiNtfy)} characters`)
assert.equal(Buffer.byteLength(asciiNtfy, 'utf8'), 4096)
assert.ok(asciiNtfy.endsWith('…'), 'a truncated ntfy body must end with an ellipsis')
console.log('PASS ntfy full uses an independent 4096-byte budget')

// Multibyte text is not split and never exceeds the ntfy byte budget.
const cjkNtfy = composeMessage('full', { ...parts, detail: '汉'.repeat(3000) }, { maxBytes: 4096 })
assert.ok(Buffer.byteLength(cjkNtfy, 'utf8') <= 4096, `ntfy must fit 4096 bytes, got ${Buffer.byteLength(cjkNtfy, 'utf8')}`)
assert.ok(Buffer.byteLength(cjkNtfy, 'utf8') > 4000)
assert.ok(cjkNtfy.endsWith('…'), 'a byte-truncated ntfy body must end with an ellipsis')
console.log('PASS ntfy multibyte text stays within 4096 bytes')

// Status drops the reply entirely.
const status = composeMessage('status', parts)
assert.equal(status, '已完成 · 重构登录页与权限校验')
assert.ok(!status.includes('登录页改造'))
assert.ok(length(status) < 40)
console.log('PASS status style sends only the state and session')

// Unknown styles fall back to compact at the caller; the formatter itself
// treats anything that is not `full` or `status` as compact.
assert.equal(composeMessage('nonsense', parts, { notificationTitle: noticeTitle }), compact)
console.log('PASS unknown style behaves as compact')

console.log('\n8 checks passed')
