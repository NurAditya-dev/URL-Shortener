import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export const codePattern = /^[A-Za-z0-9]{1,10}$/;
const isLocal = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
const hostnameKey = (hostname: string) => hostname.toLowerCase().replace(/\.+$/, '');

export function appOrigin() {
  const preview = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL;
  const raw = process.env.APP_ORIGIN || (preview ? 'https://' + preview : '');
  const u = new URL(raw);
  if (u.pathname !== '/' || u.search || u.hash || u.username || u.password ||
      (u.protocol !== 'https:' && !(u.protocol === 'http:' && !process.env.VERCEL && isLocal(u.hostname)))) {
    throw new Error('APP_ORIGIN tidak valid');
  }
  return u.origin;
}

export function ownHosts(requestUrl: string, authority?: string | null): Set<string> {
  const aliases = [
    new URL(appOrigin()).hostname, new URL(requestUrl).hostname, authority,
    process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ...(process.env.APP_ALIAS_HOSTS || '').split(',')
  ];
  return new Set(aliases.map(value => value?.trim()).filter((v): v is string => !!v)
    .map(host => hostnameKey(new URL('https://' + host).hostname)));
}

export function destination(value: unknown, blocked: Set<string>): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//i.test(value) ||
      /[\x00-\x20\x7f\\]/.test(value)) return null;
  try {
    const u = new URL(value);
    if (!u.hostname || u.username || u.password || !['http:', 'https:'].includes(u.protocol) ||
        u.href.length > 2048 || blocked.has(hostnameKey(u.hostname))) return null;
    return u.href;
  } catch { return null; }
}

export function clientIp(headers: Headers): string | null {
  if (process.env.VERCEL !== '1') return isLocal(new URL(appOrigin()).hostname) ? '127.0.0.1' : null;
  const value = (headers.get('x-vercel-forwarded-for') ?? headers.get('x-forwarded-for') ??
    headers.get('x-real-ip'))?.trim();
  if (!value || value.includes('%') || !isIP(value)) return null;
  if (isIP(value) === 4) return value;
  const normalized = new URL('http://[' + value + ']').hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const hi = parseInt(mapped[1], 16), lo = parseInt(mapped[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

export function ipDigest(ip: string, scope: string) {
  const secret = process.env.IP_HASH_SECRET || '';
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw new Error('IP_HASH_SECRET tidak valid');
  return createHmac('sha256', Buffer.from(secret, 'hex')).update(scope + '\0' + ip).digest('hex');
}
