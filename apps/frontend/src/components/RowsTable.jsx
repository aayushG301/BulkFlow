import { useEffect, useRef, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { api } from '../lib/api'
import { cx, n } from '../lib/format'
import { Badge, Empty, ErrorBox, Pager, Spinner, useAsync, useDebounced } from './ui'

const FILTERS = [['', 'All rows'], ['completed', 'Clean'], ['failed', 'Needs review']]
const show = (v) => (v === null || v === undefined || v === '' ? <span className="text-faint">-</span> : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v))

function Drawer({ row, onClose }) {
  if (!row) return null
  const enr = row.enrichmentData
  const Block = ({ title, data }) => data && Object.keys(data).length ? (
    <section className="mb-6">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <dl className="divide-y divide-line rounded-lg border border-line text-sm">
        {Object.entries(data).map(([k, v]) => <div key={k} className="grid grid-cols-[9rem_1fr] gap-3 px-3 py-2"><dt className="truncate text-muted">{k}</dt><dd className="break-words">{show(v)}</dd></div>)}
      </dl>
    </section>
  ) : null
  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div className="absolute inset-0 bg-deck/50" />
      <aside className="absolute inset-y-0 right-0 w-full max-w-lg overflow-y-auto bg-surface p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between">
          <div><h2 className="text-xl font-semibold">Row {row.rowNum}</h2><div className="mt-1.5"><Badge tone={row.status === 'completed' ? 'good' : 'bad'}>{row.status === 'completed' ? 'Clean' : 'Needs review'}</Badge></div></div>
          <button onClick={onClose} aria-label="Close" className="rounded p-1.5 hover:bg-sunken"><X className="size-4" /></button>
        </div>
        {row.error?.message && <p className="mb-6 rounded-lg bg-bad-soft p-3 text-sm text-bad">{row.error.message}</p>}
        <Block title="Original" data={row.originalData} />
        <Block title="Cleaned" data={row.processedData} />
        {enr && (
          <>
            <Block title={enr.provider === 'gemini' ? `AI enrichment (${enr.model})` : 'Smart fields (rule-based)'} data={enr.data} />
            {enr.fallbackReason && <p className="mb-6 -mt-3 text-xs text-warn">Gemini was unavailable for this row: {enr.fallbackReason}</p>}
          </>
        )}
        {row.changes?.length > 0 && <section className="mb-6"><h3 className="mb-2 text-sm font-semibold">What changed</h3><ul className="list-disc space-y-1 pl-5 text-sm text-muted">{row.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
        {row.warnings?.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Warnings</h3><ul className="list-disc space-y-1 pl-5 text-sm text-warn">{row.warnings.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
      </aside>
    </div>
  )
}

// Paged rows of a job. While the job runs the current page quietly refreshes as rows land.
export default function RowsTable({ job }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(null)
  const { data, error, loading, reload } = useAsync(() => api.results(job._id, { status: status || undefined, page, pageSize: 25 }), [job._id, status, page])
  const refresh = useDebounced(reload, 700)
  const seen = useRef(job.stats?.processedRows)
  useEffect(() => {
    if (seen.current !== job.stats?.processedRows) refresh()
    seen.current = job.stats?.processedRows
  }, [job.stats?.processedRows, refresh])

  const rows = data?.results || []
  const cols = (job.columns?.length ? job.columns : Object.keys(rows[0]?.originalData || {})).slice(0, 6)
  const aiCols = (job.enrichedColumns || []).filter((c) => ['industry', 'seniority', 'department'].includes(c)).slice(0, 3)

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="flex gap-1.5">
          {FILTERS.map(([v, l]) => <button key={v} onClick={() => (setStatus(v), setPage(1))} className={cx('rounded-full border px-3 py-1 text-sm', status === v ? 'border-flow bg-flow-soft font-medium text-flow' : 'border-line text-muted hover:text-ink')}>{l}</button>)}
        </div>
        {data && <span className="num text-sm text-muted">{n(data.pagination.total)} rows</span>}
      </div>
      {error && !data ? <div className="p-5"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <div className="p-10"><Spinner /></div> : rows.length === 0 ? (
        <Empty title={status ? 'Nothing here' : job.status === 'processing' ? 'Rows will appear as they are processed' : 'No rows'} hint={status === 'failed' ? 'Every row passed validation.' : undefined} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-sunken text-left text-xs text-muted">
              <tr><th className="px-5 py-2.5 font-medium">#</th><th className="px-3 font-medium">Status</th>{cols.map((c) => <th key={c} className="px-3 font-medium whitespace-nowrap">{c}</th>)}{aiCols.map((c) => <th key={c} className="px-3 font-medium whitespace-nowrap"><Sparkles className="mr-1 inline size-3 text-flow" />{c}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r._id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-sunken">
                  <td className="num px-5 py-2.5 text-muted">{r.rowNum}</td>
                  <td className="px-3"><Badge tone={r.status === 'completed' ? 'good' : 'bad'}>{r.status === 'completed' ? 'Clean' : 'Review'}</Badge></td>
                  {cols.map((c) => <td key={c} className="max-w-48 truncate px-3">{r.status === 'failed' && c === cols[0] && r.error ? <span className="text-bad">{r.error.message}</span> : show(r.processedData?.[c] ?? r.originalData?.[c])}</td>)}
                  {aiCols.map((c) => <td key={c} className="max-w-40 truncate px-3">{show(r.enrichmentData?.data?.[c])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager pagination={data?.pagination} onPage={setPage} />
      <Drawer row={open} onClose={() => setOpen(null)} />
    </div>
  )
}
