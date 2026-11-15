/**
 * MeoW push notifications for DeepSeek Harness.
 *
 * Watches three Host signals and forwards them to the MeoW push service
 * (https://www.chuckfang.com/MeoW/api_doc.html):
 *
 * - `agent/status` running -> idle: one turn series finished, report the outcome.
 * - `approval/request`: a tool call is waiting for the user's decision.
 * - `user-questions/request`: the model asked a structured question.
 *
 * The browser settings page (client.js) reads and writes configuration through
 * two exact Web routes served here, so the page works without any generated
 * Remote namespace. Settings live in a small JSON file under the harness home.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/** Stable Loader/plugin name used by diagnostics. */
export const name = 'meow-notify'

/** MeoW push API root. */
const API_ENDPOINT = 'https://api.chuckfang.com'

/** Route paths claimed on the Host web server. */
const STATE_PATH = '/meow-notify/api/state'
const TEST_PATH = '/meow-notify/api/test'

/** MeoW allows 3s / 15 per minute / 60 per hour / 1000 per day for non-members. */
const MIN_SEND_INTERVAL_MS = 4500
const MAX_SENDS_PER_HOUR = 60
const MAX_SENDS_PER_DAY = 1000

/** How long an interaction may stay unanswered before it is worth a push. */
const APPROVAL_DELAY_MS = 2000
const QUESTION_DELAY_MS = 1500

/** Let the turn settle before reporting that the agent went idle. */
const IDLE_GRACE_MS = 400

const MAX_QUEUE = 12
const MAX_MESSAGE_CHARS = 260
const MAX_SNIPPET_CHARS = 160

/** Delivery styles offered in the settings page. */
const MESSAGE_STYLES = ['full', 'compact', 'status']
/** Compact bodies stay inside this many characters so phone clients do not cut them. */
const COMPACT_MSG_CHARS = 160
/** Longest single-sentence excerpt a compact body keeps. */
const COMPACT_EXCERPT_CHARS = 96

/** Out-of-the-box settings. */
const DEFAULTS = Object.freeze({
  nickname: '',
  category: 'DSH',
  notifyDone: true,
  notifyApproval: true,
  notifyQuestion: true,
  messageStyle: 'compact',
})

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Count characters by code point so CJK text is sized like the API counts it. */
function clampChars(value, max) {
  return Array.from(value).slice(0, max).join('')
}

/** Character length counted by code point. */
function charCount(value) {
  return Array.from(String(value ?? '')).length
}

/** Collapse whitespace and shorten for a notification body. */
function shorten(value, max) {
  const text = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return text.length > max ? `${Array.from(text).slice(0, max).join('')}…` : text
}

/** First sentence of a reply, collapsed and cut to `max` characters. */
function summarize(value, max) {
  const clean = String(value ?? '').replace(/\s+/gu, ' ').trim()
  if (!clean) return ''
  const firstSentence = clean.match(/^[^。！？!?\n]{1,80}[。！？!?]/u)
  return clampChars(firstSentence ? firstSentence[0] : clean, max)
}

/** Convert an unknown thrown value into a readable message. */
function messageOf(error) {
  if (error instanceof Error && error.message) return error.message
  return String(error)
}

/** Log without ever letting logging break a notification path. */
function warn(ctx, message) {
  try {
    const logger = typeof ctx.logger === 'function' ? ctx.logger('meow-notify') : ctx.logger
    if (typeof logger?.warn === 'function') logger.warn(message)
  } catch {
    /* logging is best effort */
  }
}

/** Pending delayed tasks, cleared with the plugin. */
const timers = new Set()

/**
 * Delay a callback with a plain Node timer.
 *
 * The Cordis timer helper is deliberately not used: its effect is owned by a
 * service context, and in this deployment a scheduled notification was never
 * delivered even though the timer had been accepted. Delivery must not depend
 * on that lifecycle, so the plugin owns and clears its own timers.
 *
 * @param ctx - plugin context, used only for diagnostics.
 * @param label - what is being delayed.
 * @param callback - the delayed work.
 * @param delay - milliseconds to wait.
 * @returns a disposer that cancels the task.
 */
function scheduleTimed(ctx, label, callback, delay) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    try {
      callback()
    } catch (error) {
      warn(ctx, `meow-notify: delayed task "${label}" failed: ${messageOf(error)}`)
    }
  }, delay)
  timers.add(timer)
  return () => {
    if (timers.delete(timer)) clearTimeout(timer)
  }
}

/** Plain sleep used by the send queue (bounded by the interval). */
function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** Resolve the harness home the same way the rest of the product does. */
function resolveHome(ctx) {
  try {
    const profile = ctx.get('profileContext')
    const home = profile && typeof profile.home === 'string' ? profile.home : undefined
    if (typeof home === 'string' && home.trim()) return home
  } catch {
    /* fall through to the environment */
  }
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim()
  return join(homedir(), '.dsh')
}

/** The URL a notification should open when the user taps it. */
function advertisedUrl(ctx) {
  try {
    const app = ctx.get('webApp')
    if (typeof app?.getAdvertisedUrl === 'function') return app.getAdvertisedUrl()
  } catch {
    /* fall through */
  }
  try {
    const server = ctx.get('webServer')
    if (typeof server?.getOrigin === 'function') return server.getOrigin()
  } catch {
    /* no URL known */
  }
  return undefined
}

/**
 * The advertised URL when a phone could actually reach it. A loopback address
 * is dropped: a push read away from this machine would only open a dead link,
 * while the message itself already names the session.
 */
function shareableUrl(ctx) {
  const url = advertisedUrl(ctx)
  if (typeof url !== 'string' || !url) return undefined
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') return undefined
    return url
  } catch {
    return undefined
  }
}

/**
 * Project folder shown in a notification, when the session records one.
 * @param session - the live session.
 * @returns the folder name, or an empty string.
 */
function projectOf(session) {
  const cwd = session?.header?.cwd
  return typeof cwd === 'string' && cwd ? basename(cwd) : ''
}

/**
 * Compose one notification body in the configured style.
 *
 * `full` keeps the historical layout (a long summary may be cut by the phone
 * client). `compact` fits the body and title inside the roughly 180 characters
 * a MeoW notification shows, keeping one sentence of the reply. `status` drops
 * the reply entirely and reports only what happened and where.
 *
 * @param style - `full`, `compact`, or `status`.
 * @param parts - status label, session label, title, project, and detail text.
 * @returns the message body.
 */
export function composeMessage(style, parts) {
  const { statusLabel, header, sessionTitle, project, detail } = parts
  const title = clampChars(sessionTitle || '会话', 40)
  if (style === 'status') return clampChars(`${statusLabel} · ${title}`, 120)
  if (style === 'full') {
    const lines = [`${header}：${sessionTitle}`]
    if (project) lines.push(`项目：${project}`)
    if (detail) lines.push('', detail)
    const text = lines.join('\n')
    return charCount(text) > MAX_MESSAGE_CHARS ? `${clampChars(text, MAX_MESSAGE_CHARS)}…` : text
  }
  const head = `${statusLabel} · ${title}`
  const projectLine = project ? `项目：${clampChars(project, 22)}` : ''
  const prefix = projectLine ? `${head}\n${projectLine}` : head
  const budget = Math.max(24, COMPACT_MSG_CHARS - charCount(prefix) - 1)
  const excerpt = detail ? summarize(detail, Math.min(budget, COMPACT_EXCERPT_CHARS)) : ''
  return [head, projectLine, excerpt].filter(Boolean).join('\n')
}

/** Coerce any stored/patched value into the settings shape. */
function normalizeState(input) {
  const source = input && typeof input === 'object' ? input : {}
  const nickname = typeof source.nickname === 'string'
    ? source.nickname.replace(/\//gu, '').trim().slice(0, 64)
    : ''
  const category = typeof source.category === 'string'
    ? clampChars(source.category.replace(/[\r\n\t]/gu, ' ').trim(), 10)
    : DEFAULTS.category
  return {
    nickname,
    category,
    notifyDone: source.notifyDone !== false,
    notifyApproval: source.notifyApproval !== false,
    notifyQuestion: source.notifyQuestion !== false,
    messageStyle: MESSAGE_STYLES.includes(source.messageStyle) ? source.messageStyle : DEFAULTS.messageStyle,
  }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/** Settings kept in one JSON file under the harness home. */
class SettingsStore {
  constructor(ctx) {
    this.ctx = ctx
    this.state = { ...DEFAULTS }
    this.file = join(resolveHome(ctx), 'meow-notify', 'state.json')
    this.writeChain = Promise.resolve()
    this.ready = this.load()
  }

  async load() {
    try {
      const raw = await readFile(this.file, 'utf8')
      this.state = normalizeState(JSON.parse(raw))
    } catch {
      /* first run, or an unreadable file: keep defaults */
    }
    return this.state
  }

  async save(patch) {
    await this.ready
    this.state = normalizeState({ ...this.state, ...patch })
    const snapshot = { ...this.state }
    const write = this.writeChain.then(async () => {
      await mkdir(dirname(this.file), { recursive: true })
      await writeFile(this.file, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
    })
    // Keep the chain alive after a failure, but let the caller see the error.
    this.writeChain = write.catch(() => {})
    try {
      await write
    } catch (error) {
      warn(this.ctx, `meow-notify: could not save settings: ${messageOf(error)}`)
      throw error
    }
    return this.state
  }
}

// ---------------------------------------------------------------------------
// Conversation inspection
// ---------------------------------------------------------------------------

/** Live Session for an agent, when the store still has it. */
function findSession(ctx, agent) {
  try {
    return ctx.get('sessions')?.get(agent.id)
  } catch {
    return undefined
  }
}

/** Whether this session is a delegated child rather than the user's own. */
function isChildSession(session) {
  const header = session?.header
  if (!header) return true
  if (header.parentSession !== undefined) return true
  if (header.origin === 'subagent') return true
  return (header.delegationDepth ?? 0) > 0
}

/** Best available human name for a session. */
function titleOf(ctx, session) {
  try {
    const snapshot = ctx.get('sessionTitle')?.get(session)
    if (typeof snapshot?.title === 'string' && snapshot.title.trim()) return snapshot.title.trim()
  } catch {
    /* title service unavailable */
  }
  const cwd = session?.header?.cwd
  if (typeof cwd === 'string' && cwd) return basename(cwd)
  return '会话'
}

/** Last assistant text, read from the durable log tail. */
function lastAssistantText(session, maxChars) {
  try {
    const events = session?.ownEvents?.()
    if (!Array.isArray(events)) return ''
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type !== 'assistant/message') continue
      const content = event.data?.message?.content
      if (!Array.isArray(content)) continue
      const text = content
        .filter((part) => part?.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
      if (text.trim()) return shorten(text, maxChars)
    }
  } catch {
    /* a session log that cannot be read is not worth a failure */
  }
  return ''
}

/** How the last turn ended, if the log says. */
function lastTurnEnd(session) {
  try {
    const events = session?.ownEvents?.()
    if (!Array.isArray(events)) return undefined
    const floor = Math.max(0, events.length - 200)
    for (let index = events.length - 1; index >= floor; index -= 1) {
      const event = events[index]
      if (event?.type !== 'turn/end') continue
      return event.data?.reason
    }
  } catch {
    /* ignore */
  }
  return undefined
}

/** Notification copy for one turn outcome. */
function outcomeCopy(reason) {
  const kind = reason?.kind
  if (kind === 'error') return { title: 'DSH · 任务出错', label: '出错' }
  if (kind === 'aborted' || kind === 'interrupted') return { title: 'DSH · 任务已中止', label: '已中止' }
  if (kind === 'max-tokens') return { title: 'DSH · 任务超出长度上限', label: '超出长度上限' }
  if (kind === 'blocked') return { title: 'DSH · 任务被阻断', label: '被阻断' }
  return { title: 'DSH · 任务完成', label: '已完成' }
}

/** Prefix for a notification about a delegated child session. */
function sessionLabel(session) {
  return isChildSession(session) ? '子任务' : '会话'
}

// ---------------------------------------------------------------------------
// Push delivery
// ---------------------------------------------------------------------------

/** Serial queue that respects MeoW's per-minute and per-hour limits. */
class MeowNotifier {
  constructor(ctx, store) {
    this.ctx = ctx
    this.store = store
    this.queue = []
    this.pumping = false
    this.lastAttemptAt = 0
    this.sentAt = []
    this.diagnostics = {
      startedAt: Date.now(),
      events: [],
      lastSend: null,
    }
  }

  /** Remember the last few observed signals so the settings page can show them. */
  recordEvent(kind, sessionId, detail) {
    this.diagnostics.events.push({
      at: Date.now(),
      kind,
      sessionId: sessionId === undefined ? undefined : String(sessionId),
      detail: detail === undefined ? undefined : String(detail),
    })
    if (this.diagnostics.events.length > 12) this.diagnostics.events.shift()
  }

  /** Whether the rolling-hour and rolling-day budgets still allow a send. */
  admitsSend(now) {
    this.sentAt = this.sentAt.filter((at) => now - at < 24 * 60 * 60 * 1000)
    const lastHour = this.sentAt.filter((at) => now - at < 60 * 60 * 1000)
    return lastHour.length < MAX_SENDS_PER_HOUR && this.sentAt.length < MAX_SENDS_PER_DAY
  }

  /** Queue one push. Resolves with the delivery result. */
  enqueue(job) {
    if (this.queue.length >= MAX_QUEUE) {
      this.recordEvent('dropped', undefined, 'queue full')
      return Promise.resolve({ ok: false, error: '通知队列已满，本条已跳过' })
    }
    return new Promise((resolve) => {
      this.queue.push({ ...job, resolve })
      void this.pump()
    })
  }

  /** Drain the queue serially, spacing attempts to stay inside the rate limit. */
  async pump() {
    if (this.pumping) return
    this.pumping = true
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()
        await this.store.ready
        const state = this.store.state
        if (!state.nickname) {
          job.resolve({ ok: false, error: '尚未设置 MeoW 昵称' })
          continue
        }
        const wait = this.lastAttemptAt + MIN_SEND_INTERVAL_MS - Date.now()
        if (wait > 0) await sleep(wait)
        const now = Date.now()
        if (!this.admitsSend(now)) {
          job.resolve({ ok: false, error: '已达到 MeoW 的发送频率上限（每小时 60 条 / 每天 1000 条），本条已跳过' })
          continue
        }
        this.lastAttemptAt = Date.now()
        this.sentAt.push(this.lastAttemptAt)
        const result = await this.send(job, state)
        const lastSend = {
          at: Date.now(),
          kind: job.kind ?? 'unknown',
          ok: result.ok === true,
          detail: result.ok === true ? (result.detail ?? '') : (result.error ?? ''),
        }
        this.diagnostics.lastSend = lastSend
        job.resolve(result)
      }
    } finally {
      this.pumping = false
    }
  }

  /** One HTTPS call to the MeoW API. Never throws. */
  async send(job, state) {
    const payload = {
      title: job.title,
      msg: job.msg,
    }
    if (job.url) payload.url = job.url
    if (state.category) payload.category = state.category
    try {
      const response = await fetch(`${API_ENDPOINT}/${encodeURIComponent(state.nickname)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      })
      const text = await response.text()
      let body
      try {
        body = JSON.parse(text)
      } catch {
        body = undefined
      }
      // The transport always answers 200; only the JSON business status decides
      // success, and the reference contract requires `data: true` as well.
      if (body && body.status === 200 && body.data === true) {
        return { ok: true, detail: typeof body.msg === 'string' ? body.msg : '发送成功' }
      }
      const error = body && typeof body.msg === 'string' && body.msg
        ? body.msg.replace(/^发送失败[，,]\s*/u, '')
        : `HTTP ${response.status}`
      warn(this.ctx, `meow-notify: push refused: ${error}`)
      return { ok: false, error, status: body?.status ?? response.status }
    } catch (error) {
      warn(this.ctx, `meow-notify: push failed: ${messageOf(error)}`)
      return { ok: false, error: messageOf(error) }
    }
  }

  /**
   * Build the notification in the configured style and hand it to the queue.
   * @param kind - delivery kind recorded in diagnostics.
   * @param session - the session the notification is about.
   * @param title - notification title.
   * @param statusLabel - short status word used by the compact and status styles.
   * @param detail - the reply excerpt or interaction text.
   */
  push(kind, session, title, statusLabel, detail) {
    const configured = this.store.state.messageStyle
    const style = MESSAGE_STYLES.includes(configured) ? configured : DEFAULTS.messageStyle
    const msg = composeMessage(style, {
      statusLabel,
      header: sessionLabel(session),
      sessionTitle: titleOf(this.ctx, session),
      project: projectOf(session),
      detail,
    })
    return this.enqueue({
      kind,
      title,
      msg,
      url: shareableUrl(this.ctx),
    })
  }

  /** Report a finished turn. */
  notifyCompletion(session) {
    const reason = lastTurnEnd(session)
    const copy = outcomeCopy(reason)
    return this.push('done', session, copy.title, copy.label, lastAssistantText(session, MAX_SNIPPET_CHARS))
  }

  /** Report an approval that is still waiting. */
  notifyApproval(session, request) {
    const reason = request?.displayReason?.zh
      ?? request?.displayReason?.en
      ?? request?.reason
      ?? ''
    const tool = typeof request?.toolName === 'string' ? request.toolName : '工具调用'
    const detail = [`工具：${tool}`, reason].filter(Boolean).join('\n')
    return this.push('approval', session, 'DSH · 等待你确认', '等待确认', detail)
  }

  /** Report a structured question that is still waiting. */
  notifyQuestion(session, request) {
    const questions = Array.isArray(request?.questions) ? request.questions : []
    const first = questions[0]
    const header = typeof first?.header === 'string' && first.header ? `${first.header}：` : ''
    const question = typeof first?.question === 'string' ? first.question : '请打开 DSH 查看问题'
    const extra = questions.length > 1 ? `（共 ${questions.length} 个问题）` : ''
    return this.push('question', session, 'DSH · 需要你的回答', '需要回答', `${header}${question}${extra}`)
  }

  /** Deliver a manual test push using the saved settings. */
  async test() {
    await this.store.ready
    if (!this.store.state.nickname) {
      return { ok: false, error: '请先填写并保存 MeoW 昵称' }
    }
    this.recordEvent('test')
    return this.enqueue({
      kind: 'test',
      title: 'DSH · 测试通知',
      msg: `这是一条来自 DeepSeek Harness 的测试通知。\n时间：${new Date().toLocaleString('zh-CN')}`,
      url: shareableUrl(this.ctx),
    })
  }
}

// ---------------------------------------------------------------------------
// HTTP routes for the settings page
// ---------------------------------------------------------------------------

/** Write one JSON response. */
function sendJson(response, status, payload) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(payload))
}

/** Read a size-capped JSON body. */
async function readJsonBody(request, maxBytes) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > maxBytes) throw new Error('请求内容过大')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  return JSON.parse(text)
}

/** Whether the Host header names a loopback authority. */
function isLoopbackAuthority(host) {
  if (typeof host !== 'string' || !host) return false
  const lower = host.toLowerCase()
  const name = lower.startsWith('[') ? lower.slice(0, lower.indexOf(']') + 1) : lower.split(':')[0]
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]'
}

/**
 * Apply the Host's own request gate to these routes, falling back to a
 * loopback + same-origin check when this composition has no connection service.
 */
function refusalFor(ctx, request) {
  try {
    const connection = ctx.get('connection')
    if (typeof connection?.requestRejection === 'function') {
      const rejection = connection.requestRejection({ headers: request.headers })
      if (rejection === 401) return { status: 401, error: '需要先登录 DSH，请重新打开启动时打印的网址' }
      if (rejection === 403) return { status: 403, error: '请求来源不受信任' }
      return undefined
    }
  } catch (error) {
    warn(ctx, `meow-notify: request gate failed: ${messageOf(error)}`)
    return { status: 403, error: '请求校验失败' }
  }

  const host = request.headers.host
  if (!isLoopbackAuthority(host)) return { status: 403, error: '仅允许本机访问' }
  const origin = request.headers.origin
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return { status: 403, error: '跨站请求已拒绝' }
    } catch {
      return { status: 403, error: '跨站请求已拒绝' }
    }
  }
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    return { status: 403, error: '跨站请求已拒绝' }
  }
  return undefined
}

/** Register the two exact routes the settings page talks to. */
function mountRoutes(ctx, store, notifier) {
  ctx.inject(['webServer'], (scoped) => {
    const server = scoped.webServer
    if (typeof server?.register !== 'function') return

    scoped.effect(() => server.register({
      kind: 'exact',
      path: STATE_PATH,
      handler: async (request, response) => {
        const refusal = refusalFor(scoped, request)
        if (refusal) return sendJson(response, refusal.status, { ok: false, error: refusal.error })
        try {
          if (request.method === 'GET') {
            await store.ready
            return sendJson(response, 200, {
              ok: true,
              state: store.state,
              diagnostics: notifier.diagnostics,
              url: advertisedUrl(scoped),
            })
          }
          if (request.method === 'POST') {
            const body = await readJsonBody(request, 64 * 1024)
            const state = await store.save(body)
            return sendJson(response, 200, { ok: true, state })
          }
          return sendJson(response, 405, { ok: false, error: '不支持的请求方法' })
        } catch (error) {
          return sendJson(response, 400, { ok: false, error: messageOf(error) })
        }
      },
    }))

    scoped.effect(() => server.register({
      kind: 'exact',
      path: TEST_PATH,
      handler: async (request, response) => {
        const refusal = refusalFor(scoped, request)
        if (refusal) return sendJson(response, refusal.status, { ok: false, error: refusal.error })
        if (request.method !== 'POST') {
          return sendJson(response, 405, { ok: false, error: '不支持的请求方法' })
        }
        try {
          const result = await notifier.test()
          return sendJson(response, result.ok ? 200 : 502, result)
        } catch (error) {
          return sendJson(response, 500, { ok: false, error: messageOf(error) })
        }
      },
    }))
  })
}

// ---------------------------------------------------------------------------
// Plugin entry
// ---------------------------------------------------------------------------

/**
 * Observe agent activity and deliver MeoW pushes.
 * @param ctx - plugin context.
 */
export function apply(ctx) {
  const store = new SettingsStore(ctx)
  const notifier = new MeowNotifier(ctx, store)

  mountRoutes(ctx, store, notifier)

  ctx.effect(() => () => {
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }, 'meow-notify: pending timers')

  /** Last observed agent status, so only a running -> idle transition reports a turn. */
  const statuses = new Map()
  /** In-flight approvals/questions per session, suppressing the idle report. */
  const interactions = new Map()

  // An agent already mid-turn when this plugin loads never emits its `running`
  // transition; recording it here lets that turn's idle still report. Idle
  // agents emit nothing on their own, so this cannot produce a stale report.
  try {
    for (const agent of ctx.get('agents')?.list?.() ?? []) {
      if (agent?.id !== undefined) statuses.set(String(agent.id), 'running')
    }
  } catch {
    /* the registry is optional */
  }

  const bump = (sessionId, delta) => {
    const next = (interactions.get(sessionId) ?? 0) + delta
    if (next > 0) interactions.set(sessionId, next)
    else interactions.delete(sessionId)
  }

  ctx.on('agent/status', (payload) => {
    try {
      const agent = payload?.agent
      const next = payload?.status
      if (!agent || !next) return
      const sessionId = String(agent.id)
      const previous = statuses.get(sessionId)
      statuses.set(sessionId, next)
      if (next === 'running') return
      if (next !== 'idle' || previous !== 'running') return
      if ((interactions.get(sessionId) ?? 0) > 0) return

      const session = findSession(ctx, agent)
      if (!session) return
      notifier.recordEvent('idle', sessionId)

      if (isChildSession(session)) return
      if (!store.state.notifyDone) return

      scheduleTimed(ctx, 'completion', () => {
        if (statuses.get(sessionId) !== 'idle') return
        if ((interactions.get(sessionId) ?? 0) > 0) return
        void notifier.notifyCompletion(session)
      }, IDLE_GRACE_MS)
    } catch (error) {
      warn(ctx, `meow-notify: status handling failed: ${messageOf(error)}`)
    }
  })

  ctx.on('approval/request', async (request, next) => {
    const agent = request?.agent
    if (!agent) return next()
    const sessionId = String(agent.id)
    try {
      bump(sessionId, 1)
      const session = findSession(ctx, agent)
      notifier.recordEvent('approval', sessionId, request?.toolName)
      if (session && store.state.notifyApproval) {
        scheduleTimed(ctx, 'approval', () => {
          void notifier.notifyApproval(session, request)
        }, APPROVAL_DELAY_MS)
      }
    } catch (error) {
      warn(ctx, `meow-notify: approval handling failed: ${messageOf(error)}`)
    }
    try {
      return await next()
    } finally {
      bump(sessionId, -1)
    }
  })

  ctx.on('user-questions/request', async (request, next) => {
    const agent = request?.agent
    if (!agent) return next()
    const sessionId = String(agent.id)
    try {
      bump(sessionId, 1)
      const session = findSession(ctx, agent)
      const first = Array.isArray(request?.questions) ? request.questions[0] : undefined
      notifier.recordEvent('question', sessionId, first?.header ?? first?.question)
      if (session && store.state.notifyQuestion) {
        scheduleTimed(ctx, 'question', () => {
          void notifier.notifyQuestion(session, request)
        }, QUESTION_DELAY_MS)
      }
    } catch (error) {
      warn(ctx, `meow-notify: question handling failed: ${messageOf(error)}`)
    }
    try {
      return await next()
    } finally {
      bump(sessionId, -1)
    }
  })
}
