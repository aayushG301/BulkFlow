import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, FileUp, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { onJobEvent, useConnection, useLiveJob } from '../lib/realtime'
import { isActive, n } from '../lib/format'
import { Button, Empty, ErrorBox, Heading, Page, Panel, Spinner, useAsync, useDebounced } from '../components/ui'
import JobTable from '../components/JobTable'
import Pipeline from '../components/Pipeline'

function Running({ base }) {
  const job = useLiveJob(base)
  return (
    <div className="space-y-2">
      <Link to={`/jobs/${job._id}`} className="flex items-center justify-between px-1 text-sm font-medium hover:text-flow">{job.name}<ArrowUpRight className="size-4" /></Link>
      <Pipeline job={job} />
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const { epoch } = useConnection()
  const { data, error, loading, reload } = useAsync(api.dashboard, [epoch])
  const refresh = useDebounced(reload, 400)
  // Counts only change when a job starts, finishes or is removed - refetch then, never on a timer
  useEffect(() => onJobEvent((u) => (u.deleted || u.status !== 'processing' || u.stage === 'parsing') && refresh()), [refresh])

  if (loading && !data) return <Page><Spinner /></Page>
  if (error && !data) return <Page><ErrorBox error={error} onRetry={reload} /></Page>

  const { summary: s, processing: p, ai, recentJobs } = data
  const running = recentJobs.filter((j) => isActive(j.status))
  const rate = p.processedRows ? Math.round((p.successfulRows / p.processedRows) * 100) : 100
  const stats = [
    ['Jobs', n(s.totalJobs), `${n(s.activeJobs)} running now`],
    ['Rows processed', n(p.processedRows), `${n(p.remainingRows)} still in the queue`],
    ['Clean rate', `${rate}%`, `${n(p.failedRows)} rows need review`],
    ['AI-enriched rows', n(ai.rows), ai.fallbackRows ? `${n(ai.fallbackRows)} used rules instead` : ai.status.ok ? `via ${ai.status.model}` : 'rule-based only'],
  ]

  return (
    <Page>
      <Heading title={`Hello, ${user.name.split(' ')[0]}`} sub="Every upload is cleaned and enriched in the background. Progress appears here the moment it happens.">
        <Link to="/upload"><Button variant="primary" icon={FileUp}>New upload</Button></Link>
      </Heading>

      <dl className="mb-8 grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-surface lg:grid-cols-4">
        {stats.map(([k, v, sub], i) => (
          <div key={k} className={`p-5 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''} ${i > 0 ? 'lg:border-l' : ''} border-line`}>
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="display num mt-1 text-4xl font-semibold">{v}</dd>
            <p className="mt-1 text-xs text-muted">{sub}</p>
          </div>
        ))}
      </dl>

      {running.length > 0 && <div className="mb-8 space-y-5">{running.slice(0, 2).map((j) => <Running key={j._id} base={j} />)}</div>}

      <Panel title="Recent jobs" action={<Link to="/jobs" className="text-sm font-medium text-flow hover:underline">View all</Link>}>
        {recentJobs.length ? <JobTable jobs={recentJobs} /> : (
          <Empty icon={FileUp} title="No jobs yet" hint="Upload a CSV or Excel file and BulkFlow will clean every row and flag the ones that need attention.">
            <Link to="/upload"><Button variant="primary" className="mt-2">Upload your first file</Button></Link>
          </Empty>
        )}
      </Panel>

      {!ai.status.configured && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted"><Sparkles className="size-4 text-flow" />AI enrichment is off. <Link to="/ai" className="font-medium text-flow hover:underline">See how to turn it on</Link></p>
      )}
    </Page>
  )
}
