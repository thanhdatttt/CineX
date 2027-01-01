import { useState } from 'react'
import { AuthIcon } from '../../../shared/ui/AuthIcon'
import { Link } from '../../../shared/ui/Link'
import { authApi, type User } from '../api/auth-api'
import type { Credentials } from '../model/auth-request'
import { useAuthStore } from '../model/auth-store'
import { AuthForm } from './AuthForm'

const pageTitles = {
  login: 'Chào mừng bạn trở lại',
  register: 'Tạo tài khoản',
  recovery: 'Quên mật khẩu?',
}

export function AuthPage({
  mode,
  returnTo,
  onRegistered,
  onSignedIn,
}: {
  mode: keyof typeof pageTitles
  returnTo?: string
  onRegistered: () => void
  onSignedIn: (role: User['role']) => void
}) {
  const [registeredEmail, setRegisteredEmail] = useState('')
  const sessionNotice = useAuthStore((state) => state.notice)
  const signIn = useAuthStore((state) => state.signIn)
  const isRegister = mode === 'register'
  const notice = registeredEmail
    ? 'Đã nhận yêu cầu đăng ký. Hãy đăng nhập để tiếp tục.'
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
        <p className="recovery-notice"><AuthIcon name="info" />Tính năng đặt lại mật khẩu hiện chưa khả dụng.</p>
        <Link className="auth-back" href="/login">
          Về trang đăng nhập
        </Link>
      </div>
    )
  }

  return (
    <>
      <h1 id="page-title">{pageTitles[mode]}</h1>
      <p className="auth-intro">{isRegister
        ? 'Tạo tài khoản để đặt vé và theo dõi các vé đã đặt.'
        : 'Đăng nhập để đặt vé xem phim.'}</p>
      {notice && !isRegister && <p className="notice" role="status">{notice}</p>}
      <AuthForm key={mode} register={isRegister} initialEmail={registeredEmail} onSubmit={submit} />
      <p className="account-switch">
        {isRegister ? 'Đã có tài khoản?' : 'Bạn chưa có tài khoản?'}{' '}
        <Link href={(isRegister ? '/login' : '/register') + (returnTo ? `?${new URLSearchParams({ returnTo })}` : '')}>{isRegister ? 'Đăng nhập' : 'Đăng ký'}</Link>
      </p>
    </>
  )
}
