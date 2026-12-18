import { EventEmitter } from 'events';
import { env } from '../config/env';
import { q } from '../database/database';
import { rank, statusAt } from './order-status';

export const simMinutesSince = (t: Date | string) => (Date.now() - new Date(t).getTime()) / 1000 / env.simSecondsPerMin;

/** Emits `user:<id>` events with {order_id, status} whenever an order advances. */
export const orderBus = new EventEmitter();
orderBus.setMaxListeners(1000);

/** Advances every active order to the status its elapsed simulated time implies. */
export async function tick() {
  const active = await q(`SELECT id, user_id, status, placed_at, prep_min, eta_min FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED')`);
  for (const o of active) {
    const next = statusAt(o, simMinutesSince(o.placed_at));
    if (rank(next) <= rank(o.status)) continue;
    // Conditional update, so a concurrent cancel always wins.
    const updated = await q(`UPDATE orders SET status=$2, updated_at=now() WHERE id=$1 AND status=$3 RETURNING id`, [o.id, next, o.status]);
    if (!updated.length) continue;
    await q('INSERT INTO order_events (order_id,status) VALUES ($1,$2)', [o.id, next]);
    orderBus.emit(`user:${o.user_id}`, { order_id: o.id, status: next });
  }
}

export function startSimulator(intervalMs = 1500) {
  const timer = setInterval(() => tick().catch((e) => console.error('simulator:', e.message)), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
