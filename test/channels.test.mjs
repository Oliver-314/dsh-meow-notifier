/**
 * Unit test for multi-channel delivery, run without a Cordis runtime.
 *
 * `deliver` is the pure fan-out used by the Host queue: it posts to every
 * configured channel in parallel and aggregates the per-channel outcome.
 *
 * Run: node test/channels.test.mjs
 */
import assert from 'node:assert/strict'

import { composeMessage, deliver } from '../host.js'

const realFetch = globalThis.fetch
const calls = []

/** Replace fetch with a router keyed by URL substring. */
function stub(routes) {
  calls.length = 0
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    for (const [match, respond] of routes) {
      if (String(url).includes(match)) return respond(String(url), init)
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
}

/** JSON response helper. */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const meowOk = ['chuckfang', () => json({ status: 200, data: true, msg: '发送成功' })]
const barkOk = ['/push', () => json({ code: 200, message: 'success' })]
const ntfyOk = ['ntfy.sh', () => json({ id: 'msg-1', event: 'message', topic: 'dsh-topic' })]

const base = {
  nickname: '小明',
  category: 'DSH',
  barkKey: 'https://api.day.app/devkey/',
  barkServer: '',
  ntfyTopic: 'https://ntfy.sh/dsh-topic',
  ntfyServer: '',
  ntfyToken: 'tk_test',
  messageStyle: 'compact',
}

let passed = 0
function ok(label) {
  passed += 1
  console.log(`PASS ${label}`)
}

try {
  // 1. Every filled channel receives the same notification, and pasted URLs
  //    are reduced to a device key / topic with the default servers.
  stub([meowOk, barkOk, ntfyOk])
  const fanOut = await deliver({ kind: 'done', title: 'DSH · 任务完成', msg: '已完成 · 测试会话' }, base)
  assert.equal(calls.length, 3, 'all three channels must be called')

  const meow = calls.find((call) => call.url.includes('chuckfang'))
  assert.equal(meow.url, 'https://api.chuckfang.com/%E5%B0%8F%E6%98%8E')
  assert.equal(JSON.parse(meow.init.body).msg, '已完成 · 测试会话')

  const bark = calls.find((call) => call.url.endsWith('/push'))
  assert.equal(bark.url, 'https://api.day.app/push')
  const barkBody = JSON.parse(bark.init.body)
  assert.equal(barkBody.device_key, 'devkey')
  assert.equal(barkBody.title, 'DSH · 任务完成')
  assert.equal(barkBody.body, '已完成 · 测试会话')
  assert.equal(barkBody.level, 'active')
  assert.equal(barkBody.group, 'DSH')

  const ntfy = calls.find((call) => call.url.startsWith('https://ntfy.sh'))
  assert.equal(ntfy.url, 'https://ntfy.sh/')
  assert.equal(ntfy.init.headers.authorization, 'Bearer tk_test')
  const ntfyBody = JSON.parse(ntfy.init.body)
  assert.equal(ntfyBody.topic, 'dsh-topic')
  assert.equal(ntfyBody.title, 'DSH · 任务完成')
  assert.equal(ntfyBody.message, '已完成 · 测试会话')
  assert.equal(ntfyBody.markdown, true)
  assert.equal(ntfyBody.priority, 3)
  assert.deepEqual(ntfyBody.tags, ['white_check_mark'])

  assert.equal(fanOut.ok, true)
  assert.equal(fanOut.detail, 'MeoW：成功；Bark：成功；ntfy：成功')
  ok('one notification fans out to MeoW, Bark, and ntfy')

  // 2. Waiting interactions get a higher priority, a warning tag, and a
  //    time-sensitive Bark level.
  stub([meowOk, barkOk, ntfyOk])
  const urgent = await deliver({ kind: 'approval', title: 'DSH · 等待你确认', msg: '等待确认 · 会话' }, base)
  assert.equal(urgent.ok, true)
  const urgentNtfy = JSON.parse(calls.find((call) => call.url.startsWith('https://ntfy.sh')).init.body)
  assert.equal(urgentNtfy.priority, 4)
  assert.deepEqual(urgentNtfy.tags, ['warning'])
  const urgentBark = JSON.parse(calls.find((call) => call.url.endsWith('/push')).init.body)
  assert.equal(urgentBark.level, 'timeSensitive')
  ok('approvals are sent with high priority and a warning tag')

  // 3. One channel failing does not hide the delivery: the others count, and
  //    the detail names the failure.
  stub([
    meowOk,
    ['/push', () => json({ code: 400, message: 'failed to get device token' })],
    ntfyOk,
  ])
  const partial = await deliver({ kind: 'question', title: 'DSH · 需要你的回答', msg: '需要回答 · 会话' }, base)
  assert.equal(partial.ok, true, 'a partial failure still counts as delivered')
  assert.match(partial.detail, /Bark：失败（failed to get device token）/u)
  assert.equal(partial.channels.find((channel) => channel.id === 'bark').ok, false)
  assert.equal(partial.channels.find((channel) => channel.id === 'meow').ok, true)
  ok('a failing channel is reported while the others still deliver')

  // 4. An invalid ntfy topic fails before any request is made.
  stub([])
  const invalid = await deliver({ kind: 'done', title: 'DSH · 任务完成', msg: 'x' }, { ntfyTopic: 'bad topic!' })
  assert.equal(invalid.ok, false)
  assert.match(invalid.error, /主题/u)
  assert.equal(calls.length, 0)
  ok('an invalid ntfy topic is rejected without a request')

  // 5. Custom servers are honored, and an ntfy-only setup never calls MeoW.
  stub([
    ['bark.example.com', () => json({ code: 200, message: 'success' })],
    ['ntfy.example.com', () => json({ id: 'msg-2' })],
  ])
  const custom = await deliver(
    { kind: 'done', title: 't', msg: 'm' },
    { barkKey: 'k', barkServer: 'https://bark.example.com/', ntfyTopic: 't', ntfyServer: 'ntfy.example.com' },
  )
  assert.equal(custom.ok, true)
  const customBark = calls.find((call) => call.url.includes('bark.example.com'))
  assert.equal(customBark.url, 'https://bark.example.com/push')
  assert.equal(JSON.parse(customBark.init.body).device_key, 'k')
  const customNtfy = calls.find((call) => call.url.includes('ntfy.example.com'))
  assert.equal(customNtfy.url, 'https://ntfy.example.com/')
  assert.equal(customNtfy.init.headers.authorization, undefined)
  assert.equal(calls.length, 2, 'MeoW must stay silent when it has no nickname')
  ok('custom servers and an ntfy-only setup work')

  // 6. With no channel configured there is nothing to send.
  const empty = await deliver({ kind: 'done', title: 't', msg: 'm' }, {})
  assert.equal(empty.ok, false)
  assert.match(empty.error, /尚未配置推送渠道/u)
  ok('an empty configuration is refused')

  // 7. When every channel fails, the aggregate error names each one.
  stub([
    ['chuckfang', () => json({ status: 403, msg: '发送失败，昵称不存在' })],
  ])
  const failed = await deliver({ kind: 'done', title: 't', msg: 'm' }, { nickname: 'nobody' })
  assert.equal(failed.ok, false)
  assert.match(failed.error, /MeoW/u)
  assert.match(failed.detail, /MeoW：失败/u)
  ok('a total failure is aggregated per channel')

  // 8. MeoW's full body is capped at 1490 characters.
  stub([meowOk])
  await deliver({ kind: 'done', title: 't', msg: 'a'.repeat(2000) }, { nickname: '小明' })
  const longMeow = JSON.parse(calls[0].init.body).msg
  assert.equal(Array.from(longMeow).length, 1490)
  assert.ok(longMeow.endsWith('…'))
  ok('MeoW full bodies stay within 1490 characters')

  // 9. ntfy enables Markdown and counts its body in UTF-8 bytes.
  stub([ntfyOk])
  await deliver({ kind: 'done', title: 't', msg: '汉'.repeat(2000) }, { ntfyTopic: 'dsh-topic' })
  const longNtfy = JSON.parse(calls[0].init.body)
  assert.equal(longNtfy.markdown, true)
  assert.ok(Buffer.byteLength(longNtfy.message, 'utf8') <= 4096)
  assert.ok(longNtfy.message.endsWith('…'))
  ok('ntfy Markdown bodies stay within 4096 UTF-8 bytes')

  // 10. One push renders independently per channel: ntfy can carry more than
  //     MeoW's 1490-character body while MeoW stays at its own limit.
  const longParts = {
    statusLabel: '已完成',
    header: '会话',
    sessionTitle: '长消息',
    project: 'proj',
    detail: 'a'.repeat(3000),
  }
  const meowMsg = composeMessage('full', longParts, { notificationTitle: 'DSH · 任务完成' })
  stub([meowOk, ntfyOk])
  const both = await deliver(
    { kind: 'done', title: 'DSH · 任务完成', msg: meowMsg, style: 'full', parts: longParts },
    { nickname: '小明', ntfyTopic: 'dsh-topic' },
  )
  assert.equal(both.ok, true)
  const fanMeow = JSON.parse(calls.find((call) => call.url.includes('chuckfang')).init.body)
  const fanNtfy = JSON.parse(calls.find((call) => call.url.startsWith('https://ntfy.sh')).init.body)
  assert.equal(Array.from(fanMeow.msg).length, 1490)
  assert.ok(Array.from(fanNtfy.message).length > 1490, 'ntfy may use more content than MeoW')
  assert.ok(Buffer.byteLength(fanNtfy.message, 'utf8') <= 4096)
  assert.ok(fanNtfy.message.includes('a'.repeat(100)))
  ok('each channel applies its own full-message budget')

  console.log(`\n${passed} checks passed`)
} finally {
  globalThis.fetch = realFetch
}
