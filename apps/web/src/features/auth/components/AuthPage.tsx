import { useState } from 'react'
import { Link } from '../../../shared/ui/Link'
import { authApi, type User } from '../api/auth-api'
import type { Credentials } from '../model/auth-request'
import { useAuthStore } from '../model/auth-store'
import { AuthForm } from './AuthForm'

const pageTitles = {
  login: 'Sign in',
  register: 'Create an account',
  recovery: 'Forgot your password?',
}

export function AuthPage({
  mode,
  onRegistered,
  onSignedIn,
}: {
  mode: keyof typeof pageTitles
  onRegistered: () => void
  onSignedIn: (role: User['role']) => void
}) {
  const [registeredEmail, setRegisteredEmail] = useState('')
  const sessionNotice = useAuthStore((state) => state.notice)
  const signIn = useAuthStore((state) => state.signIn)
  const isRegister = mode === 'register'
  const notice = registeredEmail
    ? 'Registration request received. Sign in to continue.'
    : sessionNotice

  async function submit(credentials: Credentials) {
    if (isRegister) {
      await authApi.register(credentials)
      setRegisteredEmail(credentials.email)
      onRegistered()
      return
    }

    const user = await signIn(credentials)
    if (user) onSignedIn(user.role)
  }

  return (
    <>
      <h1 id="page-title">{pageTitles[mode]}</h1>
      {mode === 'recovery' ? (
        <>
          <p className="intro">Password reset is currently unavailable.</p>
          <Link className="primary-button standalone" href="/login">
            Back to sign in<span aria-hidden="true">↗</span>
          </Link>
        </>
      ) : (
        <>
          <p className="intro">{isRegister
            ? 'Create a CineX account to book and manage your tickets.'
            : 'Sign in to access your CineX account.'}</p>
          {notice && !isRegister && <p className="notice" role="status">{notice}</p>}
          <AuthForm key={mode} register={isRegister} initialEmail={registeredEmail} onSubmit={submit} />
          <p className="account-switch">
            {isRegister ? 'Already have an account?' : 'New to CineX?'}{' '}
            <Link href={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Sign up'}</Link>
          </p>
        </>
      )}
    </>
  )
}
