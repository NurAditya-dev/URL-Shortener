import { waitUntil } from '@vercel/functions';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { missing, unavailable } from '../../lib/api';
import { resolve } from '../../lib/links';
import { codePattern, ownHosts } from '../../lib/security';
import { recordClick } from '../../lib/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ code: string }> };

async function redirect(req: Request, ctx: Context) {
  try {
    const { code } = await ctx.params;
    if (!codePattern.test(code)) return missing();
    const target = await resolve(code, ownHosts(req.url, req.headers.get('host')));
    if (!target) return missing();
    if (req.method === 'GET') {
      waitUntil(nextTurn().then(() => recordClick(code, req.headers))
        .catch(() => console.warn('pintas.analytics.write_failed')));
    }
    return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'private, no-store' } });
  } catch { console.warn('pintas.redirect.unavailable'); return unavailable(); }
}
export const GET = redirect;
export const HEAD = redirect;
