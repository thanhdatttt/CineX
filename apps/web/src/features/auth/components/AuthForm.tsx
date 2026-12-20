import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { AuthIcon } from '../../../shared/ui/AuthIcon'
import { Link } from '../../../shared/ui/Link'
import { authErrorMessage } from '../model/auth-messages'
import { loginRequestSchema, registerRequestSchema, type Credentials } from '../model/auth-request'

const confirmationField = { confirmPassword: z.string().optional() }
const loginFormSchema = loginRequestSchema.extend(confirmationField)
const registerFormSchema = registerRequestSchema.extend(confirmationField)
  .superRefine(({ password, confirmPassword }, context) => {
    if (confirmPassword && password === confirmPassword) return

    context.addIssue({
      code: 'custom',
      path: ['confirmPassword'],
      message: confirmPassword ? 'Passwords do not match.' : 'Re-enter your password.',
    })
  })

type FormValues = z.input<typeof registerFormSchema>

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
  const { register: field, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(register ? registerFormSchema : loginFormSchema),
    defaultValues: { email: initialEmail, password: '', confirmPassword: '' },
    reValidateMode: 'onChange',
  })

  const submit = handleSubmit(async ({ email, password }) => {
    setRequestError('')
    try {
      await onSubmit({ email, password })
    } catch (error) {
      setRequestError(authErrorMessage(error))
    }
  })

  return (
    <form className="auth-form" noValidate aria-busy={isSubmitting} onSubmit={submit}>
      <div className="field">
        <label htmlFor="email">Email address</label>
        <div className="auth-input">
          <AuthIcon name="mail" />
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
        </div>
        {errors.email && <p className="field-error" id="email-error">{errors.email.message}</p>}
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <div className="auth-input password-field">
          <AuthIcon name="lock" />
          <input
            {...field('password', register ? { deps: 'confirmPassword' } : undefined)}
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={register ? 'new-password' : 'current-password'}
            placeholder={register ? 'Create a password' : 'Enter your password'}
            required
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
          />
          <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>
            <AuthIcon name={showPassword ? 'eyeOff' : 'eye'} />
          </button>
        </div>
        {errors.password && <p className="field-error" id="password-error">{errors.password.message}</p>}
      </div>
      {register ? (
        <div className="field">
          <label htmlFor="confirm-password">Confirm password</label>
          <div className="auth-input">
            <AuthIcon name="lock" />
            <input
              {...field('confirmPassword')}
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter your password"
              required
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={errors.confirmPassword ? 'confirm-password-error' : undefined}
            />
          </div>
          {errors.confirmPassword && (
            <p className="field-error" id="confirm-password-error" role="alert">{errors.confirmPassword.message}</p>
          )}
        </div>
      ) : <Link className="forgot-link" href="/forgot-password">Forgot password?</Link>}
      {requestError && <p className="notice notice-error" role="alert">{requestError}</p>}
      <button className="primary-button" type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Submitting…' : register ? 'Create account' : 'Log in'}
        <AuthIcon name="arrow" />
      </button>
    </form>
  )
}
