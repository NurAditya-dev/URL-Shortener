import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import Redis from 'ioredis';
import { Queue } from 'bullmq';

async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await delay(80);
  }
  assert.fail('Timed out waiting for the service');
}

test('redirect, antrean, analitik dan rate limiter dengan PostgreSQL serta Redis', { timeout: 45000 }, async t => {
  const scope = 'pintas_test_' + randomUUID().replaceAll('-', '');
  const base = new URL(process.env.DATABASE_URL || 'postgres://pintas:pintas@127.0.0.1:5432/pintas');
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  const admin = new pg.Pool({ connectionString: base.href, connectionTimeoutMillis: 3000 });
  t.after(() => admin.end());
  await admin.query('CREATE SCHEMA ' + scope);
  base.searchParams.set('options', '-c search_path=' + scope);
  process.env.DATABASE_URL = base.href;
  process.env.CLICK_QUEUE_NAME = scope;
  process.env.QUEUE_REDIS_URL = redisUrl;
  delete process.env.TRUST_PROXY;
  const { createPool } = await import('../src/config.js');
  const { buildApp } = await import('../src/app.js');
  const { createPublisher } = await import('../src/queue.js');
  const { recordClick } = await import('../src/analytics.js');
  const pool = createPool();
  const prefix = scope + ':';
  const redis = new Redis(redisUrl, { keyPrefix: prefix, maxRetriesPerRequest: 1 });
  const jobs = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  const queue = new Queue(scope, { connection: jobs });
  const publisher = createPublisher(console);
  let worker;
  let app;
  // The generated schema, Redis prefix and queue belong exclusively to this test run.
  t.after(async () => {
    if (worker && worker.exitCode === null && !worker.signalCode) {
      const exit = once(worker, 'exit');
      worker.kill();
      await exit;
    }
    await app?.close();
    await publisher.close();
    await queue.obliterate({ force: true });
    await queue.close();
    let cursor = '0';
    do {
      const [next, keys] = await jobs.scan(cursor, 'MATCH', prefix + '*', 'COUNT', 100);
      if (keys.length) await jobs.del(...keys);
      cursor = next;
    } while (cursor !== '0');
    jobs.disconnect();
    redis.disconnect();
    await pool.query('DROP SCHEMA ' + scope + ' CASCADE');
    await pool.end();
  });
  await pool.query(await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8'));
  await Promise.all([redis.ping(), jobs.ping()]);
  let lookups = 0;
  const observed = { query(sql, values) {
    if (sql.includes('SELECT original_url, short_code, expires_at')) lookups++;
    return pool.query(sql, values);
  } };
  app = await buildApp({ pool: observed, cache: redis, publisher, logger: false });
  const post = (url, extra = {}, remoteAddress = '127.0.0.1') => app.inject({
    method: 'POST', url: '/api/shorten', payload: { url, ...extra }, remoteAddress,
    headers: { 'x-forwarded-for': '192.0.2.123' }
  });
  const target = 'https://example.org/artikel?bagian=1#awal';
  const r = await post(target);
  assert.equal(r.statusCode, 201, r.body);
  const { short_code: code, short_url: shortUrl } = r.json();
  assert.equal(new URL(shortUrl).pathname, '/' + code);
  const path = '/' + code;
  assert.equal((await redis.ttl('url:' + code)) > 86000, true);
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  const hit = await app.inject({ url: path, headers: { 'user-agent': ua } });
  assert.equal(hit.statusCode, 302);
  assert.equal(hit.headers.location, target);
  assert.equal(lookups, 0);
  await redis.del('url:' + code);
  const cold = await app.inject({ method: 'HEAD', url: path });
  assert.equal(cold.statusCode, 302);
  assert.equal(lookups, 1);
  assert.equal(await redis.get('url:' + code), target);
  for (let i = 0; i < 2; i++) assert.equal((await app.inject('/noSuch123')).statusCode, 404);
  assert.equal(lookups, 2);
  assert.ok(await redis.ttl('url:noSuch123') <= 60);
  const endpoint = '/api/analytics/' + code;
  assert.equal((await app.inject(endpoint)).json().total_clicks, 0);
  await until(async () => await queue.getWaitingCount() === 1);
  worker = spawn(process.execPath, [fileURLToPath(new URL('../src/worker.js', import.meta.url))], {
    env: { ...process.env, GEOIP_DB_PATH: '' }, stdio: 'ignore', windowsHide: true
  });
  await until(async () => (await app.inject(endpoint)).json().total_clicks === 1);
  const data = (await app.inject(endpoint + '?days=30')).json();
  assert.equal(data.daily.length, 30);
  assert.equal(data.daily.reduce((sum, d) => sum + d.clicks, 0), 1);
  assert.deepEqual(data.devices, [{ name: 'Mobile', clicks: 1, percentage: 100 }]);
  assert.equal(data.countries[0].name, 'Unknown');
  assert.equal(data.browsers[0].name, 'Safari');
  const old = { id: randomUUID(), ip: '::1', code, time: '2020-01-01T00:00:00Z', userAgent: '' };
  await Promise.all([recordClick(pool, null, old), recordClick(pool, null, old)]);
  const report = (await app.inject(endpoint)).json();
  assert.equal(report.total_clicks, 2);
  assert.equal(report.daily.length, 7);
  assert.equal(report.daily.reduce((sum, d) => sum + d.clicks, 0), 1);
  assert.equal((await app.inject(endpoint + '?days=0')).statusCode, 400);
  assert.equal((await app.inject('/api/analytics/noSuch123')).statusCode, 404);
  assert.equal((await post('javascript:void(0)')).statusCode, 400);
  assert.equal((await post(target, { expires_at: '2000-01-01T00:00:00Z' })).statusCode, 400);
  const expiring = await post(target, { expires_at: new Date(Date.now() + 1300).toISOString() });
  assert.equal(expiring.statusCode, 201);
  const expCode = expiring.json().short_code;
  assert.ok(await redis.pttl('url:' + expCode) <= 1300);
  await delay(1450);
  assert.equal((await app.inject('/' + expCode)).statusCode, 404);
  const ip = '198.51.100.9';
  const batch = await Promise.all(Array.from({ length: 16 }, () => post(target, {}, ip)));
  assert.equal(batch.filter(response => response.statusCode === 201).length, 10);
  assert.equal(batch.filter(response => response.statusCode === 429).length, 6);
  assert.ok(Number(batch.find(response => response.statusCode === 429).headers['retry-after']) > 0);
  assert.equal(await redis.get('ratelimit:' + ip), '16');
  assert.equal(await redis.exists('ratelimit:192.0.2.123'), 0);
  await redis.pexpire('ratelimit:' + ip, 10);
  await delay(25);
  assert.equal((await post(target, {}, ip)).statusCode, 201);
});
