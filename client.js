window.__ModuleLoader__.load({
  id: 'dsh-codex-quota',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'dsh-codex-quota'
    const API = 'api/dsh-codex-quota'
    const POLL_MS = 60000
    const FRESH_MS = 30000
    const STALE_FORCE_MS = 120000
    const TRANSIENT_ERRORS = new Set(['network', 'timeout', 'unreachable', 'rate-limited', 'upstream', 'unknown', 'method-not-allowed'])

    const zh = {
      'pill.label': 'Codex 剩余额度',
      'pill.remaining': '剩余',
      'pill.hour': '5h',
      'pill.week': '每周',
      'pill.signin': '需登录',
      'pill.unavailable': '额度不可用',
      'pill.loading': '读取中',
      'pill.stale': '数据可能已过期',
      'time.today': '今天',
      'panel.title': 'Codex 剩余额度',
      'panel.subtitle': '来自本机 Codex CLI 登录的 ChatGPT 订阅额度',
      'panel.close': '关闭',
      'panel.refresh': '刷新',
      'panel.refreshing': '刷新中…',
      'panel.loading': '正在读取 Codex 额度…',
      'panel.remaining': '剩余',
      'panel.used': '已用 {percent}%',
      'panel.resets': '重置 {time}',
      'panel.updated': '更新于 {time}',
      'panel.source': '每 60 秒自动刷新 · 数据仅保存在本机',
      'panel.stale': '刷新失败，显示的是上次成功获取的数据。',
      'panel.window.5h': '5 小时窗口',
      'panel.window.week': '每周窗口',
      'panel.window.hours': '{hours} 小时窗口',
      'error.notSignedIn.title': '还没有找到 Codex 登录',
      'error.notSignedIn.body': '请先在终端运行 codex login，完成后点“刷新”。',
      'error.authExpired.title': 'Codex 登录已失效',
      'error.authExpired.body': '请在终端运行 codex login（或先运行一次 codex 让它自动刷新令牌），然后点“刷新”。',
      'error.rateLimited.title': '查询有点频繁',
      'error.rateLimited.body': 'ChatGPT 暂时限制了用量查询，请稍等一会儿再刷新。',
      'error.network.title': '暂时读不到额度',
      'error.network.body': '无法连接 ChatGPT 用量接口，请检查网络后重试。',
      'error.parse.title': '额度数据无法识别',
      'error.parse.body': '本机登录文件或接口返回格式和预期不一致，请更新 Codex CLI 后重试。',
      'error.forbidden.title': '仅本机可查看',
      'error.forbidden.body': '请在本机打开 DSH 查看 Codex 额度。',
      'error.generic.title': '读取额度失败',
      'error.generic.body': '请稍后点“刷新”重试。',
    }

    const en = {
      'pill.label': 'Codex quota remaining',
      'pill.remaining': 'remaining',
      'pill.hour': '5h',
      'pill.week': 'Weekly',
      'pill.signin': 'Sign in',
      'pill.unavailable': 'Unavailable',
      'pill.loading': 'Loading',
      'pill.stale': 'may be out of date',
      'time.today': 'Today',
      'panel.title': 'Codex quota remaining',
      'panel.subtitle': 'ChatGPT subscription quota from the local Codex CLI login',
      'panel.close': 'Close',
      'panel.refresh': 'Refresh',
      'panel.refreshing': 'Refreshing…',
      'panel.loading': 'Reading Codex quota…',
      'panel.remaining': 'left',
      'panel.used': '{percent}% used',
      'panel.resets': 'Resets {time}',
      'panel.updated': 'Updated {time}',
      'panel.source': 'Refreshes every 60 s · data stays on this machine',
      'panel.stale': 'Refresh failed; showing the last successful reading.',
      'panel.window.5h': '5-hour window',
      'panel.window.week': 'Weekly window',
      'panel.window.hours': '{hours}-hour window',
      'error.notSignedIn.title': 'Codex login not found',
      'error.notSignedIn.body': 'Run codex login in a terminal, then press Refresh.',
      'error.authExpired.title': 'Codex login has expired',
      'error.authExpired.body': 'Run codex login again (or run codex once so it refreshes its token), then press Refresh.',
      'error.rateLimited.title': 'Too many queries',
      'error.rateLimited.body': 'ChatGPT is limiting usage queries right now. Wait a moment and refresh.',
      'error.network.title': 'Quota is unavailable right now',
      'error.network.body': 'Could not reach the ChatGPT usage endpoint. Check your network and retry.',
      'error.parse.title': 'Quota data was not recognized',
      'error.parse.body': 'The local login file or the endpoint response has an unexpected shape. Update the Codex CLI and retry.',
      'error.forbidden.title': 'Local access only',
      'error.forbidden.body': 'Open DSH on this machine to view Codex quota.',
      'error.generic.title': 'Could not read quota',
      'error.generic.body': 'Press Refresh to try again.',
    }

    const CSS = `
.dcq-root { display: inline-flex; align-items: center; min-width: 0; }
.dcq-pill {
  appearance: none; -webkit-appearance: none; box-sizing: border-box;
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
  font-variant-numeric: tabular-nums;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}
.dcq-pill:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dcq-pill:active { background: var(--dsw-alias-interactive-bg-active); }
.dcq-pill:focus-visible, .dcq-close:focus-visible, .dcq-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px;
}
.dcq-dot {
  width: 7px; height: 7px; flex: none; border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary);
}
.dcq-pill[data-tone='ok'] .dcq-dot { background: var(--dsw-alias-state-success-primary); }
.dcq-pill[data-tone='warn'] .dcq-dot { background: var(--dsw-alias-state-warn-primary); }
.dcq-pill[data-tone='danger'] .dcq-dot { background: var(--dsw-alias-state-error-primary); }
.dcq-brand { font-weight: 600; letter-spacing: 0.01em; }
.dcq-pill-caption { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.dcq-stat { display: inline-flex; align-items: center; gap: 3px; color: var(--dsw-alias-label-secondary); }
.dcq-stat-label { color: var(--dsw-alias-label-tertiary); }
.dcq-stat-value { color: var(--dsw-alias-label-primary); font-weight: 600; }

.dcq-dialog {
  padding: 0; border: none; background: transparent; color: inherit;
  max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); overflow: visible;
}
.dcq-dialog::backdrop {
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent);
  backdrop-filter: blur(2px);
}
.dcq-panel {
  box-sizing: border-box; width: min(390px, calc(100vw - 24px));
  max-height: calc(100vh - 48px); overflow: auto; padding: 18px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px;
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; line-height: 1.5; text-align: left;
  box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-bg-base) 35%, transparent);
}
.dcq-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.dcq-heading { min-width: 0; }
.dcq-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dcq-title { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.dcq-plan {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px;
  border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  font-size: 11px; font-weight: 600; letter-spacing: 0.02em;
}
.dcq-subtitle { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dcq-close {
  appearance: none; -webkit-appearance: none; flex: none; display: inline-flex;
  align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0;
  border: none; border-radius: 50%; background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 20px; line-height: 1;
  cursor: pointer;
}
.dcq-close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dcq-body { margin-top: 14px; display: flex; flex-direction: column; gap: 12px; }
.dcq-window {
  padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
}
.dcq-window-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.dcq-window-label { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dcq-window-remaining { display: inline-flex; align-items: baseline; gap: 5px; white-space: nowrap; }
.dcq-window-number { font-size: 22px; line-height: 26px; font-weight: 650; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
.dcq-window-caption { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dcq-bar {
  height: 6px; margin-top: 10px; border-radius: 999px; overflow: hidden;
  background: var(--dsw-alias-bg-layer-1);
}
.dcq-bar-fill {
  display: block; height: 100%; border-radius: inherit;
  background: var(--dsw-alias-state-business-primary);
  transition: width 0.2s ease;
}
.dcq-bar-fill[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary); }
.dcq-bar-fill[data-tone='danger'] { background: var(--dsw-alias-state-error-primary); }
.dcq-window-meta {
  display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  margin-top: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.dcq-state {
  display: flex; align-items: center; gap: 10px; padding: 16px 4px;
  color: var(--dsw-alias-label-secondary); font-size: 13px;
}
.dcq-spinner {
  width: 14px; height: 14px; flex: none; border-radius: 50%;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-state-business-primary);
  animation: dcq-spin 0.9s linear infinite;
}
@keyframes dcq-spin { to { transform: rotate(360deg); } }
.dcq-error {
  padding: 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dcq-error-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dcq-error-body { margin: 4px 0 0; font-size: 12px; line-height: 19px; color: var(--dsw-alias-label-secondary); }
.dcq-stale {
  padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 18px;
}
.dcq-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1);
}
.dcq-footer-meta {
  display: flex; flex-direction: column; gap: 2px; min-width: 0;
  font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.dcq-btn {
  appearance: none; -webkit-appearance: none; flex: none; height: 30px; padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
}
.dcq-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dcq-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.dcq-btn:disabled { cursor: default; opacity: 0.6; }
@media (prefers-reduced-motion: reduce) {
  .dcq-spinner { animation: none; }
  .dcq-bar-fill, .dcq-pill { transition: none; }
}
`

    function pad(value) {
      return String(value).padStart(2, '0')
    }

    function windowHours(w) {
      return typeof w.windowSeconds === 'number' && w.windowSeconds > 0
        ? Math.max(1, Math.round(w.windowSeconds / 3600))
        : undefined
    }

    function shortWindowLabel(w, t) {
      if (w.key === '5h') return t('pill.hour')
      if (w.key === 'week') return t('pill.week')
      const hours = windowHours(w)
      return hours === undefined ? String(w.key) : hours + 'h'
    }

    function longWindowLabel(w, t) {
      if (w.key === '5h') return t('panel.window.5h')
      if (w.key === 'week') return t('panel.window.week')
      const hours = windowHours(w)
      return hours === undefined ? t('panel.window.week') : t('panel.window.hours').replace('{hours}', String(hours))
    }

    function percent(value) {
      const number = Number(value)
      return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : 0
    }

    function toneOf(remaining) {
      if (remaining >= 30) return 'ok'
      if (remaining >= 10) return 'warn'
      return 'danger'
    }

    function lowestRemaining(windows) {
      if (!Array.isArray(windows) || windows.length === 0) return 100
      return Math.min.apply(null, windows.map(w => percent(w.remainingPercent)))
    }

    function resetLabel(iso, t) {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return '—'
      const now = new Date()
      const clock = pad(date.getHours()) + ':' + pad(date.getMinutes())
      if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
        return t('time.today') + ' ' + clock
      }
      const day = date.getFullYear() === now.getFullYear()
        ? pad(date.getMonth() + 1) + '-' + pad(date.getDate())
        : date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
      return day + ' ' + clock
    }

    function clockLabel(ms) {
      const date = new Date(ms)
      if (Number.isNaN(date.getTime())) return '—'
      return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
    }

    function errorCopy(code, t) {
      switch (code) {
        case 'not-signed-in':
          return { title: t('error.notSignedIn.title'), body: t('error.notSignedIn.body') }
        case 'auth-expired':
        case 'unauthorized':
          return { title: t('error.authExpired.title'), body: t('error.authExpired.body') }
        case 'rate-limited':
          return { title: t('error.rateLimited.title'), body: t('error.rateLimited.body') }
        case 'timeout':
        case 'network':
        case 'unreachable':
          return { title: t('error.network.title'), body: t('error.network.body') }
        case 'unexpected-response':
        case 'auth-file-invalid':
          return { title: t('error.parse.title'), body: t('error.parse.body') }
        case 'forbidden':
          return { title: t('error.forbidden.title'), body: t('error.forbidden.body') }
        default:
          return { title: t('error.generic.title'), body: t('error.generic.body') }
      }
    }

    async function requestQuota(force) {
      const response = await fetch(API + (force ? '/refresh' : '/overview'), {
        method: force ? 'POST' : 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
      let body
      try {
        body = await response.json()
      } catch {
        body = null
      }
      if (body && typeof body === 'object' && typeof body.ok === 'boolean') return body
      return { ok: false, provider: 'codex', planType: null, windows: [], credits: null, fetchedAt: Date.now(), error: { code: 'upstream' } }
    }

    function CodexQuotaBadge(props) {
      const t = props.t
      const [snapshot, setSnapshot] = useState(null)
      const [staleError, setStaleError] = useState(null)
      const [refreshing, setRefreshing] = useState(false)
      const [open, setOpen] = useState(false)
      const dialogRef = useRef(null)
      const seqRef = useRef(0)
      const lastLoadRef = useRef(0)
      const lastOkRef = useRef(null)

      const load = useCallback(async (force) => {
        const seq = ++seqRef.current
        if (force) setRefreshing(true)
        try {
          const body = await requestQuota(force)
          if (seq !== seqRef.current) return
          if (body.ok === true) {
            lastOkRef.current = body
            setSnapshot(body)
            setStaleError(null)
          } else {
            const code = body.error && typeof body.error.code === 'string' ? body.error.code : 'unknown'
            if (lastOkRef.current !== null && TRANSIENT_ERRORS.has(code)) {
              setSnapshot(lastOkRef.current)
              setStaleError(code)
            } else {
              setSnapshot(body)
              setStaleError(null)
            }
          }
          lastLoadRef.current = Date.now()
        } catch {
          if (seq !== seqRef.current) return
          if (lastOkRef.current !== null) {
            setSnapshot(lastOkRef.current)
            setStaleError('unreachable')
          } else {
            setSnapshot({ ok: false, provider: 'codex', planType: null, windows: [], credits: null, fetchedAt: Date.now(), error: { code: 'unreachable' } })
            setStaleError(null)
          }
          lastLoadRef.current = Date.now()
        } finally {
          if (seq === seqRef.current) setRefreshing(false)
        }
      }, [])

      useEffect(() => {
        void load(false)
        const timer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') void load(false)
        }, POLL_MS)
        const onVisibility = () => {
          if (document.visibilityState === 'visible' && Date.now() - lastLoadRef.current > FRESH_MS) void load(false)
        }
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          seqRef.current += 1
          window.clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [load])

      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return
        if (open) {
          if (!dialog.open) {
            try {
              if (typeof dialog.showModal === 'function') dialog.showModal()
              else dialog.setAttribute('open', '')
            } catch {
              dialog.setAttribute('open', '')
            }
          }
          if (Date.now() - lastLoadRef.current > STALE_FORCE_MS) void load(false)
        } else if (dialog.open) {
          try {
            if (typeof dialog.close === 'function') dialog.close()
            else dialog.removeAttribute('open')
          } catch {
            dialog.removeAttribute('open')
          }
        }
      }, [open, load])

      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return
        const onCancel = (event) => {
          event.preventDefault()
          setOpen(false)
        }
        const onClose = () => setOpen(false)
        dialog.addEventListener('cancel', onCancel)
        dialog.addEventListener('close', onClose)
        return () => {
          dialog.removeEventListener('cancel', onCancel)
          dialog.removeEventListener('close', onClose)
        }
      }, [])

      const ok = snapshot !== null && snapshot.ok === true
      const failed = snapshot !== null && snapshot.ok === false
      const windows = ok && Array.isArray(snapshot.windows) ? snapshot.windows : []
      const stale = ok && staleError !== null
      const errorCode = failed && snapshot.error ? snapshot.error.code : undefined
      const loading = snapshot === null
      const baseTone = loading ? 'idle' : ok ? toneOf(lowestRemaining(windows)) : (errorCode === 'not-signed-in' ? 'idle' : 'danger')
      const tone = stale && baseTone === 'ok' ? 'warn' : baseTone
      const summary = windows.slice(0, 2).map(w => shortWindowLabel(w, t) + ' ' + percent(w.remainingPercent) + '%').join(' · ')
      const pillLabel = (loading || failed
        ? t('pill.label') + ' · ' + (loading ? t('pill.loading') : t(errorCode === 'not-signed-in' || errorCode === 'auth-expired' ? 'pill.signin' : 'pill.unavailable'))
        : t('pill.label') + ' · ' + summary) + (stale ? ' · ' + t('pill.stale') : '')

      const renderWindow = (w) => {
        const remaining = percent(w.remainingPercent)
        const used = percent(w.usedPercent)
        const windowTone = toneOf(remaining)
        const label = longWindowLabel(w, t)
        const meta = []
        meta.push(h('span', { key: 'used' }, t('panel.used').replace('{percent}', String(used))))
        if (w.resetAt) meta.push(h('span', { key: 'reset' }, t('panel.resets').replace('{time}', resetLabel(w.resetAt, t))))
        return h('div', { className: 'dcq-window', key: w.key + ':' + String(w.windowSeconds) },
          h('div', { className: 'dcq-window-head' },
            h('span', { className: 'dcq-window-label' }, label),
            h('span', { className: 'dcq-window-remaining' },
              h('span', { className: 'dcq-window-number' }, remaining + '%'),
              h('span', { className: 'dcq-window-caption' }, t('panel.remaining'))
            )
          ),
          h('div', {
            className: 'dcq-bar', role: 'progressbar', 'aria-label': label,
            'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': remaining,
          }, h('span', { className: 'dcq-bar-fill', 'data-tone': windowTone, style: { width: remaining + '%' } })),
          h('div', { className: 'dcq-window-meta' }, meta)
        )
      }

      let bodyContent
      if (loading) {
        bodyContent = h('div', { className: 'dcq-state', role: 'status' },
          h('span', { className: 'dcq-spinner', 'aria-hidden': true }),
          h('span', null, t('panel.loading'))
        )
      } else if (failed) {
        const copy = errorCopy(errorCode, t)
        bodyContent = h('div', { className: 'dcq-error', role: 'alert' },
          h('div', { className: 'dcq-error-title' }, copy.title),
          h('p', { className: 'dcq-error-body' }, copy.body)
        )
      } else {
        const staleNotice = stale
          ? [h('div', { className: 'dcq-stale', role: 'status', key: 'stale' },
            t('panel.stale') + ' ' + errorCopy(staleError, t).body
          )]
          : []
        bodyContent = staleNotice.concat(windows.map(renderWindow))
      }

      const planLabel = ok && typeof snapshot.planType === 'string' && snapshot.planType !== ''
        ? snapshot.planType.charAt(0).toUpperCase() + snapshot.planType.slice(1)
        : ''
      const footerMeta = []
      if (snapshot !== null && typeof snapshot.fetchedAt === 'number') {
        footerMeta.push(h('span', { key: 'updated' }, t('panel.updated').replace('{time}', clockLabel(snapshot.fetchedAt))))
      }
      footerMeta.push(h('span', { key: 'source' }, t('panel.source')))

      const onBackdrop = (event) => {
        if (event.target === dialogRef.current) setOpen(false)
      }

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { className: 'dcq-root' },
          h('button', {
            type: 'button', className: 'dcq-pill', 'data-tone': tone,
            'data-stale': stale ? 'true' : undefined,
            'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-label': pillLabel, title: pillLabel,
            onClick: () => setOpen(value => !value),
          },
            h('span', { className: 'dcq-dot', 'aria-hidden': true }),
            h('span', { className: 'dcq-brand' }, 'Codex'),
            loading
              ? h('span', { className: 'dcq-stat' }, h('span', { className: 'dcq-stat-label' }, t('pill.loading')))
              : ok
                ? [
                  h('span', { className: 'dcq-pill-caption', key: 'caption' }, t('pill.remaining')),
                  windows.slice(0, 2).map(w => h('span', { className: 'dcq-stat', key: w.key },
                  h('span', { className: 'dcq-stat-label' }, shortWindowLabel(w, t)),
                  h('span', { className: 'dcq-stat-value' }, percent(w.remainingPercent) + '%')
                  )),
                ]
                : h('span', { className: 'dcq-stat-value' }, t(errorCode === 'not-signed-in' || errorCode === 'auth-expired' ? 'pill.signin' : 'pill.unavailable'))
          ),
          h('dialog', {
            ref: dialogRef, className: 'dcq-dialog', 'aria-labelledby': 'dcq-panel-title',
            'aria-busy': refreshing || loading ? 'true' : undefined, onClick: onBackdrop,
          },
            h('div', { className: 'dcq-panel' },
              h('div', { className: 'dcq-panel-head' },
                h('div', { className: 'dcq-heading' },
                  h('div', { className: 'dcq-title-row' },
                    h('h2', { id: 'dcq-panel-title', className: 'dcq-title' }, t('panel.title')),
                    planLabel ? h('span', { className: 'dcq-plan' }, planLabel) : null
                  ),
                  h('p', { className: 'dcq-subtitle' }, t('panel.subtitle'))
                ),
                h('button', {
                  type: 'button', className: 'dcq-close', 'aria-label': t('panel.close'), title: t('panel.close'),
                  onClick: () => setOpen(false),
                }, '×')
              ),
              h('div', { className: 'dcq-body', 'aria-live': 'polite' }, bodyContent),
              h('div', { className: 'dcq-footer' },
                h('div', { className: 'dcq-footer-meta' }, footerMeta),
                h('button', {
                  type: 'button', className: 'dcq-btn', disabled: refreshing,
                  onClick: () => { void load(true) },
                }, refreshing ? t('panel.refreshing') : t('panel.refresh'))
              )
            )
          )
        )
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          try {
            return ctx.locale.register(NS, { zh, en })
          } catch {
            return () => {}
          }
        }, 'dsh-codex-quota: dictionaries')

        ctx.slots.inject('conversation.session.header.utilities', () => {
          try {
            return ctx.slots.register({
              name: 'conversation.session.header.utilities',
              id: 'codex-quota',
              order: 30,
              locale: NS,
            }, CodexQuotaBadge)
          } catch {
            return () => {}
          }
        })
      },
    }
  },
})
