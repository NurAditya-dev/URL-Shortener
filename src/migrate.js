import { readFile } from 'node:fs/promises';
import { createPool } from './config.js';

const pool = createPool();
try {
  const sql = await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8');
  await pool.query('BEGIN; SELECT pg_advisory_xact_lock(67844321); ' + sql + ' COMMIT;');
  console.log('Skema Pintas siap.');
} finally {
  await pool.end();
}
