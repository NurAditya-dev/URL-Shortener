import { Redis } from '@upstash/redis';
import { appOrigin, ipDigest } from './security';

let client: Redis | undefined;
function redis() {
  if (client) return client;
  const url = new URL(process.env.UPSTASH_REDIS_REST_URL || '');
  const local = process.env.VERCEL !== '1' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if ((!local && url.protocol !== 'https:') || !token) throw new Error('Upstash belum dikonfigurasi');
  client = new Redis({ url: url.origin, token, retry: false, enableAutoPipelining: false,
    signal: () => AbortSignal.timeout(1200), cache: 'no-store' });
  return client;
}

const key = (kind: string, id: string) => 'pintas:v1:' + appOrigin() + ':' + kind + ':' + id;
const limitLua = `
  local n = redis.call('INCR', KEYS[1])
  if n == 1 then redis.call('PEXPIRE', KEYS[1], 60000) end
  return {n, redis.call('PTTL', KEYS[1])}
`;
export async function creationLimit(ip: string) {
  const result: unknown = await redis().eval(limitLua, [key('limit', ipDigest(ip, 'limit'))], []);
  if (!Array.isArray(result) || result.length !== 2 || !Number.isInteger(result[0]) ||
      result[0] < 1 || !Number.isInteger(result[1]) || result[1] < 0) throw new Error('Rate limiter unavailable');
  return { allowed: result[0] <= 10, retryAfter: Math.max(1, Math.ceil(result[1] / 1000)),
    remaining: Math.max(0, 10 - result[0]) };
}

export type Mapping = { url: string; until: number };
export const cacheUnavailable = Symbol('cache unavailable');
export async function cachedMapping(code: string) {
  try { return await redis().get<Mapping | 'missing'>(key('url', code)); }
  catch { console.warn('pintas.cache.read_failed'); return cacheUnavailable; }
}
export async function remember(code: string, mapping: Mapping | null) {
  try {
    if (mapping) await redis().set(key('url', code), mapping, { pxat: mapping.until });
    else await redis().set(key('url', code), 'missing', { ex: 60, nx: true });
  } catch { console.warn('pintas.cache.write_failed'); }
}
