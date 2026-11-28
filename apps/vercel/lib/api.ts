import { appOrigin } from './security';

export function json(status: number, data: unknown, headers?: HeadersInit) {
  const h = new Headers(headers);
  h.set('Cache-Control', 'private, no-store');
  return Response.json(data, { status, headers: h });
}
export const unavailable = () => json(503, { error: 'Layanan sementara tidak tersedia.' }, { 'Retry-After': '5' });
export const missing = () => json(404, { error: 'Tautan tidak ditemukan atau sudah kedaluwarsa.' });

export async function internal(req: Request, method: 'GET' | 'POST', run?: () => Promise<Response>) {
  const vary = 'Origin, Sec-Fetch-Site, Access-Control-Request-Method, Access-Control-Request-Headers';
  try {
    const origin = appOrigin();
    const canonical = new URL(origin);
    const source = req.headers.get('origin');
    const site = req.headers.get('sec-fetch-site');
    // Browsers generally omit Origin on same-origin GET and HEAD.
    // Next may reconstruct req.url with an internal hostname. Compare the HTTP
    // authority to the configured host, never use it to derive an allowed origin.
    const authority = req.headers.get('host')?.toLowerCase() ?? new URL(req.url).host;
    const protocol = process.env.VERCEL === '1'
      ? (req.headers.get('x-forwarded-proto') || new URL(req.url).protocol.slice(0, -1))
      : new URL(req.url).protocol.slice(0, -1);
    const sameOriginRead = !source && (req.method === 'GET' || req.method === 'HEAD') &&
      site === 'same-origin' && authority === canonical.host && protocol + ':' === canonical.protocol;
    if ((source !== origin && !sameOriginRead) || site === 'cross-site') {
      return json(403, { error: 'Origin tidak diizinkan.' }, { Vary: vary });
    }
    let response: Response;
    if (req.method === 'OPTIONS') {
      const requested = req.headers.get('access-control-request-method');
      const fields = (req.headers.get('access-control-request-headers') || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
      if (requested !== method || fields.some(name => name !== 'content-type')) {
        return json(403, { error: 'Preflight tidak diizinkan.' }, { Vary: vary });
      }
      response = new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Methods': method + ', OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '300', 'Cache-Control': 'private, no-store'
      } });
    } else {
      try { response = await run!(); }
      catch { console.warn('pintas.api.unavailable'); response = unavailable(); }
    }
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', vary);
    return response;
  } catch {
    console.warn('pintas.origin.invalid');
    return unavailable();
  }
}

// Bound decoded JSON input even when the sender omits Content-Length.
export async function readJson(req: Request): Promise<Record<string, unknown> | Response> {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json(415, { error: 'Gunakan application/json.' });
  }
  const reader = req.body?.getReader();
  const limit = 16384;
  if (!reader) return json(400, { error: 'Body JSON kosong.' });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) { await reader.cancel(); return json(413, { error: 'Body terlalu besar.' }); }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch { return json(400, { error: 'Body JSON tidak valid.' }); }
  finally { reader.releaseLock(); }
}
