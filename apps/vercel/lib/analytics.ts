import Bowser from 'bowser';
import { randomUUID } from 'node:crypto';
import { database } from './db';
import { clientIp, ipDigest } from './security';

export async function recordClick(code: string, headers: Headers) {
  const time = new Date();
  const ip = clientIp(headers);
  const hash = ip ? ipDigest(ip, 'click:' + time.toISOString().slice(0, 10)) : null;
  const userAgent = (headers.get('user-agent') || '').slice(0, 1024);
  const agent = userAgent ? Bowser.parse(userAgent) : null;
  const device = { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop' }[agent?.platform.type || ''] || 'Unknown';
  const country = process.env.VERCEL === '1' && headers.get('x-vercel-ip-country');
  await database().query(
    `INSERT INTO pintas_web.clicks (event_id, short_code, clicked_at, ip_hash, country, device_type, browser)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
    [randomUUID(), code, time, hash, country && /^[A-Z]{2}$/.test(country) ? country : 'Unknown',
      device, agent?.browser.name?.slice(0, 50) || 'Unknown']);
}

type Group = { name: string; clicks: number };
type Kind = 'total' | 'daily' | 'devices' | 'countries' | 'browsers';
export async function analytics(code: string, days: number) {
  const db = database();
  const { rows: links } = await db.query(
    'SELECT short_code, original_url, created_at, expires_at FROM pintas_web.urls WHERE short_code=$1', [code]);
  if (!links.length) return null;
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10), clicks: 0
  }));
  const { rows } = await db.query<{ kind: Kind; label: string; count: string }>(
    `WITH visits AS (
       SELECT CASE WHEN clicked_at >= $2 THEN to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') END AS day,
              device_type, country, browser FROM pintas_web.clicks WHERE short_code=$1
     )
     SELECT CASE WHEN GROUPING(day)=0 THEN 'daily' WHEN GROUPING(device_type)=0 THEN 'devices'
            WHEN GROUPING(country)=0 THEN 'countries' WHEN GROUPING(browser)=0 THEN 'browsers' ELSE 'total' END AS kind,
            coalesce(day, device_type, country, browser) AS label, count(*) AS count
     FROM visits GROUP BY GROUPING SETS ((), (day), (device_type), (country), (browser))
     ORDER BY count(*) DESC, label`, [code, start]);
  const groups: Record<'devices' | 'countries' | 'browsers', Group[]> = { devices: [], countries: [], browsers: [] };
  let total = 0;
  for (const row of rows) {
    const clicks = Number(row.count);
    if (row.kind === 'total') total = clicks;
    else if (row.kind === 'daily') {
      const day = daily.find(d => d.date === row.label);
      if (day) day.clicks = clicks;
    } else groups[row.kind].push({ name: row.label, clicks });
  }
  return { ...links[0], daily, total_clicks: total, browsers: groups.browsers, countries: groups.countries.slice(0, 5),
    devices: groups.devices.map(d => ({ ...d, percentage: Math.round(1000 * d.clicks / total) / 10 })) };
}
