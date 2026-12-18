import { config } from 'dotenv';
import { resolve } from 'path';
import { Pool, PoolClient } from 'pg';

config({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')], quiet: true } as any);

export const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgres://localhost:5432/twiggy' });
export const q = async <T = any>(sql: string, p: any[] = []) => (await pool.query(sql, p)).rows as T[];
export const one = async <T = any>(sql: string, p: any[] = []) => (await q<T>(sql, p))[0];

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT, name TEXT NOT NULL,
  diet TEXT NOT NULL DEFAULT 'nonveg', allergens TEXT[] NOT NULL DEFAULT '{}', city TEXT NOT NULL DEFAULT 'Bengaluru',
  budget INT NOT NULL DEFAULT 500, lat DOUBLE PRECISION, lng DOUBLE PRECISION, is_eval BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, area TEXT, cuisines TEXT[] NOT NULL, rating REAL,
  lat DOUBLE PRECISION, lng DOUBLE PRECISION, open_min INT NOT NULL, close_min INT NOT NULL,
  temporarily_closed BOOLEAN DEFAULT false, delivery_fee INT DEFAULT 30, description TEXT, flagged BOOLEAN DEFAULT false);
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY, restaurant_id TEXT REFERENCES restaurants(id) ON DELETE CASCADE, name TEXT NOT NULL,
  description TEXT, category TEXT, price INT NOT NULL, is_veg BOOLEAN NOT NULL, contains_egg BOOLEAN NOT NULL,
  is_jain BOOLEAN NOT NULL, allergens TEXT[] NOT NULL DEFAULT '{}', spice INT DEFAULT 1, prep_min INT DEFAULT 15,
  available BOOLEAN DEFAULT true, flagged BOOLEAN DEFAULT false);
CREATE INDEX IF NOT EXISTS dishes_rest ON dishes(restaurant_id);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INT REFERENCES users(id) ON DELETE CASCADE, dish_id TEXT REFERENCES dishes(id), restaurant_id TEXT NOT NULL,
  qty INT NOT NULL CHECK (qty > 0), notes TEXT, added_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (user_id, dish_id));
CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, cart_hash TEXT NOT NULL, total INT NOT NULL,
  high_value BOOLEAN NOT NULL, address TEXT, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, restaurant_id TEXT REFERENCES restaurants(id),
  items JSONB NOT NULL, subtotal INT, delivery_fee INT, taxes INT, total INT NOT NULL, status TEXT NOT NULL,
  prep_min INT, travel_min INT, eta_min INT, address TEXT, confirmation_id TEXT UNIQUE NOT NULL,
  cancel_reason TEXT, placed_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS order_events (
  id SERIAL PRIMARY KEY, order_id TEXT REFERENCES orders(id) ON DELETE CASCADE, status TEXT NOT NULL, at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS guardrail_log (
  id SERIAL PRIMARY KEY, user_id INT, kind TEXT, detail TEXT, at TIMESTAMPTZ DEFAULT now());
`;

export const migrate = () => pool.query(SCHEMA);
