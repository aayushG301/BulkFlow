import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, Search } from 'lucide-react'
import { api } from '../lib/api'
import { onJobEvent, useConnection } from '../lib/realtime'
import { cx } from '../lib/format'
import { Button, Empty, ErrorBox, Heading, Page, Pager, Panel, Spinner, useAsync, useDebounced } from '../components/ui'
import JobTable from '../components/JobTable'

const FILTERS = [['', 'All'], ['processing', 'Processing'], ['queued', 'Queued'], ['completed', 'Completed'], ['completed_with_errors', 'With errors'], ['failed', 'Failed'], ['cancelled', 'Cancelled']]

export default function Jobs() {
  const { epoch } = useConnection()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useAsync(() => api.jobs({ status: status || undefined, q: q || undefined, page, pageSize: 10 }), [status, q, page, epoch])
  const refresh = useDebounced(reload, 400)
  // Rows update themselves from the live stream; only membership changes need a refetch
  useEffect(() => onJobEvent((u, prev) => (u.deleted || !prev || u.status !== prev.status) && refresh()), [refresh])

  return (
    <Page>
      <Heading title="Jobs" sub="Every upload becomes a job. Progress, speed and errors update live.">
        <Link to="/upload"><Button variant="primary" icon={FileUp}>New upload</Button></Link>
      </Heading>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(([v, l]) => (
            <button key={v} onClick={() => (setStatus(v), setPage(1))} className={cx('rounded-full border px-3 py-1.5 text-sm transition', status === v ? 'border-flow bg-flow-soft font-medium text-flow' : 'border-line bg-surface text-muted hover:text-ink')}>{l}</button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-60">
          <Search className="absolute top-2.5 left-3 size-4 text-faint" />
          <input value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} placeholder="Search by name" className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm" />
        </label>
      </div>
      {error && !data ? <ErrorBox error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : (
        <Panel>
          {data.jobs.length ? <JobTable jobs={data.jobs} /> : <Empty icon={FileUp} title={status || q ? 'No jobs match' : 'No jobs yet'} hint={status || q ? 'Try a different filter.' : 'Upload a file to create your first job.'} />}
          <Pager pagination={data.pagination} onPage={setPage} />
        </Panel>
      )}
    </Page>
  )
}
