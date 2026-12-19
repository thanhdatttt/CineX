const redisTime = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
`;

// ARGV holds one request ID followed by limit/window pairs. A login has one
// extra key for its cooldown, checked in the same atomic decision.
export const consumeQuota =
  redisTime +
  `
local quotas = (#ARGV - 1) / 2
local retryMs = 0
if #KEYS > quotas then
  retryMs = math.max(0, (tonumber(redis.call('HGET', KEYS[#KEYS], 'until')) or 0) - now)
end

for i = 1, quotas do
  local limit = tonumber(ARGV[i * 2])
  local window = tonumber(ARGV[i * 2 + 1])
  local key = KEYS[i]
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
  local count = redis.call('ZCARD', key)
  if count >= limit then
    local oldest = redis.call('ZRANGE', key, count - limit, count - limit, 'WITHSCORES')
    retryMs = math.max(retryMs, tonumber(oldest[2]) + window - now)
  end
end

if retryMs > 0 then return retryMs end
for i = 1, quotas do
  redis.call('ZADD', KEYS[i], now, ARGV[1])
  redis.call('PEXPIRE', KEYS[i], tonumber(ARGV[i * 2 + 1]))
end
return 0
`;

// Count completed authentication failures, not malformed input or requests
// blocked before login. Ignore failures still in flight during a cooldown.
export const recordLogin =
  redisTime +
  `
local failures = KEYS[1]
local cooldown = KEYS[2]
if ARGV[1] == 'success' then
  redis.call('DEL', failures, cooldown)
  return
end

local window = tonumber(ARGV[4])
local lockedUntil = tonumber(redis.call('HGET', cooldown, 'until')) or 0
if lockedUntil > now then return end

redis.call('ZREMRANGEBYSCORE', failures, '-inf', now - window)
redis.call('ZADD', failures, now, ARGV[2])
redis.call('PEXPIRE', failures, window)
if redis.call('ZCARD', failures) < tonumber(ARGV[3]) then
  redis.call('PEXPIRE', cooldown, window)
  return
end

local level = math.min((tonumber(redis.call('HGET', cooldown, 'level')) or 0) + 1, #ARGV - 4)
local duration = tonumber(ARGV[4 + level])
redis.call('HSET', cooldown, 'level', level, 'until', now + duration)
redis.call('PEXPIRE', cooldown, duration + window)
redis.call('DEL', failures)
`;
