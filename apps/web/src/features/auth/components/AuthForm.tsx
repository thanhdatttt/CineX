import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from '../../../shared/ui/Link'
import { authErrorMessage } from '../model/auth-messages'
import { loginRequestSchema, registerRequestSchema, type Credentials } from '../model/auth-request'

export function AuthForm({
  register,
  initialEmail,
  onSubmit,
}: {
  register: boolean
  initialEmail: string
  onSubmit: (credentials: Credentials) => Promise<void>
}) {
  const [showPassword, setShowPassword] = useState(false)
  const [requestError, setRequestError] = useState('')
  const { register: field, handleSubmit, formState: { errors, isSubmitting } } = useForm<Credentials>({
    resolver: zodResolver(register ? registerRequestSchema : loginRequestSchema),
    defaultValues: { email: initialEmail, password: '' },
    reValidateMode: 'onChange',
  })

  const submit = handleSubmit(async (credentials) => {
    setRequestError('')
    try {
      await onSubmit(credentials)
    } catch (error) {
      setRequestError(authErrorMessage(error))
    }
  })

  return (
    <form className="auth-form" noValidate aria-busy={isSubmitting} onSubmit={submit}>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          {...field('email')}
          id="email"
          type="email"
          autoComplete="username"
          placeholder="you@example.com"
          required
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
        />
        {errors.email && <p className="field-error" id="email-error">{errors.email.message}</p>}
      </div>
      <div className="field">
        <div className="field-label">
          <label htmlFor="password">Password</label>
          {!register && <Link href="/forgot-password">Forgot your password?</Link>}
        </div>
        <div className="password-field">
          <input
            {...field('password')}
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={register ? 'new-password' : 'current-password'}
            required
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : register ? 'password-hint' : undefined}
          />
          <button type="button" onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? 'Hide' : 'Show'}<span className="sr-only"> password</span>
          </button>
        </div>
        {errors.password && <p className="field-error" id="password-error">{errors.password.message}</p>}
        {register && !errors.password && <p className="field-hint" id="password-hint">Use 12 to 128 characters.</p>}
      </div>
      {requestError && <p className="notice notice-error" role="alert">{requestError}</p>}
      <button className="primary-button" type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Submitting…' : register ? 'Create an account' : 'Sign in'}
        <span aria-hidden="true">↗</span>
      </button>
    </form>
  )
}
