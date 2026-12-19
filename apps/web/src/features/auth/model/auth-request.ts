import isEmail from 'validator/es/lib/isEmail'
import isLength from 'validator/es/lib/isLength'
import { z } from 'zod'

const passwordSchema = z.string()
  .refine((value) => isLength(value, { max: 128 }), 'Use no more than 128 characters.')

export const loginRequestSchema = z.strictObject({
  email: z.string().trim().toLowerCase()
    .max(320, 'Enter an email address with no more than 320 characters.')
    .refine((value) => isEmail(value), 'Enter a valid email address, such as you@example.com.'),
  password: passwordSchema.min(1, 'Enter your password.'),
})

export const registerRequestSchema = loginRequestSchema.extend({
  password: passwordSchema.refine((value) => isLength(value, { min: 12 }), 'Use at least 12 characters.'),
})

export const accessTokenSchema = z.string()
  .max(8192 - 'Bearer '.length)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)

export const refreshTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

export const refreshRequestSchema = z.strictObject({
  refreshToken: refreshTokenSchema,
})

export type Credentials = z.infer<typeof loginRequestSchema>
