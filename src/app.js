import Fastify, { LogController } from 'fastify';
import serveStatic from '@fastify/static';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { publicOrigin, trustProxy } from './config.js';
import { analytics } from './analytics.js';
import { cacheLink, destination, limitScript, resolveLink, saveLink, validCode } from './links.js';

export async function buildApp({ pool, cache, publisher, logger = true }) {
  const app = Fastify({ logger, trustProxy, bodyLimit: 16384, exposeHeadRoutes: false,
    logController: new LogController({ disableRequestLogging: true }) });
  const home = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  await app.register(serveStatic, {
    root: fileURLToPath(new URL('../public/assets/', import.meta.url)), prefix: '/assets/'
  });
  app.get('/', async (_, reply) => reply.type('text/html; charset=utf-8').send(home));

  const missing = reply => reply.code(404).send({ error: 'Tautan tidak ditemukan atau sudah kedaluwarsa.' });
  const withShortUrl = row => ({ ...row, short_url: publicOrigin + '/' + row.short_code });
  app.setErrorHandler((err, req, reply) => {
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: 'Permintaan tidak valid. Periksa format data.' });
    }
    req.log.error({ err }, 'Request failed');
    return reply.code(503).send({ error: 'Layanan sedang tidak tersedia. Coba lagi sebentar.' });
  });

  async function rateLimit(req, reply) {
    const [count, ttl] = await cache.eval(limitScript, 1, 'ratelimit:' + req.ip);
    reply.header('RateLimit-Limit', '10').header('RateLimit-Remaining', Math.max(0, 10 - count));
    if (count > 10) {
      return reply.header('Retry-After', Math.max(1, ttl)).code(429).send({ error: 'Batas 10 permintaan per menit tercapai.' });
    }
  }
  app.post('/api/shorten', { onRequest: rateLimit }, async (req, reply) => {
    const original = destination(req.body?.url);
    if (!original) return reply.code(400).send({ error: 'Masukkan URL lengkap dengan https:// atau http://.' });
    let expires = null;
    if (req.body.expires_at != null) {
      const value = req.body.expires_at;
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !(Date.parse(value) > Date.now())) {
        return reply.code(400).send({ error: 'Gunakan waktu kedaluwarsa di masa depan beserta zona waktunya.' });
      }
      expires = new Date(value);
    }
    const link = await saveLink(pool, original, expires);
    try { await cacheLink(cache, link); }
    catch (err) { req.log.warn({ err }, 'Created link cache write failed'); }
    return reply.code(201).send(withShortUrl(link));
  });

  app.get('/api/analytics/:code', async (req, reply) => {
    if (!validCode.test(req.params.code)) return missing(reply);
    const days = Number(req.query.days ?? 7);
    if (![7, 30].includes(days)) return reply.code(400).send({ error: 'Pilih periode 7 atau 30 hari.' });
    const report = await analytics(pool, req.params.code, days);
    return report ? reply.header('Cache-Control', 'no-store').send(withShortUrl(report)) : missing(reply);
  });

  app.route({ method: ['GET', 'HEAD'], url: '/:code', async handler(req, reply) {
    const code = req.params.code;
    reply.header('Cache-Control', 'no-store');
    if (!validCode.test(code)) return missing(reply);
    const target = await resolveLink(cache, pool, code, req.log);
    if (!target) return missing(reply);
    if (req.method === 'GET') {
      publisher.track({ id: randomUUID(), code, ip: req.ip, time: new Date().toISOString(),
        userAgent: (req.headers['user-agent'] || '').slice(0, 1024) });
    }
    return reply.code(302).header('Location', target).send();
  } });
  return app;
}
