export const cx = (...a) => a.filter(Boolean).join(' ')
export const n = (v) => new Intl.NumberFormat().format(v ?? 0)
export const bytes = (b = 0) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`)
export const dateTime = (d) => (d ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d)) : '-')

export const ago = (d) => {
  if (!d) return '-'
  const s = Math.round((Date.now() - new Date(d)) / 1000)
  if (s < 10) return 'just now'
  const units = [[60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600], [2592000, 'day', 86400]]
  for (const [limit, name, div] of units) if (s < limit) return `${Math.floor(s / div)} ${name}${Math.floor(s / div) === 1 ? '' : 's'} ago`
  return dateTime(d)
}

export const duration = (ms) => {
  if (ms == null || !isFinite(ms)) return '-'
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export const STATUS = {
  queued: { label: 'Queued', tone: 'idle' },
  processing: { label: 'Processing', tone: 'flow', live: true },
  completed: { label: 'Completed', tone: 'good' },
  completed_with_errors: { label: 'Completed with errors', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'idle' },
}
export const isActive = (s) => s === 'queued' || s === 'processing'
export const isDone = (s) => s === 'completed' || s === 'completed_with_errors'
