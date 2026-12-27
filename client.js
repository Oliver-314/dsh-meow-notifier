/**
 * MeoW notification settings page (browser half).
 *
 * The copy for this file is intentionally dependency free: React comes from the
 * browser module table, theme styling comes from `--dsw-alias-*` tokens, and the
 * page talks to its own Host half through two exact routes under
 * `/meow-notify/api/`. It renders on the bundle's page under Plugins.
 */
window.__ModuleLoader__.load({
  id: 'dsh-meow-notifier',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    /** Slot key: a bundle's own configuration is dispatched by package name. */
    const PKG = 'dsh-meow-notifier'
    /** Locale namespace owned by this plugin. */
    const NS = 'meowNotify'

    const zh = {
      lead: 'AI 完成任务、等待你确认或需要你回答时，通过 MeoW / Bark / ntfy 推送到手机；填写多个渠道会同时发送。',
      channels: '推送渠道',
      meowName: 'MeoW（鸿蒙）',
      meowHint: '鸿蒙上的推送服务，按注册昵称发送。',
      nickname: 'MeoW 昵称',
      nicknameHint: '填写 MeoW App 中注册的昵称；留空则不通过 MeoW 发送。昵称需完全一致，多次输错可能导致 IP 被封禁。',
      category: '通知分类',
      categoryHint: '可选，最多 10 个字，例如 DSH；Bark 会用它作为通知分组。',
      barkName: 'Bark（iOS）',
      barkHint: '在 Bark App 中复制设备 key，也可以直接粘贴 App 里的推送 URL。',
      barkKey: '设备 key',
      barkKeyHint: '形如 https://api.day.app/xxxxxxxx 的地址也可以，会自动识别。',
      barkServer: '服务器地址（可选）',
      barkServerHint: '自建 Bark 服务器时填写，留空使用 https://api.day.app。',
      ntfyName: 'ntfy（Android / 跨平台）',
      ntfyHint: '在 ntfy App 中订阅一个主题，把主题名填在这里；主题相当于密码，请使用不易猜到的名字。支持 Markdown 文本。',
      ntfyTopic: '主题',
      ntfyTopicHint: '也可以粘贴完整地址，例如 https://ntfy.sh/mytopic。',
      ntfyServer: '服务器地址（可选）',
      ntfyServerHint: '留空使用 https://ntfy.sh；也可以填写自建服务器。',
      ntfyToken: '访问令牌（可选）',
      ntfyTokenHint: '只有受保护的主题才需要，形如 tk_...；令牌只保存在本机。',
      channelOn: '已填写',
      channelOff: '未填写',
      events: '通知时机',
      done: '任务完成时',
      doneHint: '一轮工作结束后发送，并附上最后一段回复。',
      approval: '需要你确认时',
      approvalHint: '工具调用等待你批准超过 2 秒后发送。',
      question: 'AI 向你提问时',
      questionHint: 'AI 请你选择或补充信息时发送。',
      subagent: '子代理完成时',
      subagentHint: '子代理独立完成任务时也通知；无论开关如何，审批和提问仍会通知。',
      periodicSection: '长任务定时状态',
      periodic: '开启定时状态通知',
      periodicHint: '任务持续运行期间定期发送最近活动摘要；等待确认或回答时暂停计时。',
      interval: '通知间隔',
      intervalHint: '每 5–1440 分钟发送一次；修改间隔后会从当前任务重新计时。',
      interval15: '15 分钟',
      interval30: '30 分钟',
      interval60: '60 分钟',
      interval120: '120 分钟',
      intervalMinutes: '分钟',
      periodicOnlyNew: '仅在有新活动时通知',
      periodicOnlyNewHint: '每个周期只有在出现新的助手回复或工具调用时才发送，否则跳过。',
      style: '消息格式',
      styleHint: 'MeoW 通知栏约 180 字，精简版连同标题控制在 180 字内；完整版 MeoW 最长 1490 字，ntfy 最长 4096 字节。',
      styleFull: '完整版',
      styleCompact: '精简版',
      styleStatus: '仅状态',
      styleFullHint: '标题、项目与完整摘要（按渠道上限自动截断）',
      styleCompactHint: '状态、会话与尽量完整的摘要（适配 180 字通知栏）',
      styleStatusHint: '只发“已完成 / 等待确认”等状态',
      save: '保存',
      saving: '保存中…',
      test: '发送测试通知',
      testing: '发送中…',
      saved: '设置已保存。',
      needChannel: '请至少填写一个推送渠道（MeoW / Bark / ntfy）。',
      testSent: '测试通知已发送，请查看手机。',
      testFailed: '发送失败：{error}',
      saveFailed: '保存失败：{error}',
      loadFailed: '读取设置失败：{error}',
      retry: '重试',
      loading: '正在读取设置…',
      lastSend: '最近一次通知：{text}',
      lastOk: '发送成功',
      lastFail: '失败（{error}）',
      privacy: '昵称、设备 key 与令牌只保存在本机；通知分别通过各渠道的官方接口发送。',
      dirty: '有未保存的修改',
    }

    const en = {
      lead: 'When the AI finishes a task, waits for your approval, or needs an answer, MeoW, Bark, or ntfy pushes it to your phone. Every filled-in channel receives each notification.',
      channels: 'Push channels',
      meowName: 'MeoW (HarmonyOS)',
      meowHint: 'A HarmonyOS push service reached by the nickname registered in its app.',
      nickname: 'MeoW nickname',
      nicknameHint: 'The nickname registered in the MeoW app. Leave it blank to stop sending through MeoW. It must match exactly; repeated wrong nicknames can get this IP banned.',
      category: 'Notification category',
      categoryHint: 'Optional, up to 10 characters, for example DSH; Bark uses it as the notification group.',
      barkName: 'Bark (iOS)',
      barkHint: 'Copy the device key from the Bark app, or paste the push URL the app shows.',
      barkKey: 'Device key',
      barkKeyHint: 'A URL such as https://api.day.app/xxxxxxxx also works and is parsed automatically.',
      barkServer: 'Server (optional)',
      barkServerHint: 'Only for a self-hosted Bark server; leave blank for https://api.day.app.',
      ntfyName: 'ntfy (Android / cross-platform)',
      ntfyHint: 'Subscribe to a topic in the ntfy app and enter the topic name here. A topic works like a password, so pick an unguessable name. Markdown text is supported.',
      ntfyTopic: 'Topic',
      ntfyTopicHint: 'You can also paste a full address such as https://ntfy.sh/mytopic.',
      ntfyServer: 'Server (optional)',
      ntfyServerHint: 'Leave blank for https://ntfy.sh, or enter a self-hosted server.',
      ntfyToken: 'Access token (optional)',
      ntfyTokenHint: 'Only needed for protected topics, usually tk_...; the token stays on this machine.',
      channelOn: 'Configured',
      channelOff: 'Empty',
      events: 'When to notify',
      done: 'Task finished',
      doneHint: 'Sent when a run settles, with the last reply attached.',
      approval: 'Waiting for approval',
      approvalHint: 'Sent when a tool call has waited for your decision for over 2 seconds.',
      question: 'AI asks a question',
      questionHint: 'Sent when the AI wants you to choose or add information.',
      subagent: 'Subagent finished',
      subagentHint: 'Also notify when a delegated subagent completes its task. Approval and question alerts still notify regardless of this switch.',
      periodicSection: 'Periodic status for long tasks',
      periodic: 'Enable periodic status',
      periodicHint: 'Send the latest activity summary while a task keeps running; the timer pauses while approval or a question waits.',
      interval: 'Interval',
      intervalHint: 'Send every 5–1440 minutes; changing the interval restarts the current task countdown.',
      interval15: '15 min',
      interval30: '30 min',
      interval60: '60 min',
      interval120: '120 min',
      intervalMinutes: 'minutes',
      periodicOnlyNew: 'Only when there is new activity',
      periodicOnlyNewHint: 'In each interval, send only when a new assistant reply or tool call appears; otherwise skip.',
      style: 'Message format',
      styleHint: 'MeoW notifications show about 180 characters. Compact fits within 180 including the title; Full allows up to 1490 characters on MeoW and 4096 bytes on ntfy.',
      styleFull: 'Full',
      styleCompact: 'Compact',
      styleStatus: 'Status only',
      styleFullHint: 'Title, project, and the whole summary (truncated per channel limit)',
      styleCompactHint: 'Status, session, and as much of the reply as fits',
      styleStatusHint: 'Only “done / waiting” and the session',
      save: 'Save',
      saving: 'Saving…',
      test: 'Send test notification',
      testing: 'Sending…',
      saved: 'Settings saved.',
      needChannel: 'Fill in at least one channel (MeoW / Bark / ntfy).',
      testSent: 'Test notification sent. Check your phone.',
      testFailed: 'Send failed: {error}',
      saveFailed: 'Save failed: {error}',
      loadFailed: 'Could not read settings: {error}',
      retry: 'Retry',
      loading: 'Reading settings…',
      lastSend: 'Last notification: {text}',
      lastOk: 'delivered',
      lastFail: 'failed ({error})',
      privacy: 'The nickname, device key, and tokens stay on this machine; notifications go through each channel’s official API.',
      dirty: 'Unsaved changes',
    }

    const CSS = `
.meow-page{display:flex;flex-direction:column;gap:14px;width:100%;max-width:760px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.meow-lead{margin:0;color:var(--dsw-alias-label-secondary)}
.meow-field{display:flex;flex-direction:column;gap:6px}
.meow-label{font-size:13px;color:var(--dsw-alias-label-primary)}
.meow-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.meow-input{height:34px;width:100%;max-width:360px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;outline:none}
.meow-input:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,transparent)}
.meow-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.meow-row-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.meow-section{margin:4px 0 0;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.meow-switch{position:relative;flex:none;width:36px;height:20px;border:none;border-radius:10px;background:var(--dsw-alias-border-l2);cursor:pointer;padding:0;transition:background .15s ease}
.meow-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.meow-switch:disabled{opacity:.5;cursor:default}
.meow-switch-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s ease;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.meow-switch[aria-checked="true"] .meow-switch-knob{transform:translateX(16px)}
.meow-seg{display:inline-flex;flex:none;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden}
.meow-seg-btn{height:28px;padding:0 12px;border:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.meow-seg-btn+.meow-seg-btn{border-left:.5px solid var(--dsw-alias-border-l2)}
.meow-seg-btn[aria-pressed="true"]{background:var(--dsw-alias-brand-primary);color:#fff}
.meow-seg-btn:disabled{opacity:.5;cursor:default}
.meow-seg-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.meow-interval{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.meow-interval .meow-input{width:84px;height:28px;padding:0 8px}
.meow-tabs{display:flex;gap:6px;flex-wrap:wrap}
.meow-tab{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.meow-tab[aria-selected="true"]{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);font-weight:600}
.meow-tab:disabled{opacity:.5;cursor:default}
.meow-tab-badge{font-size:10px;line-height:16px;padding:0 6px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary)}
.meow-tab-badge[data-on="true"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent)}
.meow-channel{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.meow-channel[data-active="false"]{display:none}
.meow-badge{flex:none;font-size:11px;line-height:18px;padding:0 8px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary)}
.meow-badge[data-on="true"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent)}
.meow-actions{display:flex;align-items:center;gap:10px;margin-top:4px;flex-wrap:wrap}
.meow-primary{height:32px;padding:0 14px;border:none;border-radius:8px;background:var(--dsw-alias-brand-primary);color:#fff;font:inherit;font-size:13px;cursor:pointer}
.meow-secondary{height:32px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.meow-primary:disabled,.meow-secondary:disabled{opacity:.5;cursor:default}
.meow-notice{margin:0;font-size:12px}
.meow-notice.ok{color:var(--dsw-alias-state-success-primary)}
.meow-notice.error{color:var(--dsw-alias-state-error-primary)}
.meow-notice.info{color:var(--dsw-alias-label-tertiary)}
`

    /** Resolve a route against the document mount point (reverse-proxy safe). */
    function apiPath(path) {
      try {
        const base = typeof document === 'undefined' ? undefined : document.baseURI
        if (!base) return path
        return new URL(path.replace(/^\/+/u, ''), base).pathname
      } catch {
        return path
      }
    }

    /** Replace `{name}` placeholders. */
    function interpolate(text, params) {
      if (!params) return text
      return String(text).replace(/\{(\w+)\}/gu, (match, key) => {
        const value = params[key]
        return value === undefined || value === null ? match : String(value)
      })
    }

    /** One JSON call to the Host half; a business failure becomes an Error. */
    async function apiRequest(path, init) {
      const request = init ?? {}
      const response = await fetch(apiPath(`/meow-notify/api/${path}`), {
        cache: 'no-store',
        credentials: 'same-origin',
        ...request,
        headers: { 'content-type': 'application/json', ...(request.headers ?? {}) },
      })
      let body
      try {
        body = await response.json()
      } catch {
        body = undefined
      }
      if (body && body.ok === false) throw new Error(body.error || `HTTP ${response.status}`)
      if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`)
      return body
    }

    /** Whether a channel field has any non-whitespace content. */
    function filled(value) {
      return String(value ?? '').trim() !== ''
    }

    /** Whether at least one push channel is configured. */
    function anyChannel(state) {
      return filled(state?.nickname) || filled(state?.barkKey) || filled(state?.ntfyTopic)
    }

    /** Open on the first channel that already has data. */
    function suggestTab(state) {
      if (filled(state?.nickname)) return 'meow'
      if (filled(state?.barkKey)) return 'bark'
      if (filled(state?.ntfyTopic)) return 'ntfy'
      return 'meow'
    }

    /** Keep the Host's own `t` where available and degrade to local copy. */
    function createTranslator(ctx) {
      let bound
      try {
        bound = ctx.locale.bind(NS)
      } catch {
        bound = undefined
      }
      return (key, params) => {
        let text
        if (typeof bound === 'function') {
          try {
            text = bound(key, params)
          } catch {
            text = undefined
          }
        }
        if (typeof text !== 'string' || text.length === 0 || text === key) {
          let language = 'zh'
          try {
            const snapshot = ctx.locale.getLocale?.()
            language = String(snapshot?.active ?? snapshot?.id ?? 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en'
          } catch {
            language = 'zh'
          }
          text = (language === 'zh' ? zh : en)[key] ?? key
        }
        return interpolate(text, params)
      }
    }

    /** Accessible switch matching the host's switch behavior. */
    function Switch(props) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': props.checked === true,
        'aria-label': props.label,
        className: 'meow-switch',
        disabled: props.disabled === true,
        onClick: () => props.onChange(props.checked !== true),
      }, h('span', { className: 'meow-switch-knob' }))
    }

    /** One label + hint + control row. */
    function Row(props) {
      return h('div', { className: 'meow-row' },
        h('div', { className: 'meow-row-text' },
          h('div', { className: 'meow-label' }, props.label),
          props.hint ? h('p', { className: 'meow-hint' }, props.hint) : null,
        ),
        props.children,
      )
    }

    /** One labelled input with an optional hint. */
    function Field(props) {
      return h('label', { className: 'meow-field' },
        h('span', { className: 'meow-label' }, props.label),
        h('input', {
          className: 'meow-input',
          type: props.secret === true ? 'password' : 'text',
          value: props.value ?? '',
          placeholder: props.placeholder ?? '',
          maxLength: props.maxLength,
          autoComplete: 'off',
          spellCheck: false,
          disabled: props.disabled === true,
          onChange: (event) => props.onChange(event.currentTarget.value),
        }),
        props.hint ? h('span', { className: 'meow-hint' }, props.hint) : null,
      )
    }

    /** One channel panel: hint and fields, shown while its tab is active. */
    function Channel(props) {
      return h('div', { className: 'meow-channel', 'data-active': props.active === true },
        props.hint ? h('p', { className: 'meow-hint' }, props.hint) : null,
        props.children,
      )
    }

    return {
      name: 'meow-notify:settings',
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = createTranslator(ctx)

        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'meow-notify: dictionaries')

        if (typeof document !== 'undefined') {
          const tag = document.createElement('style')
          tag.dataset.plugin = PKG
          tag.textContent = CSS
          document.head.appendChild(tag)
          ctx.effect(() => () => {
            tag.remove()
          }, 'meow-notify: styles')
        }

        /** The bundle's own configuration page. */
        function Page(props) {
          const [phase, setPhase] = React.useState('loading')
          const [saved, setSaved] = React.useState(null)
          const [draft, setDraft] = React.useState(null)
          const [meta, setMeta] = React.useState(null)
          const [busy, setBusy] = React.useState('')
          const [notice, setNotice] = React.useState(null)
          // Which push platform's fields are visible; the labels stay in one row.
          const [tab, setTab] = React.useState('meow')

          const dirty = saved !== null && draft !== null && JSON.stringify(saved) !== JSON.stringify(draft)

          const load = React.useCallback(async () => {
            setPhase('loading')
            setNotice(null)
            try {
              const body = await apiRequest('state')
              setSaved(body.state)
              setDraft(body.state)
              setTab(suggestTab(body.state))
              setMeta({ diagnostics: body.diagnostics, url: body.url })
              setPhase('ready')
            } catch (error) {
              setPhase('error')
              setNotice({ tone: 'error', text: t('loadFailed', { error: error.message }) })
            }
          }, [])

          const refreshMeta = React.useCallback(async () => {
            try {
              const body = await apiRequest('state')
              setMeta({ diagnostics: body.diagnostics, url: body.url })
            } catch {
              /* diagnostics are optional */
            }
          }, [])

          React.useEffect(() => {
            void load()
          }, [load])

          // The bundle configuration slot asks for `page`; a summary render is
          // not part of this surface and must not repeat the form.
          if (props?.view === 'summary') return null

          const setField = (key, value) => {
            setDraft((current) => (current === null ? current : { ...current, [key]: value }))
          }

          const persist = async () => {
            const body = await apiRequest('state', {
              method: 'POST',
              body: JSON.stringify(draft),
            })
            setSaved(body.state)
            setDraft(body.state)
            return body.state
          }

          const save = async () => {
            if (draft === null || busy !== '') return
            setBusy('save')
            setNotice(null)
            try {
              await persist()
              setNotice({ tone: 'ok', text: t('saved') })
              await refreshMeta()
            } catch (error) {
              setNotice({ tone: 'error', text: t('saveFailed', { error: error.message }) })
            } finally {
              setBusy('')
            }
          }

          const test = async () => {
            if (draft === null || busy !== '') return
            setBusy('test')
            setNotice(null)
            try {
              if (!anyChannel(draft)) throw new Error(t('needChannel'))
              await persist()
              const body = await apiRequest('test', { method: 'POST' })
              const detail = body?.detail ? `（${body.detail}）` : ''
              setNotice({ tone: 'ok', text: t('testSent') + detail })
              await refreshMeta()
            } catch (error) {
              setNotice({ tone: 'error', text: t('testFailed', { error: error.message }) })
            } finally {
              setBusy('')
            }
          }

          if (phase === 'loading') {
            return h('div', { className: 'meow-page' }, h('p', { className: 'meow-hint' }, t('loading')))
          }

          if (phase === 'error' || draft === null) {
            return h('div', { className: 'meow-page' },
              h('p', { className: 'meow-notice error', role: 'status' }, notice?.text ?? t('loadFailed', { error: '' })),
              h('div', { className: 'meow-actions' },
                h('button', { type: 'button', className: 'meow-secondary', onClick: () => { void load() } }, t('retry')),
              ),
            )
          }

          const disabled = busy !== ''
          // The style control is only meaningful once the Host half reports the
          // field; an older Host bundle without it would silently drop the save.
          const styleSupported = typeof saved?.messageStyle === 'string'
          const last = meta?.diagnostics?.lastSend
          const lastText = last
            ? (last.ok === true
                ? String(last.detail || t('lastOk'))
                : t('lastFail', { error: String(last.detail || '').slice(0, 120) }))
            : ''

          return h('div', { className: 'meow-page' },
            h('p', { className: 'meow-lead' }, t('lead')),

            h('div', { className: 'meow-section' }, t('channels')),

            h('div', { className: 'meow-tabs', role: 'tablist', 'aria-label': t('channels') },
              ...[
                ['meow', t('meowName'), filled(draft.nickname)],
                ['bark', t('barkName'), filled(draft.barkKey)],
                ['ntfy', t('ntfyName'), filled(draft.ntfyTopic)],
              ].map(([id, name, on]) => h('button', {
                key: id,
                type: 'button',
                role: 'tab',
                className: 'meow-tab',
                'aria-selected': tab === id,
                disabled,
                onClick: () => setTab(id),
              },
                h('span', null, name),
                h('span', { className: 'meow-tab-badge', 'data-on': on }, on ? t('channelOn') : t('channelOff')),
              )),
            ),

            h(Channel, {
              hint: t('meowHint'),
              active: tab === 'meow',
            },
              h(Field, {
                label: t('nickname'),
                value: draft.nickname ?? '',
                placeholder: 'your-meow-nickname',
                hint: t('nicknameHint'),
                disabled,
                onChange: (value) => setField('nickname', value),
              }),
              h(Field, {
                label: t('category'),
                value: draft.category ?? '',
                placeholder: 'DSH',
                maxLength: 10,
                hint: t('categoryHint'),
                disabled,
                onChange: (value) => setField('category', value),
              }),
            ),

            h(Channel, {
              hint: t('barkHint'),
              active: tab === 'bark',
            },
              h(Field, {
                label: t('barkKey'),
                value: draft.barkKey ?? '',
                placeholder: 'https://api.day.app/your-key',
                hint: t('barkKeyHint'),
                disabled,
                onChange: (value) => setField('barkKey', value),
              }),
              h(Field, {
                label: t('barkServer'),
                value: draft.barkServer ?? '',
                placeholder: 'https://api.day.app',
                hint: t('barkServerHint'),
                disabled,
                onChange: (value) => setField('barkServer', value),
              }),
            ),

            h(Channel, {
              hint: t('ntfyHint'),
              active: tab === 'ntfy',
            },
              h(Field, {
                label: t('ntfyTopic'),
                value: draft.ntfyTopic ?? '',
                placeholder: 'dsh-notify-8f3k',
                hint: t('ntfyTopicHint'),
                disabled,
                onChange: (value) => setField('ntfyTopic', value),
              }),
              h(Field, {
                label: t('ntfyServer'),
                value: draft.ntfyServer ?? '',
                placeholder: 'https://ntfy.sh',
                hint: t('ntfyServerHint'),
                disabled,
                onChange: (value) => setField('ntfyServer', value),
              }),
              h(Field, {
                label: t('ntfyToken'),
                value: draft.ntfyToken ?? '',
                placeholder: 'tk_…',
                secret: true,
                hint: t('ntfyTokenHint'),
                disabled,
                onChange: (value) => setField('ntfyToken', value),
              }),
            ),

            h('div', { className: 'meow-section' }, t('events')),

            h(Row, { label: t('done'), hint: t('doneHint') },
              h(Switch, {
                checked: draft.notifyDone !== false,
                onChange: (value) => setField('notifyDone', value),
                disabled,
                label: t('done'),
              }),
            ),
            h(Row, { label: t('approval'), hint: t('approvalHint') },
              h(Switch, {
                checked: draft.notifyApproval !== false,
                onChange: (value) => setField('notifyApproval', value),
                disabled,
                label: t('approval'),
              }),
            ),
            h(Row, { label: t('question'), hint: t('questionHint') },
              h(Switch, {
                checked: draft.notifyQuestion !== false,
                onChange: (value) => setField('notifyQuestion', value),
                disabled,
                label: t('question'),
              }),
            ),
            typeof saved?.notifyChild === 'boolean'
              ? h(Row, { label: t('subagent'), hint: t('subagentHint') },
                  h(Switch, {
                    checked: draft.notifyChild === true,
                    onChange: (value) => setField('notifyChild', value),
                    disabled,
                    label: t('subagent'),
                  }),
                )
              : null,

            typeof saved?.notifyPeriodic === 'boolean'
              ? h('div', { className: 'meow-section' }, t('periodicSection'))
              : null,
            typeof saved?.notifyPeriodic === 'boolean'
              ? h(Row, { label: t('periodic'), hint: t('periodicHint') },
                  h(Switch, {
                    checked: draft.notifyPeriodic === true,
                    onChange: (value) => setField('notifyPeriodic', value),
                    disabled,
                    label: t('periodic'),
                  }),
                )
              : null,
            typeof saved?.notifyPeriodic === 'boolean'
              ? h(Row, { label: t('interval'), hint: t('intervalHint') },
                  h('div', { className: 'meow-interval' },
                    h('div', { className: 'meow-seg', role: 'group', 'aria-label': t('interval') },
                      ...[15, 30, 60, 120].map((value) =>
                        h('button', {
                          key: value,
                          type: 'button',
                          className: 'meow-seg-btn',
                          'aria-pressed': Number(draft.periodicInterval) === value,
                          disabled: disabled || draft.notifyPeriodic !== true,
                          onClick: () => setField('periodicInterval', value),
                        }, t(`interval${value}`)),
                      ),
                    ),
                    h('input', {
                      className: 'meow-input',
                      type: 'number',
                      min: 5,
                      max: 1440,
                      step: 1,
                      value: draft.periodicInterval ?? 30,
                      'aria-label': t('intervalMinutes'),
                      disabled: disabled || draft.notifyPeriodic !== true,
                      onChange: (event) => {
                        const raw = event.currentTarget.value
                        setField('periodicInterval', raw === '' ? 30 : raw)
                      },
                    }),
                    h('span', { className: 'meow-hint' }, t('intervalMinutes')),
                  ),
                )
              : null,
            typeof saved?.notifyPeriodic === 'boolean'
              ? h(Row, { label: t('periodicOnlyNew'), hint: t('periodicOnlyNewHint') },
                  h(Switch, {
                    checked: draft.periodicOnlyNew === true,
                    onChange: (value) => setField('periodicOnlyNew', value),
                    disabled: disabled || draft.notifyPeriodic !== true,
                    label: t('periodicOnlyNew'),
                  }),
                )
              : null,

            styleSupported
              ? h(Row, { label: t('style'), hint: t('styleHint') },
                  h('div', { className: 'meow-seg', role: 'group', 'aria-label': t('style') },
                    ...[['full', 'styleFull'], ['compact', 'styleCompact'], ['status', 'styleStatus']].map(([value, key]) =>
                      h('button', {
                        key: value,
                        type: 'button',
                        className: 'meow-seg-btn',
                        'aria-pressed': (draft.messageStyle ?? 'compact') === value,
                        disabled,
                        onClick: () => setField('messageStyle', value),
                      }, t(key))),
                  ),
                )
              : null,

            h('div', { className: 'meow-actions' },
              h('button', {
                type: 'button',
                className: 'meow-primary',
                disabled: disabled || !dirty,
                onClick: () => { void save() },
              }, busy === 'save' ? t('saving') : t('save')),
              h('button', {
                type: 'button',
                className: 'meow-secondary',
                disabled: disabled || !anyChannel(draft),
                onClick: () => { void test() },
              }, busy === 'test' ? t('testing') : t('test')),
              dirty ? h('span', { className: 'meow-hint' }, t('dirty')) : null,
            ),

            notice ? h('p', { className: `meow-notice ${notice.tone}`, role: 'status' }, notice.text) : null,
            lastText ? h('p', { className: 'meow-hint' }, t('lastSend', { text: lastText })) : null,
            h('p', { className: 'meow-hint' }, t('privacy')),
          )
        }

        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PKG,
        }, Page))
      },
    }
  },
})
