import pg from 'pg';
import Redis from 'ioredis';

export const port = Number(process.env.PORT || 4173);
export const publicOrigin = new URL(process.env.PUBLIC_BASE_URL || 'http://localhost:' + port).origin;
export const cacheUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
export const queueUrl = process.env.QUEUE_REDIS_URL || cacheUrl;
export const queueName = process.env.CLICK_QUEUE_NAME || 'pintas-clicks';
export const trustProxy = process.env.TRUST_PROXY
  ? process.env.TRUST_PROXY.split(',').map(value => value.trim()).filter(Boolean)
  : false;

export function createPool() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://pintas:pintas@127.0.0.1:5432/pintas',
    max: 12,
    connectionTimeoutMillis: 3000,
    statement_timeout: 15000
  });
  pool.on('error', error => console.error('PostgreSQL pool:', error.message));
  return pool;
}

export function connectRedis(url, worker = false) {
  const options = worker
    ? { maxRetriesPerRequest: null }
    : { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 350 };
  const client = new Redis(url, options);
  client.on('error', error => console.error('Redis:', error.message));
  return client;
}
