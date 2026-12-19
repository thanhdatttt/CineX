const defaults = {
  LOGIN: '5/60',
  REGISTER: '3/3600',
  REFRESH: '20/60',
  LOGOUT: '20/60',
  RESERVATION_USER: '5/60,20/3600',
  RESERVATION_IP: '30/60,120/3600',
  RELEASE: '20/60',
  BOOKING: '20/60',
  PAYMENT: '5/60',
  CANCELLATION: '5/60',
  TICKET: '30/60',
  CATALOGUE: '60/60',
  WEBHOOK: '120/60',
} as const;

type QuotaName = keyof typeof defaults;
export type RateLimitPolicy =
  Exclude<QuotaName, 'RESERVATION_USER' | 'RESERVATION_IP'> | 'RESERVATION';

export function loadRateLimits(env: NodeJS.ProcessEnv = process.env) {
  const readWindows = (name: string, fallback: string, count: number) => {
    const windows = (env[name]?.trim() || fallback).split(',');
    if (windows.length !== count)
      throw new Error(`${name} needs ${count} window(s).`);
    return windows.map((entry) => {
      if (!/^[1-9]\d{0,4}\/[1-9]\d{0,4}$/.test(entry.trim())) {
        throw new Error(`${name} must use positive limit/seconds pairs.`);
      }
      const [limit, seconds] = entry.split('/').map(Number);
      return { limit, windowMs: seconds * 1000 };
    });
  };

  const quotas = {} as Record<QuotaName, ReturnType<typeof readWindows>>;
  for (const name of Object.keys(defaults) as QuotaName[]) {
    quotas[name] = readWindows(
      `RATE_LIMIT_${name}`,
      defaults[name],
      defaults[name].split(',').length,
    );
  }
  const [failures] = readWindows('RATE_LIMIT_LOGIN_FAILURES', '5/900', 1);
  const cooldown = (
    env.RATE_LIMIT_LOGIN_COOLDOWN_SECONDS?.trim() || '60,300,900'
  ).split(',');
  const durationsMs = cooldown.map((entry) => {
    if (!/^[1-9]\d{0,4}$/.test(entry.trim())) {
      throw new Error(
        'RATE_LIMIT_LOGIN_COOLDOWN_SECONDS must use positive seconds.',
      );
    }
    return Number(entry) * 1000;
  });
  if (
    durationsMs.length !== 3 ||
    durationsMs.some((value, i) => i > 0 && value <= durationsMs[i - 1])
  ) {
    throw new Error(
      'RATE_LIMIT_LOGIN_COOLDOWN_SECONDS needs three increasing durations.',
    );
  }

  return { quotas, failures, durationsMs };
}
