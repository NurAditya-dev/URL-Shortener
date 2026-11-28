import { availableParallelism, arch, platform } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

// Exercise the local HTTP service and its real worker. Never follow the redirect.
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 4173);
const requests = 1000;
const concurrency = 16;
const warmup = 32;
const created = await fetch(origin + '/api/shorten', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ url: 'https://example.org/pintas-benchmark', expires_at: new Date(Date.now() + 3600000) })
});
if (created.status !== 201) throw new Error('Gagal membuat URL benchmark: HTTP ' + created.status);
const { short_code: code } = await created.json();
const url = origin + '/' + code;
async function hit() {
  const start = performance.now();
  const res = await fetch(url, { redirect: 'manual' });
  await res.arrayBuffer();
  if (res.status !== 302) throw new Error('Redirect gagal: HTTP ' + res.status);
  return performance.now() - start;
}
for (let i = 0; i < warmup; i++) await hit();
const samples = [];
const started = performance.now();
await Promise.all(Array.from({ length: concurrency }, async (_, lane) => {
  for (let i = lane; i < requests; i += concurrency) samples.push(await hit());
}));
const seconds = (performance.now() - started) / 1000;
samples.sort((a, b) => a - b);
const percentile = p => Number(samples[Math.ceil(samples.length * p) - 1].toFixed(2));
let recorded = 0;
const expected = requests + warmup;
const deadline = Date.now() + 30000;
do {
  const res = await fetch(origin + '/api/analytics/' + code);
  if (!res.ok) throw new Error('Analitik gagal: HTTP ' + res.status);
  recorded = (await res.json()).total_clicks;
  if (recorded === expected) break;
  await delay(250);
} while (Date.now() < deadline);
console.log(JSON.stringify({
  node: process.version, platform: platform() + '/' + arch(), logical_cpus: availableParallelism(),
  requests, concurrency, warmup, requests_per_second: Math.round(requests / seconds),
  latency_ms: { p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) },
  clicks_recorded: recorded, clicks_expected: expected
}, null, 2));
if (recorded !== expected) process.exitCode = 1;
