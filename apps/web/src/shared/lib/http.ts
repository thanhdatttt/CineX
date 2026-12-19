import type { ZodType } from 'zod'

interface RequestOptions {
  method?: string
  body?: object
  accessToken?: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`API request failed with HTTP ${status}.`)
    this.status = status
  }
}

export async function requestJson<T>(
  path: string,
  schema: ZodType<T>,
  { method = 'GET', body, accessToken }: RequestOptions = {},
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new ApiError(response.status)
  return schema.parse(await response.json())
}
