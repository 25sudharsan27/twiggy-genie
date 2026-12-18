import { EventEmitter } from 'events';
import { q } from './db';

/** Simulated clock: one "minute" of order lifecycle = SIM_SECONDS_PER_MIN real seconds (default 4). */
export const SEC_PER_MIN = Number(process.env.SIM_SECONDS_PER_MIN || 4);
export const simMinutesSince = (t: Date | string) => (Date.now() - new Date(t).getTime()) / 1000 / SEC_PER_MIN;
export const orderBus = new EventEmitter();
orderBus.setMaxListeners(1000);

function statusAt(o: any, m: number) {
  if (m >= o.eta_min) return 'DELIVERED';
  if (m >= o.prep_min + 3) return 'OUT_FOR_DELIVERY';
  if (m >= 3) return 'PREPARING';
  if (m >= 1) return 'ACCEPTED';
  return 'PLACED';
}
const RANK = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export async function tick() {
  const active = await q(`SELECT id, user_id, status, placed_at, prep_min, eta_min FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED')`);
  for (const o of active) {
    const next = statusAt(o, simMinutesSince(o.placed_at));
    if (RANK.indexOf(next) <= RANK.indexOf(o.status)) continue;
    // conditional update so a concurrent cancel always wins
    const r = await q(`UPDATE orders SET status=$2, updated_at=now() WHERE id=$1 AND status=$3 RETURNING id`, [o.id, next, o.status]);
    if (!r.length) continue;
    await q('INSERT INTO order_events (order_id,status) VALUES ($1,$2)', [o.id, next]);
    orderBus.emit(`user:${o.user_id}`, { order_id: o.id, status: next });
  }
}

export function startSimulator() {
  const t = setInterval(() => tick().catch((e) => console.error('sim', e.message)), 1500);
  t.unref();
}
