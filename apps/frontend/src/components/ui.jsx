import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X } from 'lucide-react'
import { STATUS, cx } from '../lib/format'

// ---- data loading ---------------------------------------------------------
export function useAsync(fn, deps, { keepPrevious = true } = {}) {
  const [state, set] = useState({ data: null, error: null, loading: true })
  const run = useCallback(
    async (silent = false) => {
      if (!silent) set((s) => ({ ...s, loading: true, error: null, data: keepPrevious ? s.data : null }))
      try {
        set({ data: await fn(), error: null, loading: false })
      } catch (error) {
        set((s) => ({ ...s, error, loading: false }))
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps,
  )
  useEffect(() => {
    run()
  }, [run])
  return { ...state, reload: () => run(true), reloadLoud: () => run(false) }
}

export const useDebounced = (fn, ms) => {
  const t = useRef()
  const f = useRef(fn)
  f.current = fn
  return useCallback((...a) => (clearTimeout(t.current), (t.current = setTimeout(() => f.current(...a), ms))), [ms])
}

// ---- toasts ----------------------------------------------------------------
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, tone = 'info') => {
    const id = Math.random()
    setItems((i) => [...i.slice(-3), { id, message, tone }])
    setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), 4500)
  }, [])
  const icon = { good: CheckCircle2, bad: AlertTriangle, info: Info }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {items.map((t) => {
          const Icon = icon[t.tone]
          return (
            <div key={t.id} className="feed-row pointer-events-auto flex items-start gap-3 rounded-lg border border-line bg-surface p-3 text-sm shadow-lg">
              <Icon className={cx('mt-0.5 size-4 shrink-0', t.tone === 'good' && 'text-good', t.tone === 'bad' && 'text-bad', t.tone === 'info' && 'text-flow')} />
              <span>{t.message}</span>
            </div>
          )
        })}
      </div>
    </ToastCtx.Provider>
  )
}

// ---- primitives --------------------------------------------------------------
const BTN = {
  primary: 'bg-flow text-white hover:brightness-110 shadow-sm',
  secondary: 'border border-line bg-surface hover:bg-sunken',
  ghost: 'hover:bg-sunken text-muted hover:text-ink',
  danger: 'border border-bad/40 text-bad hover:bg-bad-soft',
}
export function Button({ variant = 'secondary', size = 'md', icon: Icon, loading, className, children, ...p }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        BTN[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon && <Icon className="size-4" />}
      {children}
    </button>
  )
}

const TONES = {
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  flow: 'bg-flow-soft text-flow',
  idle: 'bg-idle-soft text-muted',
}
export const Badge = ({ tone = 'idle', live, children }) => (
  <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', TONES[tone])}>
    {live && <span className="live-dot" />}
    {children}
  </span>
)
export const StatusBadge = ({ status }) => {
  const s = STATUS[status] || STATUS.queued
  return <Badge tone={s.tone} live={s.live}>{s.label}</Badge>
}

export function Progress({ value = 0, running, tone = 'flow', className }) {
  return (
    <div className={cx('h-2 overflow-hidden rounded-full bg-idle-soft', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cx('h-full rounded-full transition-[width] duration-300 ease-out', tone === 'flow' ? cx('belt', running && 'running') : tone === 'good' ? 'bg-good' : tone === 'warn' ? 'bg-warn' : 'bg-bad')}
        style={{ width: `${Math.max(value > 0 ? 2 : 0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

export const Spinner = ({ className }) => <Loader2 className={cx('size-5 animate-spin text-muted', className)} />
export const Page = ({ children, className }) => <div className={cx('mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-9', className)}>{children}</div>
export const Heading = ({ title, sub, children }) => (
  <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 className="text-3xl font-semibold">{title}</h1>
      {sub && <p className="mt-1.5 max-w-xl text-[15px] text-muted">{sub}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
)
export const Panel = ({ title, action, className, children }) => (
  <section className={cx('rounded-xl border border-line bg-surface', className)}>
    {(title || action) && (
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </header>
    )}
    {children}
  </section>
)

export const Empty = ({ icon: Icon, title, hint, children }) => (
  <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
    {Icon && <Icon className="mb-1 size-8 text-faint" strokeWidth={1.5} />}
    <p className="font-medium">{title}</p>
    {hint && <p className="max-w-sm text-sm text-muted">{hint}</p>}
    {children}
  </div>
)

export const ErrorBox = ({ error, onRetry }) => (
  <div className="flex items-center gap-3 rounded-xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">
    <AlertTriangle className="size-4 shrink-0" />
    <span className="flex-1">{error?.response?.data?.message || error?.message || String(error)}</span>
    {onRetry && <Button size="sm" onClick={onRetry}>Try again</Button>}
  </div>
)

export const Field = ({ label, hint, error, children }) => (
  <label className="block">
    <span className="mb-1.5 block text-sm font-medium">{label}</span>
    {children}
    {error ? <span className="mt-1 block text-xs text-bad">{error}</span> : hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
  </label>
)
export const Input = (p) => (
  <input {...p} className={cx('h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm placeholder:text-faint focus:border-flow', p.className)} />
)

export function Modal({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return
    const h = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', h)
    return () => removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-deck/60 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-sunken" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="text-sm text-muted">{children}</div>
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

export function Confirm({ open, onClose, onConfirm, title, text, action = 'Confirm', danger }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Keep it</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false); onClose() } }}>{action}</Button>
        </>
      }
    >
      {text}
    </Modal>
  )
}

export const Pager = ({ pagination: p, onPage }) =>
  p && p.totalPages > 1 ? (
    <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
      <span className="num">Page {p.page} of {p.totalPages}</span>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" disabled={!p.hasPreviousPage} onClick={() => onPage(p.page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
        <Button size="sm" variant="ghost" disabled={!p.hasNextPage} onClick={() => onPage(p.page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
      </div>
    </div>
  ) : null

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="mb-6 flex gap-1 border-b border-line" role="tablist">
    {tabs.map(([id, label]) => (
      <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)}
        className={cx('-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition', value === id ? 'border-flow text-ink' : 'border-transparent text-muted hover:text-ink')}>
        {label}
      </button>
    ))}
  </div>
)

export function Sparkline({ values, height = 56, className }) {
  const w = 240
  const max = Math.max(...values, 1)
  const pts = values.map((v, i) => [(i / Math.max(values.length - 1, 1)) * w, height - 4 - (v / max) * (height - 10)])
  if (pts.length < 2) return <div className={cx('rounded bg-white/5', className)} style={{ height }} />
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className={className} style={{ height }} aria-hidden>
      <path d={`${line} L${w} ${height} L0 ${height} Z`} fill="currentColor" opacity="0.14" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
