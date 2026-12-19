import { Link } from 'react-router-dom'
import { FileSpreadsheet, Sparkles } from 'lucide-react'
import { useLiveJob } from '../lib/realtime'
import { ago, isActive, n } from '../lib/format'
import { Progress, StatusBadge } from './ui'

function Row({ base }) {
  const job = useLiveJob(base)
  const { totalRows = 0, processedRows = 0, failedRows = 0 } = job.stats || {}
  return (
    <Link to={`/jobs/${job._id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-5 py-4 transition hover:bg-sunken sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_9rem_6rem]">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-flow-soft text-flow"><FileSpreadsheet className="size-[18px]" /></span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate font-medium">{job.name}{job.enrichment?.enabled && <Sparkles className="size-3.5 shrink-0 text-flow" aria-label="AI enrichment" />}</p>
          <p className="truncate text-xs text-muted">{job.file?.name} · {ago(job.createdAt)}</p>
        </div>
      </div>
      <StatusBadge status={job.status} />
      <div className="col-span-2 sm:col-span-1">
        <Progress value={job.progress} running={job.status === 'processing'} tone={job.status === 'failed' ? 'bad' : job.status === 'completed' ? 'good' : job.status === 'completed_with_errors' ? 'warn' : 'flow'} />
        <p className="num mt-1 text-xs text-muted">{n(processedRows)} / {n(totalRows)} rows</p>
      </div>
      <p className="num hidden text-right text-sm sm:block">{failedRows > 0 ? <span className="text-bad">{n(failedRows)} failed</span> : isActive(job.status) ? <span className="text-muted">{job.progress}%</span> : <span className="text-good">Clean</span>}</p>
    </Link>
  )
}

export default function JobTable({ jobs }) {
  return <div className="divide-y divide-line">{jobs.map((j) => <Row key={j._id} base={j} />)}</div>
}
