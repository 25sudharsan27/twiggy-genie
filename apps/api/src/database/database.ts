import { Pool, PoolClient } from 'pg';
import { env } from '../config/env';
import { SCHEMA } from './schema';

export const pool = new Pool({ connectionString: env.databaseUrl });

export const q = async <T = any>(sql: string, params: any[] = []) => (await pool.query(sql, params)).rows as T[];
export const one = async <T = any>(sql: string, params: any[] = []) => (await q<T>(sql, params))[0];

/** Runs fn inside BEGIN/COMMIT, rolling back on any error. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Idempotent: every statement is CREATE ... IF NOT EXISTS. */
export const migrate = () => pool.query(SCHEMA);
