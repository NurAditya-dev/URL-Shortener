import { buildApp } from './app.js';
import { cacheUrl, connectRedis, createPool, port } from './config.js';
import { createPublisher } from './queue.js';

const pool = createPool();
const cache = connectRedis(cacheUrl);
const publisher = createPublisher(console);
const app = await buildApp({ pool, cache, publisher });
app.addHook('onClose', async () => {
  await publisher.close();
  cache.disconnect();
  await pool.end();
});
await app.listen({ port, host: process.env.HOST || '127.0.0.1' });
process.once('SIGTERM', () => app.close());
process.once('SIGINT', () => app.close());
