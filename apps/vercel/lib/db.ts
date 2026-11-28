import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';

let pool: Pool | undefined;
export function database() {
  if (pool) return pool;
  const url = new URL(process.env.DATABASE_URL || '');
  const local = process.env.VERCEL !== '1' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL tidak valid');
  // pg parses SSL URL options after the supplied ssl object. Set TLS explicitly.
  for (const key of [...url.searchParams.keys()]) {
    if (/^ssl/i.test(key)) url.searchParams.delete(key);
  }
  pool = new Pool({
    connectionString: url.href,
    ssl: local ? false : { rejectUnauthorized: true, ca: process.env.DATABASE_CA_PEM?.replace(/\\n/g, '\n') },
    max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 3000, query_timeout: 5000
  });
  pool.on('error', () => console.warn('pintas.db.connection'));
  if (process.env.VERCEL === '1') attachDatabasePool(pool);
  return pool;
}
