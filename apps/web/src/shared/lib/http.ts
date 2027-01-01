import type { ZodType } from 'zod'

interface RequestOptions {
  method?: string
  body?: object
  accessToken?: string
  signal?: AbortSignal
  idempotencyKey?: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(`API request failed with HTTP ${status}.`)
    this.status = status
    this.code = code
  }
}

export async function requestJson<T>(
  path: string,
  schema: ZodType<T>,
  { method = 'GET', body, accessToken, signal, idempotencyKey }: RequestOptions = {},
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey)

  const timeout = AbortSignal.timeout(15_000)
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    credentials: 'omit',
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const code = payload?.error?.code
    throw new ApiError(response.status, typeof code === 'string' ? code : undefined)
  }
  return schema.parse(await response.json())
}
