import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCircle2, Cpu, FileSpreadsheet, Sparkles, TriangleAlert, UploadCloud, X } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { bytes, cx } from '../lib/format'
import { Button, Field, Heading, Input, Page, Progress, useAsync, useToast } from '../components/ui'

const MAX = 25 * 1024 * 1024

// First few lines of a CSV, so people can sanity-check the file before starting
const sniff = async (file) => {
  if (!/\.csv$/i.test(file.name)) return null
  const text = await file.slice(0, 20000).text()
  const split = (line) => [...line.matchAll(/("([^"]|"")*"|[^,;\t]*)([,;\t]|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"')).slice(0, -1)
  const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 5)
  return lines.length ? lines.map(split) : null
}

const Choice = ({ active, onClick, icon: Icon, title, text, badge }) => (
  <button type="button" onClick={onClick} aria-pressed={active}
    className={cx('flex flex-1 gap-3 rounded-xl border p-4 text-left transition', active ? 'border-flow bg-flow-soft' : 'border-line bg-surface hover:bg-sunken')}>
    <Icon className={cx('mt-0.5 size-5 shrink-0', active ? 'text-flow' : 'text-muted')} />
    <span className="min-w-0"><span className="flex items-center gap-2 font-medium">{title}{badge}</span><span className="mt-0.5 block text-sm text-muted">{text}</span></span>
  </button>
)

export default function Upload() {
  const nav = useNavigate()
  const toast = useToast()
  const input = useRef()
  const { data: ai } = useAsync(() => api.aiStatus(false), [])
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [name, setName] = useState('')
  const [mode, setMode] = useState('clean') // clean | rules | gemini
  const [drag, setDrag] = useState(false)
  const [sent, setSent] = useState(null)
  const [error, setError] = useState('')

  const pick = async (f) => {
    if (!f) return
    if (!/\.(csv|xlsx)$/i.test(f.name)) return setError('Only .csv and .xlsx files are supported.')
    if (f.size > MAX) return setError('That file is larger than 25 MB.')
    if (f.size === 0) return setError('That file is empty.')
    setError('')
    setFile(f)
    setName(f.name.replace(/\.[^.]+$/, ''))
    setPreview(await sniff(f).catch(() => null))
  }

  const start = async () => {
    const form = new FormData()
    form.append('name', name.trim() || file.name)
    form.append('enrichmentEnabled', String(mode !== 'clean'))
    if (mode !== 'clean') form.append('enrichmentProvider', mode)
    form.append('file', file) // file last so the server sees the options first
    setSent(0)
    try {
      const job = await api.createJob(form, (e) => e.total && setSent(Math.round((e.loaded / e.total) * 100)))
      toast('Upload received. Processing has started.', 'good')
      nav(`/jobs/${job._id}`)
    } catch (e) {
      setSent(null)
      setError(errorText(e))
    }
  }

  return (
    <Page className="max-w-3xl">
      <Heading title="New upload" sub="Drop a CSV or Excel file. It is cleaned, validated and optionally enriched in the background." />

      {!file ? (
        <div
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => (e.preventDefault(), setDrag(false), pick(e.dataTransfer.files[0]))}
          onClick={() => input.current.click()}
          role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && input.current.click()}
          className={cx('flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-20 text-center transition', drag ? 'border-flow bg-flow-soft' : 'border-line bg-surface hover:border-flow/50')}
        >
          <span className="flex size-14 items-center justify-center rounded-2xl bg-flow-soft text-flow"><UploadCloud className="size-7" /></span>
          <p className="display text-xl font-semibold">Drop your file here</p>
          <p className="text-sm text-muted">or click to browse. CSV or XLSX, up to 25 MB.</p>
          <input ref={input} type="file" accept=".csv,.xlsx" hidden onChange={(e) => pick(e.target.files[0])} />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-flow-soft text-flow"><FileSpreadsheet className="size-5" /></span>
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{file.name}</p><p className="text-sm text-muted">{bytes(file.size)}</p></div>
              <button onClick={() => { setFile(null); setPreview(null) }} disabled={sent !== null} aria-label="Remove file" className="rounded p-1.5 text-muted hover:bg-sunken"><X className="size-4" /></button>
            </div>
            {preview && (
              <div className="mt-4 overflow-x-auto rounded-lg border border-line text-xs">
                <table className="w-full">
                  <tbody>{preview.map((r, i) => <tr key={i} className={cx(i === 0 ? 'bg-sunken font-semibold' : 'border-t border-line')}>{r.map((c, j) => <td key={j} className="max-w-44 truncate px-3 py-1.5 whitespace-nowrap">{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </div>

          <Field label="Job name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>

          <div>
            <p className="mb-2 text-sm font-medium">What should happen to each row?</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Choice active={mode === 'clean'} onClick={() => setMode('clean')} icon={CheckCircle2} title="Clean only" text="Fix casing, emails and phone numbers. Flag duplicates and invalid rows." />
              <Choice active={mode === 'rules'} onClick={() => setMode('rules')} icon={Cpu} title="Clean + smart fields" text="Also derive industry, seniority, location and a quality score. Instant, no AI." />
              <Choice active={mode === 'gemini'} onClick={() => setMode('gemini')} icon={Sparkles} title="Clean + AI" text="Gemini adds industry, seniority, department and a short summary per row." />
            </div>
            {mode === 'gemini' && ai && !ai.ok && (
              <p className="mt-3 flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn"><TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{ai.message} Rows will use the smart-fields provider instead. <Link to="/ai" className="font-medium underline">Check AI setup</Link></span></p>
            )}
            {mode === 'gemini' && ai?.ok && <p className="mt-3 text-sm text-muted">Gemini is connected ({ai.model}).</p>}
          </div>

          {sent !== null && <div><Progress value={sent} running /><p className="num mt-1.5 text-sm text-muted">{sent < 100 ? `Uploading… ${sent}%` : 'Starting the job…'}</p></div>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => nav('/dashboard')} disabled={sent !== null}>Cancel</Button>
            <Button variant="primary" icon={UploadCloud} onClick={start} loading={sent !== null}>Start processing</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
    </Page>
  )
}
