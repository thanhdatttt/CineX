import { ApiError } from '../../../shared/lib/http'

export function authErrorMessage(error: unknown) {
  switch (error instanceof ApiError ? error.status : undefined) {
    case 400:
      return 'Check the information you entered and try again.'
    case 401:
      return 'Incorrect email or password.'
    case 403:
      return 'You do not have permission to access this page.'
    case 429:
      return 'Too many requests. Wait a moment and try again.'
    default:
      return 'The account service is temporarily unavailable. Try again later.'
  }
}
