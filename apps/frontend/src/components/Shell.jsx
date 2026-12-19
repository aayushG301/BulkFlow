import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Activity, CircleHelp, LayoutDashboard, ListChecks, LogOut, Menu, Moon, Sparkles, Sun, Upload, UserRound, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useConnection } from '../lib/realtime'
import { cx } from '../lib/format'

const NAV = [
  ['/dashboard', 'Overview', LayoutDashboard],
  ['/upload', 'New upload', Upload],
  ['/jobs', 'Jobs', ListChecks],
  ['/ai', 'AI enrichment', Sparkles],
  ['/help', 'Help', CircleHelp],
]

export const toggleTheme = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  localStorage.setItem('bf.theme', next)
}

export default function Shell() {
  const { user, logout } = useAuth()
  const { connected } = useConnection()
  const [open, setOpen] = useState(false)
  const nav = useNavigate()

  const side = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 py-6">
        <img src="/logo.svg" alt="" className="size-8" />
        <span className="display text-xl font-semibold">BulkFlow</span>
      </div>
      <nav className="flex-1 space-y-0.5 px-3">
        {NAV.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} onClick={() => setOpen(false)}
            className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition', isActive ? 'bg-flow-soft text-flow' : 'text-muted hover:bg-sunken hover:text-ink')}>
            <Icon className="size-[18px]" />{label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1 border-t border-line p-3">
        <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted">
          <Activity className={cx('size-3.5', connected ? 'text-good' : 'text-faint')} />
          {connected ? 'Live connection' : 'Reconnecting…'}
        </div>
        <NavLink to="/account" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-sunken">
          <span className="flex size-8 items-center justify-center rounded-full bg-flow-soft text-flow"><UserRound className="size-4" /></span>
          <span className="min-w-0 text-left leading-tight"><span className="block truncate text-sm font-medium">{user.name}</span><span className="block truncate text-xs text-muted">{user.email}</span></span>
        </NavLink>
        <div className="flex gap-1 px-1">
          <button onClick={toggleTheme} className="flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm text-muted hover:bg-sunken" aria-label="Toggle theme">
            <Sun className="hidden size-4 [[data-theme=dark]_&]:block" /><Moon className="size-4 [[data-theme=dark]_&]:hidden" />Theme
          </button>
          <button onClick={async () => { await logout(); nav('/login') }} className="flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm text-muted hover:bg-sunken"><LogOut className="size-4" />Sign out</button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 hidden h-screen border-r border-line bg-surface lg:block">{side}</aside>
      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <span className="flex items-center gap-2"><img src="/logo.svg" alt="" className="size-7" /><span className="display text-lg font-semibold">BulkFlow</span></span>
        <button onClick={() => setOpen(true)} aria-label="Open menu" className="rounded-lg p-2 hover:bg-sunken"><Menu className="size-5" /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-deck/60" />
          <aside className="absolute inset-y-0 left-0 w-72 bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOpen(false)} aria-label="Close menu" className="absolute top-4 right-4 rounded p-1 hover:bg-sunken"><X className="size-4" /></button>
            {side}
          </aside>
        </div>
      )}
      <main className="min-w-0"><Outlet /></main>
    </div>
  )
}
