import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2]).origin;
const request = (path, init = {}) => fetch(origin + path, {
  ...init, headers: { Origin: origin, ...init.headers }, redirect: 'manual', signal: AbortSignal.timeout(10000)
});
const home = await request('/');
assert.equal(home.status, 200, 'Buka origin kanonis dan periksa Deployment Protection.');
assert.equal(home.headers.get('x-frame-options'), 'DENY');
assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
assert.equal(home.headers.get('referrer-policy'), 'no-referrer');
assert.match(home.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
assert.match(home.headers.get('strict-transport-security') || '', /max-age=[1-9]/);
assert.match(await home.text(), /Pintas/);
const preflight = await request('/api/shorten', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } });
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
const target = 'https://example.org/';
const created = await request('/api/shorten', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: target, expires_at: new Date(Date.now() + 600000).toISOString() }) });
assert.equal(created.status, 201, 'Periksa origin, limiter, grants, dan kredensial server.');
const link = await created.json();
assert.equal(link.short_url, origin + '/' + link.short_code);
for (const method of ['HEAD', 'GET']) {
  const r = await request('/' + link.short_code, { method });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), target);
  assert.match(r.headers.get('cache-control') || '', /no-store/);
}
const reportPath = '/api/analytics/' + link.short_code;
const forbidden = await request(reportPath, { headers: { Origin: 'https://other.example' } });
assert.equal(forbidden.status, 403);
assert.equal(forbidden.headers.has('access-control-allow-origin'), false);
for (let attempt = 0; attempt < 15; attempt++) {
  const r = await request(reportPath);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.daily.length, 7);
  assert.doesNotMatch(JSON.stringify(data), /"ip_(?:address|hash)"\s*:/);
  if (data.total_clicks === 1) { console.log('OK: header, CORS, pembuatan, redirect, dan satu klik asinkron.'); break; }
  if (attempt === 14) throw new Error('Satu klik belum terkonfirmasi. Periksa log analitik.');
  await delay(500);
}
