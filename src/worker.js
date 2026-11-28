import { Worker } from 'bullmq';
import { connectRedis, createPool, queueName, queueUrl } from './config.js';
import { openCountryDatabase, recordClick } from './analytics.js';

const geo = await openCountryDatabase(process.env.GEOIP_DB_PATH);
const pool = createPool();
const connection = connectRedis(queueUrl, true);
const worker = new Worker(queueName, job => recordClick(pool, geo, job.data), {
  connection, concurrency: 12
});
worker.on('ready', () => console.log('Worker klik siap.'));
worker.on('failed', (job, err) => console.error('Click job failed:', job?.id, err.message));
worker.on('error', err => console.error('Worker error:', err.message));

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await worker.close();
  connection.disconnect();
  await pool.end();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
