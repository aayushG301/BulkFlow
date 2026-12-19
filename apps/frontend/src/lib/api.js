import axios from 'axios'

const BASE = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:3000/api/v1' : '/api/v1')
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || BASE.replace(/\/api\/v1\/?$/, '')

const KEY = { access: 'bf.access', refresh: 'bf.refresh' }
export const tokens = {
  get: () => localStorage.getItem(KEY.access),
  set: ({ accessToken, refreshToken }) => {
    if (accessToken) localStorage.setItem(KEY.access, accessToken)
    if (refreshToken) localStorage.setItem(KEY.refresh, refreshToken)
  },
  clear: () => Object.values(KEY).forEach((k) => localStorage.removeItem(k)),
}

const http = axios.create({ baseURL: BASE })
http.interceptors.request.use((c) => {
  const t = tokens.get()
  if (t) c.headers.Authorization = `Bearer ${t}`
  return c
})

// One shared refresh call, however many requests expire at once
let refreshing = null
let onExpired = () => {}
export const onSessionExpired = (fn) => (onExpired = fn)

http.interceptors.response.use(null, async (error) => {
  const { response, config } = error
  const isAuthCall = config?.url?.startsWith('/auth/')
  const tokenProblem = /token|authentication required/i.test(response?.data?.message || '')
  if (response?.status !== 401 || isAuthCall || config._retry || !tokenProblem) throw error
  config._retry = true
  try {
    refreshing ||= axios
      .post(`${BASE}/auth/refresh-token`, { refreshToken: localStorage.getItem(KEY.refresh) })
      .then((r) => r.data.data.accessToken)
      .finally(() => (refreshing = null))
    tokens.set({ accessToken: await refreshing })
    return http(config)
  } catch {
    tokens.clear()
    onExpired()
    throw error
  }
})

const d = (p) => p.then((r) => r.data.data)

export const api = {
  register: (body) => d(http.post('/auth/register', body)),
  login: (body) => d(http.post('/auth/login', body)),
  logout: () => d(http.post('/auth/logout')),
  me: () => d(http.get('/users/me')),
  updateMe: (body) => d(http.patch('/users/me', body)),
  changePassword: (body) => d(http.patch('/users/me/password', body)),
  deactivate: () => d(http.delete('/users/me')),

  dashboard: () => d(http.get('/dashboard')),
  aiStatus: (probe) => d(http.get('/enrichment/status', { params: probe ? { probe: 1 } : {} })),

  jobs: (params) => d(http.get('/jobs', { params })),
  job: (id) => d(http.get(`/jobs/${id}`)),
  createJob: (form, onProgress) => d(http.post('/jobs', form, { onUploadProgress: onProgress })),
  renameJob: (id, name) => d(http.patch(`/jobs/${id}`, { name })),
  cancelJob: (id) => d(http.patch(`/jobs/${id}/cancel`)),
  retryJob: (id) => d(http.post(`/jobs/${id}/retry`)),
  deleteJob: (id) => d(http.delete(`/jobs/${id}`)),

  results: (id, params) => d(http.get(`/results/jobs/${id}`, { params })),

  exports: (id) => d(http.get(`/exports/jobs/${id}`)),
  createExport: (id) => d(http.post(`/exports/jobs/${id}`)),
  downloadExport: async (exp) => {
    const res = await http.get(`/exports/${exp._id}/download`, { responseType: 'blob' })
    const url = URL.createObjectURL(res.data)
    Object.assign(document.createElement('a'), { href: url, download: exp.fileName }).click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  },
}

export const errorText = (e, fallback = 'Something went wrong') =>
  e?.response?.data?.errors?.[0]?.message || e?.response?.data?.message || (e?.code === 'ERR_NETWORK' ? 'Cannot reach the server - is the API running?' : e?.message) || fallback
