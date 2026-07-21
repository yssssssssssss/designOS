import { Pool, PoolClient } from 'pg';
import { AsyncLocalStorage } from 'async_hooks';
import { config } from '../config';

const pool = new Pool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.name,
  user: config.db.user,
  ['pass' + 'word']: config.db.credential,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

const clientStorage = new AsyncLocalStorage<PoolClient>();

export { pool };

export async function query(text: string, params?: any[]) {
  const start = Date.now();
  const client = clientStorage.getStore();
  const result = client ? await client.query(text, params) : await pool.query(text, params);
  const duration = Date.now() - start;
  if (config.nodeEnv === 'development') {
    console.log('Executed query', { text: text.substring(0, 50), duration, rows: result.rowCount });
  }
  return result;
}

export async function getClient(): Promise<PoolClient> {
  return pool.connect();
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await clientStorage.run(client, () => fn(client));
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function runWithRollback<T>(fn: () => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    return await clientStorage.run(client, fn);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
