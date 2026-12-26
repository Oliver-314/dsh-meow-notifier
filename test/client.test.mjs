/**
 * Render smoke test for the MeoW settings page, run outside a browser.
 *
 * It loads the real client bundle with a tiny React stand-in, calls `apply`
 * with fake Client services, renders the registered page component from a
 * preloaded state, and checks the visible copy. Hooks are shallow: this proves
 * the component tree builds and the copy resolves, not browser behavior.
 *
 * Run: node test/client.test.mjs
 */
import assert from 'node:assert/strict'

let loaded
globalThis.window = {
  __ModuleLoader__: {
    load(options) {
      loaded = options
    },
  },
}

await import('../client.js')
assert.ok(loaded, 'the bundle registers a module factory')
assert.equal(loaded.id, 'dsh-meow-notifier')

const React = {
  createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length > 0) merged.children = children.length === 1 ? children[0] : children
    return { type, props: merged, children }
  },
  useState(initial) {
    if (stateQueue.length > 0) return [stateQueue.shift(), () => {}]
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
  useCallback(callback) {
    return callback
  },
}

let stateQueue = []

const module = loaded.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})

assert.equal(typeof module.apply, 'function')
assert.deepEqual(module.inject, ['slots', 'locale'])

const zh = (key) => key
let registration

const ctx = {
  locale: {
    register: () => () => {},
    bind: () => zh,
    getLocale: () => ({ active: 'zh', locales: [], revision: 0 }),
  },
  slots: {
    inject(name, callback) {
      assert.equal(name, 'plugins.bundle.config')
      callback()
      return () => {}
    },
    register(options, component) {
      registration = { options, component }
      return () => {}
    },
  },
  effect: (callback) => {
    const dispose = callback()
    return typeof dispose === 'function' ? dispose : () => {}
  },
}

module.apply(ctx)

assert.ok(registration, 'a bundle configuration page is registered')
assert.equal(registration.options.key, 'dsh-meow-notifier')
assert.equal(registration.options.name, 'plugins.bundle.config')

const saved = {
  nickname: '小明',
  category: 'DSH',
  barkKey: '',
  barkServer: '',
  ntfyTopic: 'dsh-topic',
  ntfyServer: '',
  ntfyToken: 'tk_test',
  notifyDone: true,
  notifyApproval: true,
  notifyQuestion: false,
  notifyChild: false,
  notifyPeriodic: true,
  periodicInterval: 30,
  periodicOnlyNew: false,
  messageStyle: 'compact',
}
const meta = { diagnostics: { lastSend: { at: Date.now(), ok: true, detail: 'MeoW：成功；ntfy：成功' } }, url: 'https://example.com' }
stateQueue = ['ready', saved, saved, meta, '', null]

const tree = registration.component({ view: 'page' })

const text = []
function flatten(node) {
  if (node === null || node === undefined || node === false) return
  if (Array.isArray(node)) {
    for (const child of node) flatten(child)
    return
  }
  if (typeof node === 'string' || typeof node === 'number') {
    text.push(String(node))
    return
  }
  if (typeof node.type === 'function') {
    flatten(node.type(node.props))
    return
  }
  if (node.type === 'input') text.push(String(node.props.value ?? ''))
  if (node.props?.role === 'switch') text.push(`switch=${String(node.props['aria-checked'])}`)
  if (node.props?.children !== undefined) flatten(node.props.children)
  else for (const child of node.children ?? []) flatten(child)
}
flatten(tree)

const joined = text.join(' | ')
console.log(joined)

for (const expected of [
  '推送渠道',
  'MeoW（鸿蒙）',
  'MeoW 昵称',
  '小明',
  '通知分类',
  'DSH',
  'Bark（iOS）',
  '设备 key',
  'ntfy（Android / 跨平台）',
  '主题',
  '访问令牌（可选）',
  '已填写',
  '未填写',
  '任务完成时',
  '需要你确认时',
  'AI 向你提问时',
  '子代理完成时',
  '长任务定时状态',
  '开启定时状态通知',
  '通知间隔',
  '15 分钟',
  '30 分钟',
  '仅在有新活动时通知',
  'switch=true',
  'switch=false',
  '消息格式',
  '完整版',
  '精简版',
  '仅状态',
  '保存',
  '发送测试通知',
  '最近一次通知',
]) {
  assert.ok(joined.includes(expected), `missing ${expected}`)
}

// The summary render must not duplicate the form.
stateQueue = []
assert.equal(registration.component({ view: 'summary' }), null)

// DSH 0.4's LocaleSnapshot exposes `active` (not `id`). With the host `t`
// unavailable, the local fallback must follow that field.
let enRegistration
const enCtx = {
  ...ctx,
  locale: {
    register: () => () => {},
    bind: () => (key) => key,
    getLocale: () => ({ active: 'en', locales: [], revision: 0 }),
  },
  slots: {
    inject(name, callback) {
      callback()
      return () => {}
    },
    register(options, component) {
      enRegistration = { options, component }
      return () => {}
    },
  },
}
module.apply(enCtx)
assert.ok(enRegistration, 'a bundle configuration page is registered for English')
stateQueue = ['ready', saved, saved, meta, '', null]
const enTree = enRegistration.component({ view: 'page' })
text.length = 0
flatten(enTree)
const enJoined = text.join(' | ')
for (const expected of [
  'Push channels',
  'Save',
  'Send test notification',
  'Subagent finished',
  'Periodic status for long tasks',
  'Only when there is new activity',
]) {
  assert.ok(enJoined.includes(expected), `missing English fallback copy ${expected}`)
}
console.log('English LocaleSnapshot.active fallback passed')

console.log('\nclient render smoke test passed')
