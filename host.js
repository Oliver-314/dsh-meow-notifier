/**
 * Push notifications for DeepSeek Harness.
 *
 * Watches three Host signals and forwards them to every configured channel:
 * MeoW (https://www.chuckfang.com/MeoW/api_doc.html), Bark for iOS
 * (https://bark.day.app), and ntfy for Android / cross-platform
 * (https://docs.ntfy.sh/publish/):
 *
 * - `agent/status` running -> idle: one turn series finished, report the outcome.
 * - a still-running agent: optional periodic status with the latest activity.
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
/** Bark (iOS) server used when the user leaves the field empty. */
const BARK_DEFAULT_SERVER = 'https://api.day.app'
/** ntfy (Android / cross-platform) server used when the field is empty. */
const NTFY_DEFAULT_SERVER = 'https://ntfy.sh'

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
/** MeoW's full notification body is capped at 1490 characters. */
const MAX_MESSAGE_CHARS = 1490
/** Keep enough source detail for the largest channel budget (ntfy, bytes). */
const MAX_SNIPPET_CHARS = 4096

/** Minutes between periodic status pushes while a task is still running. */
const PERIODIC_MIN_MINUTES = 5
const PERIODIC_MAX_MINUTES = 1440
const PERIODIC_DEFAULT_MINUTES = 30

/** Delivery styles offered in the settings page. */
const MESSAGE_STYLES = ['full', 'compact', 'status']
/** Compact title + body stay inside MeoW's 180-character notification bar. */
const COMPACT_BAR_CHARS = 180

/** ntfy accepts at most 4096 UTF-8 bytes in the message body. */
const NTFY_MAX_MESSAGE_BYTES = 4096

/** ntfy topics are letters, digits, dashes, and underscores, up to 64 chars. */
const NTFY_TOPIC_PATTERN = /^[-_A-Za-z0-9]{1,64}$/u

/** Out-of-the-box settings. */
const DEFAULTS = Object.freeze({
  nickname: '',
  category: 'DSH',
  barkKey: '',
  barkServer: '',
  ntfyTopic: '',
  ntfyServer: '',
  ntfyToken: '',
  notifyDone: true,
  notifyApproval: true,
  notifyQuestion: true,
  notifyChild: false,
  notifyPeriodic: false,
  periodicInterval: PERIODIC_DEFAULT_MINUTES,
  periodicOnlyNew: false,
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

/** Cut to a code-point budget, reserving one character for the ellipsis. */
function truncateCharsWithEllipsis(value, maxChars) {
  const text = String(value ?? '')
  const limit = Math.max(0, Number(maxChars))
  if (charCount(text) <= limit) return text
  if (limit === 0) return ''
  if (limit === 1) return '…'
  return `${clampChars(text, limit - 1)}…`
}

/** Cut to a UTF-8 byte budget without splitting a character. */
function truncateUtf8BytesWithEllipsis(value, maxBytes) {
  const text = String(value ?? '')
  const limit = Math.max(0, Number(maxBytes))
  if (Buffer.byteLength(text, 'utf8') <= limit) return text
  const ellipsis = '…'
  const ellipsisBytes = Buffer.byteLength(ellipsis, 'utf8')
  if (limit <= ellipsisBytes) return ellipsisBytes <= limit ? ellipsis : ''
  const budget = limit - ellipsisBytes
  let out = ''
  let used = 0
  for (const character of Array.from(text)) {
    const bytes = Buffer.byteLength(character, 'utf8')
    if (used + bytes > budget) break
    out += character
    used += bytes
  }
  return `${out}${ellipsis}`
}

/**
 * Apply the channel body limits to a full message. When no option is passed,
 * the MeoW character limit is used. ntfy instead passes `maxBytes` so its
 * 4096-byte allowance is independent of MeoW's 1490-character ceiling.
 */
function clampFullText(value, options = {}) {
  let text = String(value ?? '')
  const maxChars = options.maxChars
    ?? (options.maxBytes === undefined ? MAX_MESSAGE_CHARS : undefined)
  if (maxChars !== undefined && Number.isFinite(Number(maxChars))) {
    text = truncateCharsWithEllipsis(text, Number(maxChars))
  }
  if (options.maxBytes !== undefined && Number.isFinite(Number(options.maxBytes))) {
    text = truncateUtf8BytesWithEllipsis(text, Number(options.maxBytes))
  }
  return text
}

/** Collapse whitespace and shorten for a notification body. */
function shorten(value, max) {
  const text = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return truncateCharsWithEllipsis(text, max)
}

/** Collapse reply detail for the one-line compact notification, keeping as much as fits. */
function compactDetail(value, max) {
  const clean = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return truncateCharsWithEllipsis(clean, max)
}

/** Convert an unknown thrown value into a readable message. */
function messageOf(error) {
  if (error instanceof Error && error.message) return error.message
  return String(error)
}

/**
 * Normalize a self-hosted server address. An empty input stays empty so the
 * settings page can show the default as a placeholder.
 */
function normalizeServer(value, max = 200) {
  let text = String(value ?? '').trim()
  if (!text) return ''
  if (!/^https?:\/\//iu.test(text)) text = `https://${text}`
  text = text.replace(/\/+$/u, '')
  try {
    const url = new URL(text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    text = url.href.replace(/\/+$/u, '')
  } catch {
    /* keep the raw text; the sender reports the URL error */
  }
  return clampChars(text, max)
}

/**
 * Split a Bark field into a device key and a server.
 *
 * Users can paste either the bare key or the push URL shown by the Bark app
 * (`https://api.day.app/<key>`), so both shapes are accepted.
 */
function parseBarkTarget(rawKey, rawServer) {
  const fallback = normalizeServer(rawServer) || BARK_DEFAULT_SERVER
  let key = String(rawKey ?? '').trim()
  let server = fallback
  if (/^https?:\/\//iu.test(key)) {
    try {
      const url = new URL(key)
      server = normalizeServer(rawServer) || `${url.protocol}//${url.host}`
      key = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
    } catch {
      key = ''
    }
  } else if (key.includes('/')) {
    const parts = key.split('/').filter(Boolean)
    if (parts.length > 1) {
      server = normalizeServer(rawServer) || normalizeServer(parts.slice(0, -1).join('/'))
      key = parts[parts.length - 1]
    }
  }
  key = key.replace(/\s+/gu, '')
  return { key: clampChars(key, 200), server }
}

/**
 * Split an ntfy field into a topic and a server. A full topic URL such as
 * `https://ntfy.sh/mytopic` is accepted and reduced to its parts.
 */
function parseNtfyTarget(rawTopic, rawServer) {
  const fallback = normalizeServer(rawServer) || NTFY_DEFAULT_SERVER
  let topic = String(rawTopic ?? '').trim()
  let server = fallback
  if (/^https?:\/\//iu.test(topic)) {
    try {
      const url = new URL(topic)
      server = normalizeServer(rawServer) || `${url.protocol}//${url.host}`
      topic = decodeURIComponent(url.pathname.split('/').filter(Boolean)[0] ?? '')
    } catch {
      topic = ''
    }
  } else if (topic.includes('/')) {
    const parts = topic.split('/').filter(Boolean)
    if (parts.length > 1) {
      server = normalizeServer(rawServer) || normalizeServer(parts.slice(0, -1).join('/'))
      topic = parts[parts.length - 1]
    }
  }
  return { topic: topic.replace(/\s+/gu, ''), server }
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
 * `full` keeps the historical layout. `compact` fits the notification title
 * plus the body inside MeoW's 180-character bar and keeps as much of the reply
 * as fits instead of dropping it after the first sentence. `status` drops the
 * reply entirely and reports only what happened and where.
 *
 * @param style - `full`, `compact`, or `status`.
 * @param parts - status label, session label, title, project, and detail text.
 * @param options - optional `maxChars`/`maxBytes` (full style) and
 *   `notificationTitle` (compact bar budget).
 * @returns the message body.
 */
export function composeMessage(style, parts, options = {}) {
  const { statusLabel, header, sessionTitle, project, detail } = parts
  const title = clampChars(sessionTitle || '会话', 40)
  if (style === 'status') return clampChars(`${statusLabel} · ${title}`, 120)
  if (style === 'full') {
    const lines = [`${header}：${sessionTitle || '会话'}`]
    if (project) lines.push(`项目：${project}`)
    if (detail) lines.push('', detail)
    return clampFullText(lines.join('\n'), options)
  }
  const notificationTitle = options.notificationTitle ?? parts.notificationTitle ?? ''
  const barBudget = Math.max(1, COMPACT_BAR_CHARS - charCount(notificationTitle))
  const head = `${statusLabel} · ${title}`
  const projectLine = project ? `项目：${clampChars(project, 22)}` : ''
  const prefix = projectLine ? `${head}\n${projectLine}` : head
  if (charCount(prefix) >= barBudget) return truncateCharsWithEllipsis(prefix, barBudget)
  const detailBudget = barBudget - charCount(prefix) - 1
  const excerpt = detail && detailBudget >= 1 ? compactDetail(detail, detailBudget) : ''
  return [head, projectLine, excerpt].filter(Boolean).join('\n')
}

/** Coerce any stored/patched value into the settings shape. */
export function normalizeState(input) {
  const source = input && typeof input === 'object' ? input : {}
  const nickname = typeof source.nickname === 'string'
    ? source.nickname.replace(/\//gu, '').trim().slice(0, 64)
    : ''
  const category = typeof source.category === 'string'
    ? clampChars(source.category.replace(/[\r\n\t]/gu, ' ').trim(), 10)
    : DEFAULTS.category
  const barkKey = typeof source.barkKey === 'string'
    ? source.barkKey.replace(/\s+/gu, '').trim().slice(0, 200)
    : ''
  const ntfyTopic = typeof source.ntfyTopic === 'string'
    ? source.ntfyTopic.replace(/\s+/gu, '').trim().slice(0, 200)
    : ''
  const ntfyToken = typeof source.ntfyToken === 'string'
    ? source.ntfyToken.trim().slice(0, 200)
    : ''
  const rawInterval = Number(source.periodicInterval)
  const periodicInterval = source.periodicInterval !== null
    && source.periodicInterval !== undefined
    && source.periodicInterval !== ''
    && Number.isFinite(rawInterval)
    ? Math.min(PERIODIC_MAX_MINUTES, Math.max(PERIODIC_MIN_MINUTES, Math.round(rawInterval)))
    : DEFAULTS.periodicInterval
  return {
    nickname,
    category,
    barkKey,
    barkServer: normalizeServer(source.barkServer),
    ntfyTopic,
    ntfyServer: normalizeServer(source.ntfyServer),
    ntfyToken,
    notifyDone: source.notifyDone !== false,
    notifyApproval: source.notifyApproval !== false,
    notifyQuestion: source.notifyQuestion !== false,
    notifyChild: source.notifyChild === true,
    notifyPeriodic: source.notifyPeriodic === true,
    periodicInterval,
    periodicOnlyNew: source.periodicOnlyNew === true,
    messageStyle: MESSAGE_STYLES.includes(source.messageStyle) ? source.messageStyle : DEFAULTS.messageStyle,
  }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/** Reject settings that would only fail later at send time. */
function settingsProblem(state) {
  const { topic } = parseNtfyTarget(state.ntfyTopic, state.ntfyServer)
  if (topic && !NTFY_TOPIC_PATTERN.test(topic)) {
    return 'ntfy 主题只能包含字母、数字、连字符和下划线，最长 64 个字符'
  }
  return undefined
}

/** Settings kept in one JSON file under the harness home. */
class SettingsStore {
  constructor(ctx) {
    this.ctx = ctx
    this.state = { ...DEFAULTS }
    this.file = join(resolveHome(ctx), 'meow-notify', 'state.json')
    this.writeChain = Promise.resolve()
    this.onChange = () => {}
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
    const next = normalizeState({ ...this.state, ...patch })
    const problem = settingsProblem(next)
    if (problem) throw new Error(problem)
    this.state = next
    try {
      this.onChange(this.state)
    } catch (error) {
      warn(this.ctx, `meow-notify: settings listener failed: ${messageOf(error)}`)
    }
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

/**
 * Latest activity summary for a periodic status push: the newest tool call
 * and the newest assistant reply in the current turn (or in the whole log when
 * no turn marker is recorded). `signature` changes whenever either of those
 * changes, so the optional "only new activity" mode can skip unchanged ticks.
 *
 * @param session - the live session.
 * @param maxChars - snippet budget for the reply text.
 * @returns `{ detail, signature }`; `signature` is `none` when nothing ran yet.
 */
export function activitySummary(session, maxChars = MAX_SNIPPET_CHARS) {
  let assistant = ''
  let assistantId = 'none'
  let tool = ''
  let toolId = 'none'
  try {
    const events = session?.ownEvents?.()
    if (Array.isArray(events)) {
      let startIndex = 0
      for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index]?.type === 'turn/start') {
          startIndex = index + 1
          break
        }
      }
      for (let index = events.length - 1; index >= startIndex; index -= 1) {
        const event = events[index]
        if (!tool && event?.type === 'tool/call') {
          const toolName = typeof event.data?.name === 'string' ? event.data.name.trim() : ''
          if (toolName) {
            tool = toolName
            toolId = String(event.seq ?? index)
          }
        }
        if (!assistant && event?.type === 'assistant/message') {
          const content = event.data?.message?.content
          if (Array.isArray(content)) {
            const text = content
              .filter((part) => part?.type === 'text' && typeof part.text === 'string')
              .map((part) => part.text)
              .join('\n')
            if (text.trim()) {
              assistant = shorten(text, maxChars)
              assistantId = String(event.seq ?? index)
            }
          }
        }
        if (tool && assistant) break
      }
    }
  } catch {
    /* a session log that cannot be read is not worth a failure */
  }
  const parts = []
  // The tool line goes first so the compact style's first-sentence excerpt
  // keeps the tool activity even when the reply itself has punctuation.
  if (tool) parts.push(`最近工具：${shorten(tool, 40)}`)
  if (assistant) parts.push(`最近回复：${assistant}`)
  const signature = toolId === 'none' && assistantId === 'none'
    ? 'none'
    : `${toolId}:${assistantId}`
  return { detail: parts.join('；') || '暂无活动摘要', signature }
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
  return session && isChildSession(session) ? '子任务' : '会话'
}

/** Whether a finished turn should produce a completion push under `state`. */
export function allowsCompletion(state, session) {
  if (state?.notifyDone === false) return false
  if (isChildSession(session) && state?.notifyChild !== true) return false
  return true
}

/**
 * Per-session timer for periodic status pushes.
 *
 * The timer is armed only while a running session is not waiting on the user.
 * Pausing preserves the remaining delay, so an approval or question does not
 * reset the interval; resuming continues from that remaining time. Timer and
 * clock functions are injectable so the behaviour can be tested without
 * waiting minutes in real time.
 */
export class PeriodicMonitor {
  constructor(options) {
    this.getState = options.getState ?? (() => ({}))
    this.getIntervalMs = options.getIntervalMs ?? (() => 0)
    this.getSession = options.getSession ?? (() => undefined)
    this.now = options.now ?? (() => Date.now())
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle))
    this.onDue = options.onDue ?? (() => {})
    this.onError = options.onError ?? (() => {})
    this.entries = new Map()
  }

  /** Current interval in milliseconds, or 0 when periodic pushes are off. */
  intervalMs() {
    const raw = Number(this.getIntervalMs())
    return Number.isFinite(raw) && raw > 0 ? raw : 0
  }

  /** Start (or restart) the countdown for a running session. */
  start(sessionId, session) {
    const id = String(sessionId)
    const interval = this.intervalMs()
    this.stop(id)
    if (!interval) return
    const entry = {
      id,
      session,
      timer: null,
      remainingMs: interval,
      intervalMs: interval,
      lastStartedAt: 0,
      paused: false,
      lastSignature: 'none',
    }
    this.entries.set(id, entry)
    this.arm(entry)
  }

  /** Cancel the countdown for a session that stopped running. */
  stop(sessionId) {
    const id = String(sessionId)
    const entry = this.entries.get(id)
    if (!entry) return
    this.clearEntry(entry)
    this.entries.delete(id)
  }

  /** Cancel every countdown (plugin unload or periodic pushes disabled). */
  stopAll() {
    for (const entry of [...this.entries.values()]) {
      this.clearEntry(entry)
      this.entries.delete(entry.id)
    }
  }

  /** Clear one timer handle without touching the entry's remaining time. */
  clearEntry(entry) {
    if (entry.timer === null) return
    try {
      this.clearTimer(entry.timer)
    } catch {
      /* disposal is best effort */
    }
    entry.timer = null
  }

  /** Schedule the next due time from the entry's remaining delay. */
  arm(entry) {
    if (entry.timer !== null || entry.paused) return
    const interval = this.intervalMs()
    if (!interval) return
    if (!(entry.remainingMs > 0)) entry.remainingMs = interval
    entry.lastStartedAt = this.now()
    entry.timer = this.setTimer(() => {
      entry.timer = null
      this.fire(entry)
    }, entry.remainingMs)
  }

  /** Freeze the countdown while a session waits for an approval or answer. */
  pause(sessionId) {
    const entry = this.entries.get(String(sessionId))
    if (!entry || entry.paused) return
    const elapsed = Math.max(0, this.now() - entry.lastStartedAt)
    entry.remainingMs = Math.max(0, entry.remainingMs - elapsed)
    this.clearEntry(entry)
    entry.paused = true
  }

  /** Continue a paused countdown after the interaction settles. */
  resume(sessionId) {
    const entry = this.entries.get(String(sessionId))
    if (!entry || !entry.paused) return
    entry.paused = false
    this.arm(entry)
  }

  /** React to changed settings: keep unchanged timers, restart resized ones. */
  refresh() {
    const interval = this.intervalMs()
    if (!interval) {
      for (const entry of this.entries.values()) this.clearEntry(entry)
      return
    }
    for (const entry of this.entries.values()) {
      if (entry.intervalMs === interval) continue
      this.clearEntry(entry)
      entry.intervalMs = interval
      entry.remainingMs = interval
      if (!entry.paused) this.arm(entry)
    }
  }

  /** Fire one due tick, applying the optional "only new activity" filter. */
  fire(entry) {
    if (entry.paused) return
    const interval = this.intervalMs()
    if (!interval) return
    const state = this.getState() ?? {}
    if (state.notifyPeriodic === false) {
      this.stop(entry.id)
      return
    }
    let session
    try {
      session = typeof entry.session === 'function'
        ? entry.session()
        : entry.session
      if (!session) session = this.getSession(entry.id)
    } catch {
      session = undefined
    }
    if (!session) {
      this.stop(entry.id)
      return
    }
    const activity = activitySummary(session)
    const changed = activity.signature !== entry.lastSignature
    const shouldNotify = state.periodicOnlyNew === true
      ? (changed && activity.signature !== 'none')
      : true
    entry.lastSignature = activity.signature
    if (shouldNotify) {
      try {
        const result = this.onDue(entry.id, session, activity.detail)
        if (result && typeof result.catch === 'function') {
          result.catch((error) => this.onError(error))
        }
      } catch (error) {
        this.onError(error)
      }
    }
    entry.intervalMs = interval
    entry.remainingMs = interval
    this.arm(entry)
  }

  /** Clear every timer when the plugin is disposed. */
  dispose() {
    this.stopAll()
  }
}

// ---------------------------------------------------------------------------
// Push delivery
// ---------------------------------------------------------------------------

/** POST one notification to the MeoW API. Never throws. */
async function sendMeow(job, state) {
  const nickname = String(state.nickname ?? '').trim()
  if (!nickname) return { ok: false, error: '未填写 MeoW 昵称' }
  const payload = {
    title: job.title,
    msg: truncateCharsWithEllipsis(job.msg, MAX_MESSAGE_CHARS),
  }
  if (job.url) payload.url = job.url
  if (state.category) payload.category = state.category
  try {
    const response = await fetch(`${API_ENDPOINT}/${encodeURIComponent(nickname)}`, {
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
    return { ok: false, error, status: body?.status ?? response.status }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

/** POST one notification to a Bark server (iOS). Never throws. */
async function sendBark(job, state) {
  const { key, server } = parseBarkTarget(state.barkKey, state.barkServer)
  if (!key) return { ok: false, error: '未填写 Bark 设备 key' }
  const urgent = job.kind === 'approval' || job.kind === 'question'
  const payload = {
    device_key: key,
    title: clampChars(job.title, 100),
    body: clampChars(job.msg, 1000),
    // Bark groups notifications by `group` in its notification list.
    group: state.category || undefined,
    level: urgent ? 'timeSensitive' : 'active',
  }
  if (job.url) payload.url = job.url
  try {
    const response = await fetch(`${server}/push`, {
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
    if (body && body.code === 200) {
      return { ok: true, detail: typeof body.message === 'string' && body.message ? body.message : '发送成功' }
    }
    const error = body && typeof body.message === 'string' && body.message
      ? body.message
      : `HTTP ${response.status}`
    return { ok: false, error }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

/** Emoji tags ntfy renders in front of a notification. */
function tagsFor(kind) {
  if (kind === 'approval') return ['warning']
  if (kind === 'question') return ['question']
  if (kind === 'test') return ['bell']
  if (kind === 'periodic') return ['hourglass']
  return ['white_check_mark']
}

/** Publish one notification through ntfy (Android / cross-platform). Never throws. */
async function sendNtfy(job, state) {
  const { topic, server } = parseNtfyTarget(state.ntfyTopic, state.ntfyServer)
  if (!topic) return { ok: false, error: '未填写 ntfy 主题' }
  if (!NTFY_TOPIC_PATTERN.test(topic)) {
    return { ok: false, error: 'ntfy 主题只能包含字母、数字、- 和 _，且不超过 64 个字符' }
  }
  const urgent = job.kind === 'approval' || job.kind === 'question'
  const payload = {
    topic,
    title: clampChars(job.title, 250),
    message: truncateUtf8BytesWithEllipsis(job.msg, NTFY_MAX_MESSAGE_BYTES),
    markdown: true,
    priority: urgent ? 4 : 3,
    tags: tagsFor(job.kind),
  }
  if (job.url) payload.click = job.url
  const headers = { 'content-type': 'application/json; charset=utf-8' }
  if (state.ntfyToken) headers.authorization = `Bearer ${state.ntfyToken}`
  try {
    // The JSON publishing endpoint is the server root; the topic travels in the body.
    const response = await fetch(`${server}/`, {
      method: 'POST',
      headers,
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
    if (response.ok && body && typeof body.id === 'string') {
      return { ok: true, detail: '发送成功' }
    }
    const error = body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`
    return { ok: false, error }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

/** Every channel the user has filled in. */
function configuredChannels(state) {
  const channels = []
  if (String(state?.nickname ?? '').trim()) channels.push({ id: 'meow', label: 'MeoW', send: sendMeow })
  if (String(state?.barkKey ?? '').trim()) channels.push({ id: 'bark', label: 'Bark', send: sendBark })
  if (String(state?.ntfyTopic ?? '').trim()) channels.push({ id: 'ntfy', label: 'ntfy', send: sendNtfy })
  return channels
}

/**
 * Send one notification to all configured channels in parallel.
 *
 * The result is `ok` when at least one channel accepted the message; `detail`
 * always lists every channel so the settings page can explain a partial
 * failure. Exported so the delivery contract can be tested without a runtime.
 *
 * @param job - title, body, optional tap URL, and the kind used for priority.
 * @param state - the saved settings.
 * @returns `{ ok, detail, error?, channels }`.
 */
export async function deliver(job, state) {
  const channels = configuredChannels(state)
  if (channels.length === 0) {
    return { ok: false, error: '尚未配置推送渠道（MeoW / Bark / ntfy 至少填写一个）', channels: [] }
  }
  const results = await Promise.all(channels.map(async (channel) => {
    try {
      // Full bodies differ by channel: MeoW uses 1490 characters, ntfy uses
      // 4096 UTF-8 bytes. Re-render the full style for ntfy when the job keeps
      // its source parts; direct callers/tests without parts still get bounded
      // by the sender fallbacks.
      const outgoing = channel.id === 'ntfy' && job.style && job.parts
        ? {
            ...job,
            msg: composeMessage(job.style, job.parts, {
              maxBytes: NTFY_MAX_MESSAGE_BYTES,
              notificationTitle: job.title,
            }),
          }
        : job
      const outcome = await channel.send(outgoing, state)
      return {
        id: channel.id,
        label: channel.label,
        ok: outcome.ok === true,
        ...(outcome.ok
          ? { detail: outcome.detail ?? '发送成功' }
          : { error: outcome.error ?? '发送失败' }),
      }
    } catch (error) {
      return { id: channel.id, label: channel.label, ok: false, error: messageOf(error) }
    }
  }))
  const ok = results.some((result) => result.ok)
  const detail = results.map((result) => `${result.label}：${result.ok ? '成功' : `失败（${result.error}）`}`).join('；')
  const error = ok ? undefined : results.map((result) => `${result.label}：${result.error}`).join('；')
  return { ok, detail, error, channels: results }
}

/** Serial queue that respects the MeoW per-minute and per-hour limits. */
class Notifier {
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
        if (configuredChannels(state).length === 0) {
          job.resolve({ ok: false, error: '尚未配置推送渠道（MeoW / Bark / ntfy 至少填写一个）' })
          continue
        }
        const wait = this.lastAttemptAt + MIN_SEND_INTERVAL_MS - Date.now()
        if (wait > 0) await sleep(wait)
        const now = Date.now()
        const meowActive = Boolean(String(state.nickname ?? '').trim())
        if (meowActive && !this.admitsSend(now)) {
          job.resolve({ ok: false, error: '已达到 MeoW 的发送频率上限（每小时 60 条 / 每天 1000 条），本条已跳过' })
          continue
        }
        this.lastAttemptAt = Date.now()
        // Only MeoW publishes a quota; these counters track its sends alone.
        if (meowActive) this.sentAt.push(this.lastAttemptAt)
        const result = await deliver(job, state)
        for (const channel of result.channels ?? []) {
          if (!channel.ok) warn(this.ctx, `meow-notify: ${channel.label} push failed: ${channel.error}`)
        }
        this.diagnostics.lastSend = {
          at: Date.now(),
          kind: job.kind ?? 'unknown',
          ok: result.ok === true,
          detail: result.ok === true ? (result.detail ?? '') : (result.error ?? ''),
          channels: (result.channels ?? []).map((channel) => ({
            id: channel.id,
            label: channel.label,
            ok: channel.ok === true,
            ...(channel.ok ? {} : { error: channel.error }),
          })),
        }
        job.resolve(result)
      }
    } finally {
      this.pumping = false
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
    const parts = {
      statusLabel,
      header: sessionLabel(session),
      sessionTitle: titleOf(this.ctx, session),
      project: projectOf(session),
      detail,
    }
    const msg = composeMessage(style, parts, { notificationTitle: title })
    return this.enqueue({
      kind,
      title,
      msg,
      style,
      parts,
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

  /** Report the latest activity of a task that is still running. */
  notifyPeriodic(session, detail) {
    return this.push('periodic', session, 'DSH · 任务进行中', '进行中', detail)
  }

  /** Deliver a manual test push using the saved settings. */
  async test() {
    await this.store.ready
    if (configuredChannels(this.store.state).length === 0) {
      return { ok: false, error: '请至少填写一个推送渠道（MeoW / Bark / ntfy）' }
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
  const notifier = new Notifier(ctx, store)

  mountRoutes(ctx, store, notifier)

  /** Last observed agent status, so only a running -> idle transition reports a turn. */
  const statuses = new Map()
  /** In-flight approvals/questions per session, suppressing the idle report. */
  const interactions = new Map()
  /** Sessions currently running, kept for settings changes and periodic ticks. */
  const activeSessions = new Map()

  const periodic = new PeriodicMonitor({
    getState: () => store.state,
    getIntervalMs: () => (store.state.notifyPeriodic ? store.state.periodicInterval * 60 * 1000 : 0),
    getSession: (sessionId) => activeSessions.get(String(sessionId)),
    onDue: (sessionId, session, detail) => {
      if (!store.state.notifyPeriodic) return undefined
      notifier.recordEvent('periodic', sessionId, detail)
      return notifier.notifyPeriodic(session, detail)
    },
    onError: (error) => warn(ctx, `meow-notify: periodic push failed: ${messageOf(error)}`),
  })

  const periodicAllowed = (session) => (
    store.state.notifyPeriodic
    && (store.state.notifyChild === true || !isChildSession(session))
  )

  /** Apply saved settings immediately to all running sessions. */
  const syncPeriodic = () => {
    try {
      if (!store.state.notifyPeriodic) {
        periodic.stopAll()
        return
      }
      periodic.refresh()
      for (const [sessionId, session] of activeSessions) {
        if (!periodicAllowed(session)) {
          periodic.stop(sessionId)
          continue
        }
        if (!periodic.entries.has(sessionId)) periodic.start(sessionId, session)
      }
      for (const sessionId of [...periodic.entries.keys()]) {
        if (!activeSessions.has(sessionId)) periodic.stop(sessionId)
      }
    } catch (error) {
      warn(ctx, `meow-notify: periodic settings sync failed: ${messageOf(error)}`)
    }
  }
  store.onChange = syncPeriodic

  ctx.effect(() => () => {
    periodic.dispose()
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }, 'meow-notify: pending timers')

  // An agent already mid-turn when this plugin loads never emits its `running`
  // transition; recording it here lets that turn's idle still report. Idle
  // agents emit nothing on their own, so this cannot produce a stale report.
  try {
    for (const agent of ctx.get('agents')?.list?.() ?? []) {
      if (agent?.id === undefined) continue
      statuses.set(String(agent.id), 'running')
      if (agent.status === 'running') {
        const session = findSession(ctx, agent)
        if (session) activeSessions.set(String(agent.id), session)
      }
    }
  } catch {
    /* the registry is optional */
  }
  void store.ready.then(syncPeriodic)

  const bump = (sessionId, delta) => {
    const previous = interactions.get(sessionId) ?? 0
    const next = previous + delta
    if (next > 0) {
      interactions.set(sessionId, next)
      if (previous === 0) periodic.pause(sessionId)
    } else {
      interactions.delete(sessionId)
      if (previous > 0) periodic.resume(sessionId)
    }
  }

  ctx.on('agent/status', (payload) => {
    try {
      const agent = payload?.agent
      const next = payload?.status
      if (!agent || !next) return
      const sessionId = String(agent.id)
      const previous = statuses.get(sessionId)
      statuses.set(sessionId, next)
      if (next === 'running') {
        const session = findSession(ctx, agent)
        if (session) {
          activeSessions.set(sessionId, session)
          if (periodicAllowed(session) && !periodic.entries.has(sessionId)) {
            periodic.start(sessionId, session)
            if ((interactions.get(sessionId) ?? 0) > 0) periodic.pause(sessionId)
          }
        }
        return
      }
      if (next === 'idle') {
        activeSessions.delete(sessionId)
        periodic.stop(sessionId)
      }
      if (next !== 'idle' || previous !== 'running') return
      if ((interactions.get(sessionId) ?? 0) > 0) return

      const session = findSession(ctx, agent)
      if (!session) return
      notifier.recordEvent('idle', sessionId)

      if (!allowsCompletion(store.state, session)) return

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
    const sessionId = agent ? String(agent.id) : undefined
    try {
      if (sessionId !== undefined) bump(sessionId, 1)
      const session = agent ? findSession(ctx, agent) : undefined
      const first = Array.isArray(request?.questions) ? request.questions[0] : undefined
      notifier.recordEvent('question', sessionId, first?.header ?? first?.question)
      if (store.state.notifyQuestion) {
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
      if (sessionId !== undefined) bump(sessionId, -1)
    }
  })
}
