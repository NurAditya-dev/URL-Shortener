import { randomInt } from 'node:crypto';
import { database } from './db';
import { cachedMapping, cacheUnavailable, remember } from './cache';
import { destination } from './security';

type Link = { short_code: string; original_url: string; created_at: Date; expires_at: Date | null };
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const mapping = (link: Link) => ({ url: link.original_url,
  until: Math.min(Date.now() + 86400000, link.expires_at?.getTime() ?? Infinity) });

export async function createLink(url: string, expires: Date | null) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = Array.from({ length: 7 }, () => alphabet[randomInt(62)]).join('');
    const { rows } = await database().query<Link>(
      `INSERT INTO pintas_web.urls (short_code, original_url, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (short_code) DO NOTHING RETURNING short_code, original_url, created_at, expires_at`,
      [code, url, expires]);
    if (rows[0]) {
      await remember(code, mapping(rows[0]));
      return rows[0];
    }
  }
  throw new Error('Code allocation failed');
}

export async function resolve(code: string, blocked: Set<string>) {
  const hit = await cachedMapping(code);
  if (hit === 'missing') return null;
  if (hit && hit !== cacheUnavailable && Number.isFinite(hit.until) && hit.until > Date.now()) {
    const target = destination(hit.url, blocked);
    if (target) return target;
  }
  const { rows } = await database().query<Link>(
    `SELECT short_code, original_url, created_at, expires_at FROM pintas_web.urls
     WHERE short_code = $1 AND (expires_at IS NULL OR expires_at > now())`, [code]);
  if (!rows.length) {
    if (hit !== cacheUnavailable) await remember(code, null);
    return null;
  }
  const target = destination(rows[0].original_url, blocked);
  if (!target) return null;
  const entry = mapping(rows[0]);
  if (hit !== cacheUnavailable) await remember(code, entry);
  return entry.until > Date.now() ? target : null;
}
