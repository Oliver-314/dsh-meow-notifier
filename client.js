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
      lead: 'AI 完成任务、等待你确认或需要你回答时，通过 MeoW 推送到手机。',
      nickname: 'MeoW 昵称',
      nicknameHint: '填写 MeoW App 中注册的昵称；留空则不会发送任何通知。昵称需完全一致，多次输错可能导致 IP 被封禁。',
      category: '通知分类',
      categoryHint: '可选，最多 10 个字，例如 DSH。',
      events: '通知时机',
      done: '任务完成时',
      doneHint: '一轮工作结束后发送，并附上最后一段回复。',
      approval: '需要你确认时',
      approvalHint: '工具调用等待你批准超过 2 秒后发送。',
      question: 'AI 向你提问时',
      questionHint: 'AI 请你选择或补充信息时发送。',
      style: '消息格式',
      styleHint: '手机端通知约 180 字，精简版控制在 180 字以内；完整版可能被截断。',
      styleFull: '完整版',
      styleCompact: '精简版',
      styleStatus: '仅状态',
      styleFullHint: '标题、项目与完整摘要',
      styleCompactHint: '状态、会话与一句话摘要',
      styleStatusHint: '只发“已完成 / 等待确认”等状态',
      save: '保存',
      saving: '保存中…',
      test: '发送测试通知',
      testing: '发送中…',
      saved: '设置已保存。',
      needNickname: '请先填写 MeoW 昵称。',
      testSent: '测试通知已发送，请查看手机。',
      testFailed: '发送失败：{error}',
      saveFailed: '保存失败：{error}',
      loadFailed: '读取设置失败：{error}',
      retry: '重试',
      loading: '正在读取设置…',
      lastSend: '最近一次通知：{text}',
      lastOk: '发送成功',
      lastFail: '失败（{error}）',
      privacy: '昵称只保存在本机；通知通过 MeoW 官方接口发送。',
      dirty: '有未保存的修改',
    }

    const en = {
      lead: 'When the AI finishes a task, waits for your approval, or needs an answer, MeoW pushes it to your phone.',
      nickname: 'MeoW nickname',
      nicknameHint: 'The nickname registered in the MeoW app. Leave it blank to disable every notification. It must match exactly; repeated wrong nicknames can get this IP banned.',
      category: 'Notification category',
      categoryHint: 'Optional, up to 10 characters, for example DSH.',
      events: 'When to notify',
      done: 'Task finished',
      doneHint: 'Sent when a run settles, with the last reply attached.',
      approval: 'Waiting for approval',
      approvalHint: 'Sent when a tool call has waited for your decision for over 2 seconds.',
      question: 'AI asks a question',
      questionHint: 'Sent when the AI wants you to choose or add information.',
      style: 'Message format',
      styleHint: 'Phone notifications show about 180 characters. Compact stays within that budget; full may be cut.',
      styleFull: 'Full',
      styleCompact: 'Compact',
      styleStatus: 'Status only',
      styleFullHint: 'Title, project, and the whole summary',
      styleCompactHint: 'Status, session, and one sentence',
      styleStatusHint: 'Only “done / waiting” and the session',
      save: 'Save',
      saving: 'Saving…',
      test: 'Send test notification',
      testing: 'Sending…',
      saved: 'Settings saved.',
      needNickname: 'Enter your MeoW nickname first.',
      testSent: 'Test notification sent. Check your phone.',
      testFailed: 'Send failed: {error}',
      saveFailed: 'Save failed: {error}',
      loadFailed: 'Could not read settings: {error}',
      retry: 'Retry',
      loading: 'Reading settings…',
      lastSend: 'Last notification: {text}',
      lastOk: 'delivered',
      lastFail: 'failed ({error})',
      privacy: 'The nickname stays on this machine; notifications go through the official MeoW API.',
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
            language = String(ctx.locale.getLocale()?.id ?? 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en'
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

          const dirty = saved !== null && draft !== null && JSON.stringify(saved) !== JSON.stringify(draft)

          const load = React.useCallback(async () => {
            setPhase('loading')
            setNotice(null)
            try {
              const body = await apiRequest('state')
              setSaved(body.state)
              setDraft(body.state)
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
              if (!String(draft.nickname ?? '').trim()) throw new Error(t('needNickname'))
              await persist()
              const body = await apiRequest('test', { method: 'POST' })
              const detail = body?.detail && body.detail !== '发送成功' ? `（${body.detail}）` : ''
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
                ? t('lastOk')
                : t('lastFail', { error: String(last.detail || '').slice(0, 80) }))
            : ''

          return h('div', { className: 'meow-page' },
            h('p', { className: 'meow-lead' }, t('lead')),

            h('label', { className: 'meow-field' },
              h('span', { className: 'meow-label' }, t('nickname')),
              h('input', {
                className: 'meow-input',
                type: 'text',
                value: draft.nickname ?? '',
                autoComplete: 'off',
                spellCheck: false,
                placeholder: 'your-meow-nickname',
                disabled,
                onChange: (event) => setField('nickname', event.currentTarget.value),
              }),
              h('span', { className: 'meow-hint' }, t('nicknameHint')),
            ),

            h('label', { className: 'meow-field' },
              h('span', { className: 'meow-label' }, t('category')),
              h('input', {
                className: 'meow-input',
                type: 'text',
                value: draft.category ?? '',
                maxLength: 10,
                autoComplete: 'off',
                spellCheck: false,
                placeholder: 'DSH',
                disabled,
                onChange: (event) => setField('category', event.currentTarget.value),
              }),
              h('span', { className: 'meow-hint' }, t('categoryHint')),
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
                disabled: disabled || !String(draft.nickname ?? '').trim(),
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
