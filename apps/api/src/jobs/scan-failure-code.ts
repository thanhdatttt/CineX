// Only emit recognized diagnostic codes. Driver messages can contain SQL or credentials.
export function scanFailureCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'UNKNOWN';
  const code =
    'code' in error
      ? error.code
      : 'errorCode' in error
        ? error.errorCode
        : null;
  if (typeof code === 'string' && /^P[0-9]{4}$/.test(code)) {
    if (code === 'P2010' && 'meta' in error) {
      const meta = error.meta;
      if (
        meta &&
        typeof meta === 'object' &&
        'code' in meta &&
        typeof meta.code === 'string' &&
        /^[0-9A-Z]{5}$/.test(meta.code)
      ) {
        return code + '/' + meta.code;
      }
    }
    return code;
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT')
    return code;
  return 'UNKNOWN';
}
