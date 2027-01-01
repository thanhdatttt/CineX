import { useEffect } from 'react'
import { useAuthStore } from '../model/auth-store'

export function useSessionRefresh(onSessionEnded: () => void) {
  const refreshAt = useAuthStore((state) => state.session?.refreshAt)
  const operation = useAuthStore((state) => state.operation)
  const refreshSession = useAuthStore((state) => state.refreshSession)

  useEffect(() => {
    if (refreshAt === undefined || operation) return

    const timer = window.setTimeout(async () => {
      await refreshSession()
      if (!useAuthStore.getState().session) onSessionEnded()
    }, Math.max(0, refreshAt - Date.now()))

    return () => window.clearTimeout(timer)
  }, [refreshAt, operation, refreshSession, onSessionEnded])
}
