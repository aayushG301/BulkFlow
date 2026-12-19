import { Check, Cpu, Sparkles, XCircle } from 'lucide-react'
import { useLiveFeed, useLiveRates } from '../lib/realtime'
import { cx, duration, isActive, n } from '../lib/format'
import { Progress, Sparkline, StatusBadge } from './ui'

const stepsFor = (job) => [
  ['parsing', 'Read file'],
  ['cleaning', 'Clean rows'],
  ...(job.enrichment?.provider === 'gemini' ? [['enriching', 'AI enrich']] : []),
  ['saving', job.enrichment?.enabled && job.enrichment.provider !== 'gemini' ? 'Enrich & save' : 'Save'],
]

// The live heart of the app: stage tracker, counters, throughput and the row feed
export default function Pipeline({ job }) {
  const rates = useLiveRates(job._id)
  const feed = useLiveFeed(job._id)
  const { totalRows = 0, processedRows = 0, failedRows = 0, successfulRows = 0 } = job.stats || {}
  const active = isActive(job.status)
  const running = job.status === 'processing'
  const steps = stepsFor(job)
  const at = job.status === 'completed' || job.status === 'completed_with_errors' ? steps.length : Math.max(0, steps.findIndex(([id]) => id === job.stage))
  const rate = rates.at(-1) || 0
  const elapsed = job.startedAt && (job.completedAt ? new Date(job.completedAt) : Date.now()) - new Date(job.startedAt)

  return (
    <section className="overflow-hidden rounded-2xl bg-deck text-white shadow-lg ring-1 ring-white/10">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm">
          {steps.map(([id, label], i) => {
            const done = i < at
            const current = i === at && active
            return (
              <li key={id} className="flex items-center gap-1">
                <span className={cx('flex items-center gap-2 rounded-full px-3 py-1', current ? 'bg-white/12 text-white' : done ? 'text-white/70' : 'text-white/35')}>
                  {done ? <Check className="size-3.5 text-[#5eead4]" /> : current ? <span className="live-dot" /> : <span className="size-1.5 rounded-full bg-white/30" />}
                  {label}
                </span>
                {i < steps.length - 1 && <span className="h-px w-4 bg-white/15" />}
              </li>
            )
          })}
        </ol>
        <div className="[&_span]:!bg-white/10 [&_span]:!text-white"><StatusBadge status={job.status} /></div>
      </div>

      <div className="grid gap-8 px-6 pt-7 pb-6 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <div className="flex items-baseline gap-3">
            <span className="display num text-6xl leading-none font-semibold sm:text-7xl">{n(processedRows)}</span>
            <span className="num text-xl text-white/50">/ {n(totalRows)} rows</span>
          </div>
          <Progress value={job.progress || 0} running={running} tone={job.status === 'completed' ? 'good' : job.status === 'completed_with_errors' ? 'warn' : job.status === 'failed' ? 'bad' : 'flow'} className="mt-6 !h-3 !bg-white/10" />
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
            {[
              ['Progress', `${job.progress || 0}%`],
              ['Speed', running ? `${n(rate)} rows/s` : '-'],
              [job.completedAt ? 'Took' : 'Time left', job.completedAt ? duration(elapsed) : running && job.etaMs != null ? duration(job.etaMs) : '-'],
              ['Needs review', n(failedRows)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-white/50">{k}</dt>
                <dd className={cx('num mt-0.5 text-lg font-semibold', k === 'Needs review' && failedRows > 0 && 'text-[#fda4af]')}>{v}</dd>
              </div>
            ))}
          </dl>
          {job.status === 'failed' && (
            <p className="mt-5 flex items-start gap-2 rounded-lg bg-white/8 p-3 text-sm text-[#fda4af]"><XCircle className="mt-0.5 size-4 shrink-0" />{job.error?.message || 'Processing failed'}</p>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between text-xs text-white/50">
            <span>Throughput</span>
            <span className="num">{successfulRows ? `${n(successfulRows)} clean` : ''}</span>
          </div>
          <Sparkline values={rates} className="mt-2 w-full text-[#8fa0ff]" height={64} />
          <div className="mt-4 mb-1.5 text-xs text-white/50">Latest rows</div>
          <ul className="max-h-44 space-y-1 overflow-hidden text-sm">
            {feed.length === 0 && <li className="text-white/35">{active ? 'Waiting for the first rows…' : 'Row activity shows here while a job runs.'}</li>}
            {feed.slice(0, 6).map((r) => (
              <li key={r.n} className="feed-row flex items-center gap-2">
                <span className="num w-10 shrink-0 text-right text-white/40">{r.n}</span>
                {r.ok ? r.ai ? <Sparkles className="size-3.5 shrink-0 text-[#c4b5fd]" /> : <Cpu className="size-3.5 shrink-0 text-[#5eead4]" /> : <XCircle className="size-3.5 shrink-0 text-[#fda4af]" />}
                <span className={cx('truncate', r.ok ? 'text-white/80' : 'text-[#fda4af]')}>{r.e || r.p || 'Row'}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
