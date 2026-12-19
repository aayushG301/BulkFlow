// One socket for the whole app. The server pushes every update for the signed-in user's
// jobs into a small store; pages read from it, so nothing polls.
import { io } from 'socket.io-client'
import { useSyncExternalStore } from 'react'
import { SOCKET_URL, tokens } from './api'

const patches = new Map() // jobId -> latest merged job fields
const rates = new Map() // jobId -> recent rows/sec samples (for the sparkline)
const feeds = new Map() // jobId -> newest-first list of recently processed rows
const exportsById = new Map()
const listeners = new Set()
const events = new Set()
let version = 0
let epoch = 0
let connected = false
let socket

const bump = () => {
  version++
  listeners.forEach((l) => l())
}
const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))

export const onJobEvent = (fn) => (events.add(fn), () => events.delete(fn))

export function connect() {
  if (socket) return
  socket = io(SOCKET_URL, { auth: (cb) => cb({ token: tokens.get() }), transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 })
  socket.on('connect', () => {
    // Events may have been missed while offline: drop stale patches and let pages refetch
    const wasOffline = epoch > 0 || patches.size
    patches.clear()
    connected = true
    if (wasOffline) epoch++
    bump()
  })
  socket.on('disconnect', () => ((connected = false), bump()))
  socket.on('connect_error', () => ((connected = false), bump()))

  socket.on('job:update', (u) => {
    const prev = patches.get(u.jobId)
    patches.set(u.jobId, { ...prev, ...u, enrichment: u.enrichment ? { ...prev?.enrichment, ...u.enrichment } : prev?.enrichment })
    if (u.rate != null && u.status === 'processing') rates.set(u.jobId, [...(rates.get(u.jobId) || []), u.rate].slice(-60))
    if (u.recent?.length) feeds.set(u.jobId, [...u.recent].reverse().concat(feeds.get(u.jobId) || []).slice(0, 14))
    if (u.stage === 'queued' || u.stage === 'parsing') feeds.delete(u.jobId)
    bump()
    events.forEach((fn) => fn(u, prev))
  })
  socket.on('job:deleted', ({ jobId }) => {
    patches.delete(jobId)
    bump()
    events.forEach((fn) => fn({ jobId, deleted: true }))
  })
  socket.on('export:update', (x) => (exportsById.set(x._id, x), bump()))
}

export function disconnect() {
  socket?.disconnect()
  socket = null
  patches.clear()
  connected = false
  bump()
}

const useVersion = () => useSyncExternalStore(subscribe, () => version)

// Base job (from REST) + whatever the socket has said since
export function useLiveJob(base) {
  useVersion()
  if (!base) return base
  const p = patches.get(base._id)
  return p ? { ...base, ...p, enrichment: { ...base.enrichment, ...p.enrichment }, _id: base._id, file: base.file } : base
}
export const useLiveRates = (id) => (useVersion(), rates.get(id) || [])
export const useLiveFeed = (id) => (useVersion(), feeds.get(id) || [])
export const useLiveExport = (exp) => (useVersion(), exportsById.get(exp?._id) ? { ...exp, ...exportsById.get(exp._id) } : exp)
export const useConnection = () => (useVersion(), { connected, epoch })
export const livePatch = (id) => patches.get(id)
