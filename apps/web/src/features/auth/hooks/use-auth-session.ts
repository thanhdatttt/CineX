import { useAuthStore } from '../model/auth-store'

export function useCurrentUser() {
  return useAuthStore((state) => state.session?.user)
}

export function useAuthSession() {
  return useAuthStore((state) => state.session)
}

export function useLogoutError() {
  return useAuthStore((state) => state.logoutError)
}

export function useSignOut() {
  const signOut = useAuthStore((state) => state.signOut)
  const operation = useAuthStore((state) => state.operation)
  return { signOut, operation }
}
