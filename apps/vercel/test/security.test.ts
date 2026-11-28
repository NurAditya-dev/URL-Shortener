import assert from 'node:assert/strict';
import test from 'node:test';
import { appOrigin, clientIp, destination, ipDigest, ownHosts } from '../lib/security';
import { internal, json, readJson } from '../lib/api';

// Each Node test file runs in an isolated process.
process.env.APP_ORIGIN = 'https://pintas.example';
process.env.APP_ALIAS_HOSTS = 'go.example,www.pintas.example';
process.env.VERCEL = '1';
process.env.VERCEL_URL = 'pintas-preview.example';
process.env.IP_HASH_SECRET = 'ab'.repeat(32);
const origin = appOrigin();

test('normalisasi URL, batas panjang sebelum/sesudah encoding, domain sendiri dan alias', () => {
  const blocked = ownHosts('https://pintas-current.example/api/shorten', 'go.current.example:8443');
  assert.equal(destination('https://EXAMPLE.org/a?b=1#c', blocked), 'https://example.org/a?b=1#c');
  const prefix = 'http://example.org/';
  assert.equal(destination(prefix.padEnd(2048, 'a'), blocked)?.length, 2048);
  for (const value of [null, {}, 'data:,x', 'file:///example', 'javascript:void(0)', '//example.org',
    'https://u:p@example.org', prefix.padEnd(2049, 'a'), prefix + 'é'.repeat(400),
    'https://GO.EXAMPLE.:444/', origin, 'http://www.pintas.example:80', 'https://pintas-current.example',
    'https://pintas-preview.example', 'https://go.current.example', 'https://example.org/\n']) {
    assert.equal(destination(value, blocked), null);
  }
});

test('IP tunggal dari ingress Vercel; alamat setara memakai bucket dan HMAC yang sama', () => {
  const ip = (s: string) => clientIp(new Headers({ 'x-forwarded-for': s }));
  assert.equal(ip('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(ip('2001:0db8::01'), '2001:db8::1');
  assert.equal(ip('192.0.2.1, 192.0.2.2'), null);
  assert.equal(clientIp(new Headers()), null);
  assert.equal(clientIp(new Headers({ 'x-vercel-forwarded-for': '192.0.2.2', 'x-forwarded-for': '192.0.2.1' })), '192.0.2.2');
  assert.equal(ipDigest('192.0.2.1', 'limit').length, 64);
  assert.notEqual(ipDigest('192.0.2.1', 'limit'), ipDigest('192.0.2.1', 'click:2026-01-01'));
  assert.notEqual(ipDigest('192.0.2.1', 'click:2026-01-02'), ipDigest('192.0.2.1', 'click:2026-01-01'));
  delete process.env.VERCEL;
  try { assert.equal(ip('192.0.2.1'), null); }
  finally { process.env.VERCEL = '1'; }
});

test('guard origin berjalan sebelum handler; GET browser dan preflight kanonis diterima', async () => {
  let calls = 0;
  async function invoke(method: 'POST' | 'GET' | 'OPTIONS', headers: Record<string, string>) {
    const req = new Request(origin + '/api/test', { method, headers });
    return internal(req, method === 'GET' ? 'GET' : 'POST', async () => { calls++; return json(200, {}); });
  }
  for (const source of ['', 'null', 'https://elsewhere.example']) {
    const r = await invoke('POST', source ? { origin: source } : {});
    assert.equal(r.status, 403);
    assert.equal(r.headers.has('access-control-allow-origin'), false);
  }
  assert.equal(calls, 0);
  assert.equal((await invoke('GET', { 'sec-fetch-site': 'same-origin' })).status, 200);
  assert.equal((await invoke('GET', { 'sec-fetch-site': 'same-origin', host: 'elsewhere.example' })).status, 403);
  assert.equal((await invoke('GET', {})).status, 403);
  assert.equal((await invoke('OPTIONS', { origin, 'access-control-request-method': 'DELETE' })).status, 403);
  const allowed = await invoke('OPTIONS', { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'Content-Type' });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  assert.equal((await invoke('POST', { origin })).status, 200);
});

test('validasi media type, struktur JSON dan batas ukuran stream', async () => {
  for (const [body, type, status] of [['{}', 'text/plain', 415], ['[]', 'application/json', 400],
    ['{', 'application/json', 400], ['x'.repeat(16385), 'application/json', 413]] as const) {
    const r = await readJson(new Request(origin, { method: 'POST', headers: { 'Content-Type': type }, body }));
    assert.ok(r instanceof Response);
    assert.equal(r.status, status);
  }
});
