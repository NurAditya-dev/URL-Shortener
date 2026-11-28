import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, generateCode, saveLink } from '../src/links.js';
import { classify } from '../src/analytics.js';

test('URL tujuan harus HTTP(S) absolut, tanpa kredensial atau karakter kontrol', () => {
  assert.equal(destination('https://contoh.com/a?b=2#bagian'), 'https://contoh.com/a?b=2#bagian');
  assert.equal(destination('http://EXAMPLE.COM'), 'http://example.com/');
  for (const input of [null, {}, '', '//example.com', 'https://', 'file:///tmp/foo',
    'javascript:void(0)', 'https://user:pass@example.com', 'https://a.test/\nb']) {
    assert.equal(destination(input), null);
  }
});

test('kode tujuh karakter Base62 dan insert diulang setelah konflik unik', async () => {
  assert.match(generateCode(), /^[0-9A-Za-z]{7}$/);
  let calls = 0;
  const db = { query: async (_, args) => ({ rows: ++calls === 1 ? [] : [{ short_code: args[0] }] }) };
  const row = await saveLink(db, 'https://example.org/', null);
  assert.match(row.short_code, /^[0-9A-Za-z]{7}$/);
  assert.equal(calls, 2);
});

test('worker mengenali perangkat, browser, dan negara melalui pembaca lokal', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  const geo = { get(ip) { assert.equal(ip, '192.0.2.2'); return { country: { iso_code: 'ID' } }; } };
  assert.deepEqual(classify(ua, '::ffff:192.0.2.2', geo), { ip: '192.0.2.2', device: 'Mobile', browser: 'Safari', country: 'ID' });
  assert.equal(classify('', '::1', null).country, 'Unknown');
});
