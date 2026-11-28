import { randomInt } from 'node:crypto';

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const validCode = /^[0-9A-Za-z]{1,10}$/;
const day = 86400000;

export function generateCode() {
  return Array.from({ length: 7 }, () => alphabet[randomInt(62)]).join('');
}

export function destination(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\x00-\x20\x7f\\]/.test(value) || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export async function saveLink(pool, original, expires) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { rows } = await pool.query(
      `INSERT INTO urls (short_code, original_url, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (short_code) DO NOTHING RETURNING short_code, original_url, created_at, expires_at`,
      [generateCode(), original, expires]
    );
    if (rows.length) return rows[0];
  }
  throw new Error('Short code allocation exhausted');
}

export async function cacheLink(cache, link) {
  const deadline = Math.min(Date.now() + day, link.expires_at?.getTime() ?? Infinity);
  await cache.set('url:' + link.short_code, link.original_url, 'PXAT', deadline);
}

export async function resolveLink(cache, pool, code, log) {
  const key = 'url:' + code;
  try {
    const value = await cache.get(key);
    if (value !== null) return value || null;
  } catch (error) {
    log.warn({ err: error }, 'URL cache read failed');
  }
  const { rows } = await pool.query(
    `SELECT original_url, short_code, expires_at FROM urls WHERE short_code = $1
     AND (expires_at IS NULL OR expires_at > now())`, [code]
  );
  const link = rows[0];
  try {
    if (link) await cacheLink(cache, link);
    else await cache.set(key, '', 'EX', 60, 'NX');
  } catch (error) {
    log.warn({ err: error }, 'URL cache write failed');
  }
  if (link?.expires_at && link.expires_at.getTime() <= Date.now()) return null;
  return link?.original_url ?? null;
}

// Count and install the first TTL in one Redis command, including under concurrency.
export const limitScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
  return {count, redis.call('TTL', KEYS[1])}
`;
