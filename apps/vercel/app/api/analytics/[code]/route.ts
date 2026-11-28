import { internal, json, missing } from '../../../../lib/api';
import { analytics } from '../../../../lib/analytics';
import { appOrigin, codePattern } from '../../../../lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = (req: Request) => internal(req, 'GET');
export function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  return internal(req, 'GET', async () => {
    const { code } = await ctx.params;
    if (!codePattern.test(code)) return missing();
    const period = new URL(req.url).searchParams.get('days') ?? '7';
    if (!['7', '30'].includes(period)) return json(400, { error: 'Pilih periode 7 atau 30 hari.' });
    const data = await analytics(code, Number(period));
    return data ? json(200, { ...data, short_url: appOrigin() + '/' + code }) : missing();
  });
}
