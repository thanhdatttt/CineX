import { useState } from 'react'
import { AuthIcon } from '../../../shared/ui/AuthIcon'
import { Link } from '../../../shared/ui/Link'
import { authApi, type User } from '../api/auth-api'
import type { Credentials } from '../model/auth-request'
import { useAuthStore } from '../model/auth-store'
import { AuthForm } from './AuthForm'

const pageTitles = {
  login: 'Welcome back',
  register: 'Create your account',
  recovery: 'Forgot password?',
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

  if (mode === 'recovery') {
    return (
      <div className="recovery-content">
        <h1 id="page-title">{pageTitles.recovery}</h1>
        <p className="recovery-notice"><AuthIcon name="info" />Password reset is currently unavailable.</p>
        <Link className="auth-back" href="/login">
          <AuthIcon name="arrow" />Back to log in
        </Link>
      </div>
    )
  }

  return (
    <>
      <h1 id="page-title">{pageTitles[mode]}</h1>
      <p className="auth-intro">{isRegister
        ? 'Create an account to book tickets and keep track of your bookings.'
        : 'Log in to book your next movie night.'}</p>
      {notice && !isRegister && <p className="notice" role="status">{notice}</p>}
      <AuthForm key={mode} register={isRegister} initialEmail={registeredEmail} onSubmit={submit} />
      <p className="account-switch">
        {isRegister ? 'Already have an account?' : 'New to CineX?'}{' '}
        <Link href={isRegister ? '/login' : '/register'}>{isRegister ? 'Log in' : 'Sign up'}</Link>
      </p>
    </>
  )
}
