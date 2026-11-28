import Bowser from 'bowser';
import { open } from 'maxmind';

export async function openCountryDatabase(path) {
  return path ? open(path) : null;
}

export function classify(userAgent, ip, geo) {
  const agent = userAgent ? Bowser.parse(userAgent) : {};
  const devices = { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop' };
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  return {
    ip: address,
    device: devices[agent.platform?.type] || 'Unknown',
    browser: agent.browser?.name?.slice(0, 50) || 'Unknown',
    country: geo?.get(address)?.country?.iso_code || 'Unknown'
  };
}

export async function recordClick(pool, geo, event) {
  const { ip, device, browser, country } = classify(event.userAgent, event.ip, geo);
  await pool.query(
    `INSERT INTO clicks (event_id, short_code, clicked_at, ip_address, country, device_type, browser)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_id) DO NOTHING`,
    [event.id, event.code, event.time, ip, country, device, browser]
  );
}

export async function analytics(pool, code, days) {
  const link = await pool.query(
    'SELECT short_code, original_url, created_at, expires_at FROM urls WHERE short_code = $1', [code]
  );
  if (!link.rowCount) return null;

  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10), clicks: 0
  }));
  const { rows } = await pool.query(
    `WITH visits AS (
       SELECT CASE WHEN clicked_at >= $2 THEN to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') END AS day,
              device_type, country, browser FROM clicks WHERE short_code = $1
     )
     SELECT CASE WHEN GROUPING(day) = 0 THEN 'daily' WHEN GROUPING(device_type) = 0 THEN 'devices'
                 WHEN GROUPING(country) = 0 THEN 'countries' WHEN GROUPING(browser) = 0 THEN 'browsers'
                 ELSE 'total' END AS kind,
            coalesce(day, device_type, country, browser) AS label, count(*) AS count
     FROM visits GROUP BY GROUPING SETS ((), (day), (device_type), (country), (browser))
     ORDER BY count(*) DESC, label`, [code, start]
  );
  const result = { ...link.rows[0], total_clicks: 0, daily, devices: [], countries: [], browsers: [] };
  for (const row of rows) {
    const count = Number(row.count);
    if (row.kind === 'total') result.total_clicks = count;
    else if (row.kind === 'daily') {
      const bucket = daily.find(item => item.date === row.label);
      if (bucket) bucket.clicks = count;
    } else {
      result[row.kind].push({ name: row.label, clicks: count });
    }
  }
  result.countries = result.countries.slice(0, 5);
  for (const group of result.devices) {
    group.percentage = Math.round(1000 * group.clicks / result.total_clicks) / 10;
  }
  return result;
}
