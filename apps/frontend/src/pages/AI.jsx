import { CheckCircle2, Cpu, FlaskConical, Sparkles, XCircle } from 'lucide-react'
import { useState } from 'react'
import { api, errorText } from '../lib/api'
import { n } from '../lib/format'
import { Badge, Button, Heading, Page, Panel, Spinner, useAsync, useToast } from '../components/ui'

const FIELDS = [
  ['industry', 'What the company does, from its name'],
  ['seniority', 'C-Level, Director, Manager, Senior… from the job title'],
  ['department', 'Engineering, Sales, Finance… from the job title'],
  ['summary', 'One plain sentence about the contact'],
  ['data_quality_notes', 'Anything suspicious the model spotted'],
]

export default function AI() {
  const toast = useToast()
  const status = useAsync(() => api.aiStatus(false), [])
  const dash = useAsync(api.dashboard, [])
  const [testing, setTesting] = useState(false)
  const [probe, setProbe] = useState(null)
  const s = probe || status.data

  const test = async () => {
    setTesting(true)
    try {
      const r = await api.aiStatus(true)
      setProbe(r)
      toast(r.ok ? 'Gemini answered. AI enrichment is ready.' : r.message, r.ok ? 'good' : 'bad')
    } catch (e) {
      toast(errorText(e), 'bad')
    } finally {
      setTesting(false)
    }
  }

  return (
    <Page className="max-w-4xl">
      <Heading title="AI enrichment" sub="Add context to every row: industry, seniority, department and a one-line summary." />
      <Panel title="Connection" action={s && <Badge tone={s.ok ? 'good' : s.configured ? 'bad' : 'idle'}>{s.ok ? 'Connected' : s.configured ? 'Problem' : 'Not set up'}</Badge>} className="mb-6">
        {!s ? <div className="p-6"><Spinner /></div> : (
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-3">
              {s.ok ? <CheckCircle2 className="mt-0.5 size-5 text-good" /> : <XCircle className="mt-0.5 size-5 text-bad" />}
              <div>
                <p className="font-medium">{s.ok ? `Gemini is ready (${s.model})` : s.configured ? 'Gemini could not be used' : 'No Gemini API key found'}</p>
                <p className="mt-1 text-muted">{s.message}</p>
                {s.ok && s.model !== s.requestedModel && <p className="mt-1 text-warn">The configured model "{s.requestedModel}" is not available, so BulkFlow switched to {s.model}.</p>}
              </div>
            </div>
            {!s.configured && (
              <div className="rounded-lg bg-sunken p-4 text-muted">
                <p className="font-medium text-ink">Turn it on</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  <li>Create a key in Google AI Studio.</li>
                  <li>Put it in <code className="rounded bg-surface px-1.5 py-0.5">apps/backend/.env</code> as <code className="rounded bg-surface px-1.5 py-0.5">GEMINI_API_KEY=…</code></li>
                  <li>Restart the API and the worker.</li>
                </ol>
              </div>
            )}
            <div className="flex items-center gap-3">
              <Button icon={FlaskConical} onClick={test} loading={testing} disabled={!s.configured}>Test connection</Button>
              <span className="text-xs text-muted">Sends one tiny request to Gemini.</span>
            </div>
          </div>
        )}
      </Panel>

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="What Gemini adds">
          <ul className="divide-y divide-line">{FIELDS.map(([k, v]) => <li key={k} className="px-5 py-3 text-sm"><code className="font-semibold">{k}</code><p className="text-muted">{v}</p></li>)}</ul>
        </Panel>
        <div className="space-y-6">
          <Panel title="Your usage">
            {dash.data ? (
              <dl className="grid grid-cols-2 gap-4 p-5">
                <div><dt className="text-sm text-muted">Rows enriched by AI</dt><dd className="display num flex items-center gap-2 text-3xl font-semibold"><Sparkles className="size-5 text-flow" />{n(dash.data.ai.rows)}</dd></div>
                <div><dt className="text-sm text-muted">Used rules instead</dt><dd className="display num flex items-center gap-2 text-3xl font-semibold"><Cpu className="size-5 text-muted" />{n(dash.data.ai.fallbackRows)}</dd></div>
              </dl>
            ) : <div className="p-6"><Spinner /></div>}
          </Panel>
          <Panel title="Good to know">
            <ul className="list-disc space-y-2 p-5 pl-9 text-sm text-muted">
              <li>Rows are sent in groups of 25, several groups at once, so thousands of rows take minutes, not hours.</li>
              <li>If Gemini hits a limit or fails, the affected rows still get rule-based fields and the job page tells you.</li>
              <li>The model only fills the fields above. It cannot change your data.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </Page>
  )
}
