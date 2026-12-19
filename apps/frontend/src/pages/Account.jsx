import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime } from '../lib/format'
import { Button, Confirm, Field, Heading, Input, Page, Panel, useToast } from '../components/ui'

export default function Account() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [name, setName] = useState(user.name)
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' })
  const [busy, setBusy] = useState('')
  const [ask, setAsk] = useState(false)

  const run = (key, fn, msg) => async (e) => {
    e?.preventDefault()
    setBusy(key)
    try { await fn(); toast(msg, 'good') } catch (err) { toast(errorText(err), 'bad') } finally { setBusy('') }
  }

  return (
    <Page className="max-w-2xl">
      <Heading title="Account" sub={`${user.email} · member since ${dateTime(user.createdAt)}`} />
      <div className="space-y-6">
        <Panel title="Profile">
          <form onSubmit={run('name', async () => setUser(await api.updateMe({ name })), 'Profile saved')} className="space-y-4 p-5">
            <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} minLength={2} required /></Field>
            <Button variant="primary" type="submit" loading={busy === 'name'} disabled={name === user.name}>Save changes</Button>
          </form>
        </Panel>
        <Panel title="Password">
          <form onSubmit={run('pw', async () => { await api.changePassword(pw); setPw({ currentPassword: '', newPassword: '' }) }, 'Password changed')} className="space-y-4 p-5">
            <Field label="Current password"><Input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" required /></Field>
            <Field label="New password" hint="At least 8 characters."><Input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" minLength={8} required /></Field>
            <Button variant="primary" type="submit" loading={busy === 'pw'}>Change password</Button>
          </form>
        </Panel>
        <Panel title="Danger zone">
          <div className="flex items-center justify-between gap-4 p-5">
            <p className="text-sm text-muted">Deactivating signs you out everywhere and blocks future sign-ins.</p>
            <Button variant="danger" onClick={() => setAsk(true)}>Deactivate account</Button>
          </div>
        </Panel>
      </div>
      <Confirm open={ask} onClose={() => setAsk(false)} danger action="Deactivate" title="Deactivate your account?" text="You will be signed out and will not be able to sign in again." onConfirm={async () => { await api.deactivate(); await logout(); nav('/login') }} />
    </Page>
  )
}
