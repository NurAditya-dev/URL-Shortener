import { internal, json, readJson, unavailable } from '../../../lib/api';
import { appOrigin, clientIp, destination, ownHosts } from '../../../lib/security';
import { creationLimit } from '../../../lib/cache';
import { createLink } from '../../../lib/links';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = (req: Request) => internal(req, 'POST');
export function POST(req: Request) {
  return internal(req, 'POST', async () => {
    const ip = clientIp(req.headers);
    if (!ip) { console.warn('pintas.ip.unavailable'); return unavailable(); }
    const limit = await creationLimit(ip);
    const headers = { 'RateLimit-Limit': '10', 'RateLimit-Remaining': String(limit.remaining) };
    if (!limit.allowed) return json(429, { error: 'Batas 10 permintaan per menit tercapai.' },
      { ...headers, 'Retry-After': String(limit.retryAfter) });
    const data = await readJson(req);
    if (data instanceof Response) return data;
    const url = destination(data.url, ownHosts(req.url, req.headers.get('host')));
    if (!url) return json(400, { error: 'Gunakan URL HTTP(S) eksternal hingga 2.048 karakter tanpa kredensial.' });
    let expires = null;
    if (data.expires_at != null) {
      const value = data.expires_at;
      if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
          !(Date.parse(value) > Date.now())) return json(400, { error: 'Waktu kedaluwarsa tidak valid.' });
      expires = new Date(value);
    }
    const row = await createLink(url, expires);
    return json(201, { ...row, short_url: appOrigin() + '/' + row.short_code }, headers);
  });
}
