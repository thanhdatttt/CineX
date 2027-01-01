import { ApiError } from '../../../shared/lib/http'

export function authErrorMessage(error: unknown) {
  switch (error instanceof ApiError ? error.status : undefined) {
    case 400:
      return 'Kiểm tra thông tin đã nhập rồi thử lại.'
    case 401:
      return 'Email hoặc mật khẩu không chính xác.'
    case 403:
      return 'Bạn không có quyền truy cập trang này.'
    case 429:
      return 'Có quá nhiều yêu cầu. Vui lòng đợi một lúc rồi thử lại.'
    default:
      return 'Dịch vụ tài khoản tạm thời không khả dụng. Vui lòng thử lại sau.'
  }
}
