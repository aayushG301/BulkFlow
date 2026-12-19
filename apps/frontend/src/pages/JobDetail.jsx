import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Download, FileDown, RotateCcw, Sparkles, Trash2, TriangleAlert, XCircle } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { onJobEvent, useConnection, useLiveExport, useLiveJob } from '../lib/realtime'
import { bytes, dateTime, isActive, isDone, n } from '../lib/format'
import { Badge, Button, Confirm, ErrorBox, Page, Panel, Spinner, Tabs, useAsync, useToast } from '../components/ui'
import Pipeline from '../components/Pipeline'
import RowsTable from '../components/RowsTable'

function ExportItem({ base }) {
  const x = useLiveExport(base)
  const busy = x.status === 'queued' || x.status === 'processing'
  return (
    <li className="flex items-center gap-3 px-5 py-3 text-sm">
      <FileDown className="size-4 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{x.fileName || 'Preparing CSV…'}</p>
        <p className="text-xs text-muted">{dateTime(x.createdAt)}{x.rowCount != null && ` · ${n(x.rowCount)} rows · ${bytes(x.size)}`}</p>
      </div>
      {busy ? <Badge tone="flow" live>Preparing</Badge> : x.status === 'failed' ? <Badge tone="bad">Failed</Badge> : <Button size="sm" icon={Download} onClick={() => api.downloadExport(x)}>Download</Button>}
    </li>
  )
}

function AICard({ job }) {
  const e = job.enrichment
  if (!e?.enabled) return null
  const total = e.aiRows + e.fallbackRows
  return (
    <Panel title={e.provider === 'gemini' ? 'AI enrichment' : 'Smart fields'}>
      <div className="space-y-3 p-5 text-sm">
        {e.provider === 'gemini' ? (
          <>
            <div className="flex items-center gap-2"><Sparkles className="size-4 text-flow" /><span><span className="num font-semibold">{n(e.aiRows)}</span> rows enriched by {e.model || 'Gemini'}</span></div>
            {e.fallbackRows > 0 && (
              <div className="flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-warn"><TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span><span className="num font-semibold">{n(e.fallbackRows)}</span> of {n(total)} rows used rule-based fields because Gemini was unavailable{e.lastError ? `: ${e.lastError}` : '.'}</span></div>
            )}
          </>
        ) : <p className="text-muted">Industry, seniority, location and a data-quality score were derived from each row with rules. No AI was used.</p>}
        {job.enrichedColumns?.length > 0 && <p className="text-muted">Added columns: {job.enrichedColumns.join(', ')}</p>}
      </div>
    </Panel>
  )
}

export default function JobDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') === 'rows' ? 'rows' : 'overview'
  const { epoch } = useConnection()
  const { data: base, error, loading, reload } = useAsync(() => api.job(id), [id, epoch])
  const job = useLiveJob(base)
  const exp = useAsync(() => api.exports(id), [id, epoch])
  const [ask, setAsk] = useState(null) // 'cancel' | 'delete'
  const [busy, setBusy] = useState('')

  // A finished job may have new exports to show
  useEffect(() => onJobEvent((u) => u.jobId === id && isDone(u.status) && exp.reload()), [id, exp.reload]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !base) return <Page><Spinner /></Page>
  if (error && !base) return <Page><Link to="/jobs" className="mb-4 inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" />Jobs</Link><ErrorBox error={error} onRetry={reload} /></Page>

  const act = (key, fn, msg) => async () => {
    setBusy(key)
    try { await fn(); toast(msg, 'good') } catch (e) { toast(errorText(e), 'bad') } finally { setBusy('') }
  }
  const canRetry = ['failed', 'completed_with_errors', 'cancelled'].includes(job.status)
  const failed = job.stats?.failedRows || 0

  return (
    <Page>
      <Link to="/jobs" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Jobs</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-semibold">{job.name}</h1>
          <p className="mt-1 text-sm text-muted">{job.file?.name} · {bytes(job.file?.size)} · started {dateTime(job.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRetry && <Button icon={RotateCcw} loading={busy === 'retry'} onClick={act('retry', () => api.retryJob(id), failed ? 'Retrying the failed rows' : 'Restarting the job')}>{job.status === 'completed_with_errors' ? `Retry ${n(failed)} failed` : 'Retry'}</Button>}
          {isActive(job.status) && <Button variant="danger" icon={XCircle} onClick={() => setAsk('cancel')}>Cancel</Button>}
          {isDone(job.status) && <Button variant="primary" icon={Download} loading={busy === 'export'} onClick={act('export', async () => { await api.createExport(id); exp.reload() }, 'Preparing your CSV')}>Export CSV</Button>}
          {!isActive(job.status) && <Button variant="ghost" icon={Trash2} onClick={() => setAsk('delete')} aria-label="Delete job" />}
        </div>
      </div>

      <Pipeline job={job} />

      <div className="mt-8"><Tabs value={tab} onChange={(t) => setSp(t === 'rows' ? { tab: 'rows' } : {})} tabs={[['overview', 'Overview'], ['rows', 'Rows']]} /></div>

      {tab === 'rows' ? <Panel><RowsTable job={job} /></Panel> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <AICard job={job} />
            <Panel title="Timeline">
              <dl className="divide-y divide-line text-sm">
                {[['Created', dateTime(job.createdAt)], ['Started', dateTime(job.startedAt)], ['Finished', dateTime(job.completedAt)], ['Clean rows', n(job.stats?.successfulRows)], ['Rows needing review', n(failed)]].map(([k, v]) => <div key={k} className="flex justify-between px-5 py-3"><dt className="text-muted">{k}</dt><dd className="num font-medium">{v}</dd></div>)}
              </dl>
            </Panel>
          </div>
          <Panel title="Exports">
            {exp.data?.length ? <ul className="divide-y divide-line">{exp.data.map((x) => <ExportItem key={x._id} base={x} />)}</ul> : <p className="px-5 py-8 text-center text-sm text-muted">{isDone(job.status) ? 'No exports yet. Use Export CSV to download the cleaned data.' : 'Exports unlock when processing finishes.'}</p>}
          </Panel>
        </div>
      )}

      <Confirm open={ask === 'cancel'} onClose={() => setAsk(null)} danger action="Cancel job" title="Cancel this job?" text="Processing stops right away. Rows that were already saved are kept." onConfirm={act('cancel', () => api.cancelJob(id), 'Job cancelled')} />
      <Confirm open={ask === 'delete'} onClose={() => setAsk(null)} danger action="Delete" title="Delete this job?" text="The job, its rows, exports and the uploaded file are removed permanently." onConfirm={async () => { try { await api.deleteJob(id); toast('Job deleted', 'good'); nav('/jobs') } catch (e) { toast(errorText(e), 'bad') } }} />
    </Page>
  )
}
