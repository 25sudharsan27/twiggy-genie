import { createHash } from 'crypto';
import { PoolClient } from 'pg';
import { q } from '../database/database';

type Queryable = Pick<PoolClient, 'query'>;
const defaultDb: Queryable = { query: (sql: string, p: any[]) => q(sql, p).then((rows) => ({ rows })) } as any;

/** Cart lines joined with their dish rows. Pass a transaction client to read inside a tx. */
export async function cartRows(userId: number, db: Queryable = defaultDb) {
  const { rows } = await db.query(
    `SELECT ci.dish_id, ci.qty, ci.notes, ci.restaurant_id, d.*
       FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.user_id=$1 ORDER BY ci.added_at`,
    [userId],
  );
  return rows as any[];
}

/** Fingerprint of the cart contents; a confirmation is only valid for the exact cart it priced. */
export const hashCart = (rows: any[]) =>
  createHash('sha256').update(rows.map((r) => `${r.dish_id}:${r.qty}:${r.price}:${r.notes || ''}`).sort().join('|')).digest('hex').slice(0, 16);

export const cartRestaurantId = async (userId: number) =>
  (await q('SELECT restaurant_id FROM cart_items WHERE user_id=$1 LIMIT 1', [userId]))[0]?.restaurant_id as string | undefined;

export const upsertCartItem = (userId: number, dishId: string, restaurantId: string, qty: number, notes: string | null) =>
  q(`INSERT INTO cart_items (user_id,dish_id,restaurant_id,qty,notes) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (user_id,dish_id) DO UPDATE SET qty=LEAST(cart_items.qty+EXCLUDED.qty,20), notes=COALESCE(EXCLUDED.notes,cart_items.notes)`,
    [userId, dishId, restaurantId, qty, notes]);

export const cartItemExists = async (userId: number, dishId: string) =>
  (await q('SELECT 1 FROM cart_items WHERE user_id=$1 AND dish_id=$2', [userId, dishId])).length > 0;

export const setCartItemQty = (userId: number, dishId: string, qty: number, notes?: string) =>
  q('UPDATE cart_items SET qty=$3, notes=COALESCE($4,notes) WHERE user_id=$1 AND dish_id=$2', [userId, dishId, qty, notes ?? null]);

export const deleteCartItem = (userId: number, dishId: string) => q('DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2', [userId, dishId]);

export const emptyCart = (userId: number) => q('DELETE FROM cart_items WHERE user_id=$1', [userId]);
