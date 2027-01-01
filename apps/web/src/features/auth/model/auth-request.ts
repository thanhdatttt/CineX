import isEmail from 'validator/es/lib/isEmail'
import isLength from 'validator/es/lib/isLength'
import { z } from 'zod'

const passwordSchema = z.string()
  .refine((value) => isLength(value, { max: 128 }), 'Mật khẩu tối đa 128 ký tự.')

export const loginRequestSchema = z.strictObject({
  email: z.string().trim().toLowerCase()
    .max(320, 'Địa chỉ email tối đa 320 ký tự.')
    .refine((value) => isEmail(value), 'Nhập địa chỉ email hợp lệ, ví dụ you@example.com.'),
  password: passwordSchema.min(1, 'Nhập mật khẩu.'),
})

export const registerRequestSchema = loginRequestSchema.extend({
  password: passwordSchema.refine((value) => isLength(value, { min: 12 }), 'Mật khẩu cần ít nhất 12 ký tự.'),
})

export const accessTokenSchema = z.string()
  .max(8192 - 'Bearer '.length)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)

export const refreshTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

export const refreshRequestSchema = z.strictObject({
  refreshToken: refreshTokenSchema,
})

export type Credentials = z.infer<typeof loginRequestSchema>
