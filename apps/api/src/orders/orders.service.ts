import { randomBytes } from 'crypto';
import { ToolError } from '../common/errors';
import { User } from '../common/types';
import { one, q, tx } from '../database/database';
import { cartRows } from '../cart/cart.repository';
import { CONFIRMATION_TTL_SEC, HIGH_VALUE_THRESHOLD, dietLabel } from '../guardrails';
import { CANCELLABLE, STAGES, TERMINAL } from './order-status';
import { priceCart } from './pricing';
import { simMinutesSince } from './simulator';

const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`;

/** Prices the cart and issues a single-use confirmation_id (5 min) bound to this user and this exact cart. */
export async function previewOrder(u: User, a: { address?: string }) {
  const rows = await cartRows(u.id);
  const p = await priceCart(u, rows);
  const confirmationId = newId('cnf');
  const highValue = p.total > HIGH_VALUE_THRESHOLD;
  const expires = new Date(Date.now() + CONFIRMATION_TTL_SEC * 1000);
  await q('INSERT INTO confirmations (id,user_id,cart_hash,total,high_value,address,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [confirmationId, u.id, p.hash, p.total, highValue, a.address || 'Saved home address', expires]);

  const warnings: string[] = [];
  if (p.total > u.budget) warnings.push(`Total ₹${p.total} is over the user's budget of ₹${u.budget}.`);
  if (highValue) warnings.push(`High-value order (over ₹${HIGH_VALUE_THRESHOLD}): ask the user to confirm a second time, then call place_order with high_value_ack=true.`);

  return {
    confirmation_id: confirmationId, expires_at: expires.toISOString(), expires_in_seconds: CONFIRMATION_TTL_SEC,
    restaurant: { restaurant_id: p.restaurant.id, name: p.restaurant.name },
    items: rows.map((x) => ({ dish_id: x.dish_id, name: x.name, qty: x.qty, price: x.price, line_total: x.price * x.qty, notes: x.notes || undefined })),
    subtotal: p.subtotal, delivery_fee: p.deliveryFee, taxes: p.taxes, total: p.total, eta_minutes: p.eta,
    requires_high_value_ack: highValue, warnings,
    next_step: 'Show this summary and ask the user for an explicit "yes". Only then call place_order with this confirmation_id.',
  };
}

/** Places the order atomically. The confirmation must exist, belong to the user, be unused, unexpired and match the cart. */
export async function placeOrder(u: User, a: { confirmation_id: string; high_value_ack?: boolean }) {
  if (!a.confirmation_id) throw new ToolError('CONFIRMATION_REQUIRED', "Call preview_order first and get the user's explicit yes.");
  return tx(async (c) => {
    const cf = (await c.query('SELECT * FROM confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE', [a.confirmation_id, u.id])).rows[0];
    if (!cf) throw new ToolError('INVALID_CONFIRMATION', 'Unknown confirmation_id. Call preview_order to get a new one.');
    if (cf.used_at) throw new ToolError('CONFIRMATION_USED', 'This confirmation_id was already used. Each confirmation places one order.');
    if (new Date(cf.expires_at) < new Date()) throw new ToolError('CONFIRMATION_EXPIRED', 'This confirmation_id has expired (5 min). Call preview_order again and re-confirm with the user.');

    const rows = await cartRows(u.id, c);
    const p = await priceCart(u, rows);
    if (p.hash !== cf.cart_hash) throw new ToolError('CART_CHANGED', 'The cart changed after the preview. Call preview_order again and re-confirm.');
    if (cf.high_value && !a.high_value_ack)
      throw new ToolError('HIGH_VALUE_ACK_REQUIRED', `Total ₹${cf.total} is over ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm again, then retry with high_value_ack=true.`);

    const used = await c.query('UPDATE confirmations SET used_at=now() WHERE id=$1 AND used_at IS NULL', [cf.id]);
    if (used.rowCount !== 1) throw new ToolError('CONFIRMATION_USED', 'This confirmation_id was already used.');

    const orderId = newId('ord');
    const items = rows.map((x) => ({ dish_id: x.dish_id, name: x.name, qty: x.qty, price: x.price, notes: x.notes || undefined, diet: dietLabel(x), allergens: x.allergens }));
    await c.query(
      `INSERT INTO orders (id,user_id,restaurant_id,items,subtotal,delivery_fee,taxes,total,status,prep_min,travel_min,eta_min,address,confirmation_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PLACED',$9,$10,$11,$12,$13)`,
      [orderId, u.id, p.restaurant.id, JSON.stringify(items), p.subtotal, p.deliveryFee, p.taxes, p.total, p.prep, p.travel, p.eta, cf.address, cf.id]);
    await c.query(`INSERT INTO order_events (order_id,status) VALUES ($1,'PLACED')`, [orderId]);
    await c.query('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
    return { order_id: orderId, status: 'PLACED', restaurant: p.restaurant.name, items, total: p.total, eta_minutes: p.eta, message: 'Order placed. Use track_order to follow it.' };
  });
}

const ORDER_WITH_RESTAURANT = 'SELECT o.*, r.name rname FROM orders o JOIN restaurants r ON r.id=o.restaurant_id';

/** Status, timeline and remaining ETA for an order (latest one if no id). */
export async function trackOrder(u: User, a: { order_id?: string }) {
  const o = a.order_id
    ? await one(`${ORDER_WITH_RESTAURANT} WHERE o.id=$1 AND o.user_id=$2`, [a.order_id, u.id])
    : await one(`${ORDER_WITH_RESTAURANT} WHERE o.user_id=$1 ORDER BY placed_at DESC LIMIT 1`, [u.id]);
  if (!o) throw new ToolError('NOT_FOUND', a.order_id ? `Order ${a.order_id} not found.` : 'No orders yet.');
  const timeline = await q('SELECT status, at FROM order_events WHERE order_id=$1 ORDER BY id', [o.id]);
  const remaining = TERMINAL.includes(o.status) ? 0 : Math.max(1, Math.round(o.eta_min - simMinutesSince(o.placed_at)));
  return {
    order_id: o.id, restaurant: o.rname, status: o.status, items: o.items, total: o.total, placed_at: o.placed_at,
    eta_minutes: o.eta_min, eta_remaining_minutes: remaining, timeline, can_cancel: CANCELLABLE.includes(o.status),
    cancel_reason: o.cancel_reason || undefined, stages: STAGES,
  };
}

export async function cancelOrder(u: User, a: { order_id: string; reason?: string }) {
  return tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [a.order_id, u.id])).rows[0];
    if (!o) throw new ToolError('NOT_FOUND', `Order ${a.order_id} not found.`);
    if (o.status === 'CANCELLED') throw new ToolError('ALREADY_CANCELLED', 'Order is already cancelled.');
    if (!CANCELLABLE.includes(o.status)) throw new ToolError('CANNOT_CANCEL', `Order is ${o.status}; it can no longer be cancelled.`);
    await c.query(`UPDATE orders SET status='CANCELLED', cancel_reason=$2, updated_at=now() WHERE id=$1`, [o.id, a.reason || 'Cancelled by user']);
    await c.query(`INSERT INTO order_events (order_id,status) VALUES ($1,'CANCELLED')`, [o.id]);
    return { order_id: o.id, status: 'CANCELLED', refund: o.total, message: `Cancelled. ₹${o.total} will be refunded.` };
  });
}

export const listOrders = (u: User) =>
  q(`SELECT o.id order_id, o.status, o.total, o.placed_at, o.eta_min, r.name restaurant, o.items
       FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE o.user_id=$1 ORDER BY placed_at DESC LIMIT 20`, [u.id]);
