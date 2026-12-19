import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, onSessionExpired, tokens } from './api'
import { connect, disconnect } from './realtime'

const Ctx = createContext(null)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)

  const open = useCallback((session) => {
    tokens.set(session)
    setUser(session.user)
    connect()
    return session.user
  }, [])

  useEffect(() => {
    onSessionExpired(() => (disconnect(), setUser(null)))
    if (!tokens.get()) return setReady(true)
    api
      .me()
      .then((u) => (setUser(u), connect()))
      .catch(() => tokens.clear())
      .finally(() => setReady(true))
  }, [])

  const value = useMemo(
    () => ({
      user,
      ready,
      setUser,
      login: async (body) => open(await api.login(body)),
      register: async (body) => open(await api.register(body)),
      logout: async () => {
        await api.logout().catch(() => {})
        tokens.clear()
        disconnect()
        setUser(null)
      },
    }),
    [user, ready, open],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
