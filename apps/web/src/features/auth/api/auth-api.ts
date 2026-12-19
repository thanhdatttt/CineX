import { z } from 'zod'
import { requestJson } from '../../../shared/lib/http'
import {
  accessTokenSchema,
  loginRequestSchema,
  refreshRequestSchema,
  refreshTokenSchema,
  registerRequestSchema,
  type Credentials,
} from '../model/auth-request'

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: z.enum(['CUSTOMER', 'ADMIN', 'STAFF']),
})

const tokensSchema = z.object({
  accessToken: accessTokenSchema,
  refreshToken: refreshTokenSchema,
  accessTokenExpiresIn: z.number().positive(),
})

const registrationSchema = z.object({ accepted: z.literal(true) })
const logoutSchema = z.object({ success: z.literal(true) })

export type User = z.infer<typeof userSchema>
export type SessionTokens = z.infer<typeof tokensSchema>

export const authApi = {
  async register(credentials: Credentials) {
    const body = registerRequestSchema.parse(credentials)
    return requestJson('/auth/register', registrationSchema, { method: 'POST', body })
  },
  async login(credentials: Credentials) {
    const body = loginRequestSchema.parse(credentials)
    return requestJson('/auth/login', tokensSchema, { method: 'POST', body })
  },
  async currentUser(token: string) {
    const accessToken = accessTokenSchema.parse(token)
    return requestJson('/auth/me', userSchema, { accessToken })
  },
  async refresh(refreshToken: string) {
    const body = refreshRequestSchema.parse({ refreshToken })
    return requestJson('/auth/refresh', tokensSchema, { method: 'POST', body })
  },
  async logout(refreshToken: string) {
    const body = refreshRequestSchema.parse({ refreshToken })
    return requestJson('/auth/logout', logoutSchema, { method: 'POST', body })
  },
}
