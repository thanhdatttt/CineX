import { create } from 'zustand'
import { ApiError } from '../../../shared/lib/http'
import { authApi, type SessionTokens, type User } from '../api/auth-api'
import { authErrorMessage } from './auth-messages'
import type { Credentials } from './auth-request'

interface Session {
  accessToken: string
  refreshToken: string
  refreshAt: number
  user: User
}

interface AuthState {
  session: Session | null
  operation: 'login' | 'refresh' | 'logout' | null
  notice: string
  logoutError: string
  signIn: (credentials: Credentials) => Promise<User | undefined>
  refreshSession: () => Promise<void>
  signOut: () => Promise<boolean>
}

const expiredNotice = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'

async function loadSession(tokens: SessionTokens, startedAt: number): Promise<Session> {
  const { accessToken, refreshToken, accessTokenExpiresIn } = tokens
  const user = await authApi.currentUser(accessToken)
  const ttl = accessTokenExpiresIn * 1000
  const refreshAt = startedAt + ttl - Math.min(30_000, ttl / 2)
  return { accessToken, refreshToken, user, refreshAt }
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  session: null,
  operation: null,
  notice: '',
  logoutError: '',

  async signIn(credentials) {
    if (get().operation || get().session) return
    set({ operation: 'login' })
    const startedAt = Date.now()
    try {
      const session = await loadSession(await authApi.login(credentials), startedAt)
      set({ session, notice: '', logoutError: '' })
      return session.user
    } finally {
      set({ operation: null })
    }
  },

  async refreshSession() {
    const { session, operation } = get()
    if (!session || operation) return

    // Refresh rotates its token, so logout waits until the replacement is known.
    set({ operation: 'refresh' })
    const startedAt = Date.now()
    try {
      set({ session: await loadSession(await authApi.refresh(session.refreshToken), startedAt) })
    } catch (error) {
      const forbidden = error instanceof ApiError && error.status === 403
      set({
        session: null,
        notice: forbidden ? 'Bạn không còn quyền truy cập. Vui lòng đăng nhập lại.' : expiredNotice,
        logoutError: '',
      })
    } finally {
      set({ operation: null })
    }
  },

  async signOut() {
    const { session, operation } = get()
    if (!session || operation) return false

    set({ operation: 'logout', logoutError: '' })
    try {
      await authApi.logout(session.refreshToken)
      set({ session: null, notice: 'Bạn đã đăng xuất.' })
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        set({ session: null, notice: expiredNotice })
        return true
      }
      set({ logoutError: `Không thể đăng xuất. ${authErrorMessage(error)}` })
      return false
    } finally {
      set({ operation: null })
    }
  },
}))
