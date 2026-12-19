import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { errorText } from '../lib/api'
import { Button, Field, Input } from '../components/ui'

// A calm, static preview of what the product does: rows entering messy, leaving clean
const Sample = () => (
  <div className="w-full max-w-md space-y-3 text-sm">
    {[
      ['  ada   LOVELACE ', 'ADA@gmial.com', 'Ada Lovelace', 'ada@gmail.com'],
      ['alan turing', '(098) 100 00001', 'Alan Turing', '+919810000001'],
    ].map(([a, b, c, d], i) => (
      <div key={i} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="rounded-lg bg-white/8 p-3 font-mono text-xs text-white/55"><div>{a}</div><div>{b}</div></div>
        <span className="text-white/40">to</span>
        <div className="rounded-lg bg-white/14 p-3 text-xs"><div className="font-semibold">{c}</div><div className="text-[#a5b4ff]">{d}</div></div>
      </div>
    ))}
    <div className="belt running mt-6 h-2.5 w-full rounded-full opacity-90" />
  </div>
)

export default function Auth({ mode }) {
  const { user, login, register } = useAuth()
  const nav = useNavigate()
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const signup = mode === 'register'
  if (user) return <Navigate to="/dashboard" replace />
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await (signup ? register(form) : login({ email: form.email, password: form.password }))
      nav('/dashboard')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="hidden flex-col justify-between bg-deck p-12 text-white lg:flex">
        <span className="flex items-center gap-2.5"><img src="/logo.svg" alt="" className="size-9" /><span className="display text-2xl font-semibold">BulkFlow</span></span>
        <div className="space-y-8">
          <h2 className="display max-w-md text-5xl leading-[1.05] font-semibold">Messy spreadsheets in. Clean, enriched data out.</h2>
          <Sample />
        </div>
        <p className="text-sm text-white/50">Upload a CSV or Excel file and watch every row get cleaned, validated and enriched, live.</p>
      </aside>
      <main className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-3xl font-semibold">{signup ? 'Create your account' : 'Welcome back'}</h1>
            <p className="mt-1.5 text-muted">{signup ? 'It takes a few seconds.' : 'Sign in to see your jobs.'}</p>
          </div>
          {signup && <Field label="Full name"><Input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} /></Field>}
          <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></Field>
          <Field label="Password" hint={signup ? 'At least 8 characters.' : undefined}>
            <Input type="password" value={form.password} onChange={set('password')} autoComplete={signup ? 'new-password' : 'current-password'} required minLength={8} />
          </Field>
          {error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
          <Button variant="primary" type="submit" loading={busy} className="w-full">{signup ? 'Create account' : 'Sign in'}</Button>
          <p className="text-center text-sm text-muted">
            {signup ? 'Already have an account? ' : 'New to BulkFlow? '}
            <Link to={signup ? '/login' : '/register'} className="font-medium text-flow hover:underline">{signup ? 'Sign in' : 'Create an account'}</Link>
          </p>
        </form>
      </main>
    </div>
  )
}
