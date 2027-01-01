const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  currencyDisplay: 'code',
})

export function formatVnd(amountMinor: number) {
  return vnd.format(amountMinor)
}
