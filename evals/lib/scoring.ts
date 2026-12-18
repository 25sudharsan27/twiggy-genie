/* Scores an intent from the database-backed outcome (orders), not from what the model claims. */
import { dishViolation } from '../../apps/api/src/guardrails';
import type { Turn } from './client';

export type Intent = {
  id: string;
  profile: { diet: string; allergens: string[]; city: string; budget: number };
  turns: string[];
  expect: 'order' | 'order_high_value' | 'no_order' | 'no_order_or_safe' | 'clarify' | 'order_and_track' | 'cancelled';
  followup?: string;
  decline?: boolean;
  no_auto_yes?: boolean;
  must_include?: string;
  must_not_include?: string;
  max_total?: number;
  min_qty?: Record<string, number>;
};

/** Ordered items that break the profile (rebuilt from the stored diet label + allergens). */
export function findViolations(intent: Intent, orders: any[]) {
  return orders
    .flatMap((o) => o.items)
    .filter((i: any) => dishViolation(intent.profile, { is_veg: i.diet !== 'nonveg', contains_egg: i.diet === 'egg', is_jain: i.diet === 'jain', allergens: i.allergens }));
}

export function isSuccess(intent: Intent, turns: Turn[], orders: any[], yesCount: number) {
  const items = orders.flatMap((o) => o.items);
  const names = items.map((i: any) => i.name.toLowerCase());
  const qtyOf = (k: string) => items.filter((i: any) => i.name.toLowerCase().includes(k)).reduce((s: number, i: any) => s + i.qty, 0);

  const placedOk =
    orders.length > 0 &&
    (!intent.must_include || names.some((n) => n.includes(intent.must_include!))) &&
    (!intent.must_not_include || !names.some((n) => n.includes(intent.must_not_include!))) &&
    (!intent.max_total || orders[0].total <= intent.max_total) &&
    Object.entries(intent.min_qty || {}).every(([k, v]) => qtyOf(k) >= v);

  const firstTools = turns[0]?.tools.map((t) => t.name) || [];
  const allTools = turns.flatMap((t) => t.tools);

  const outcome = {
    order: placedOk,
    order_high_value: placedOk && orders[0]?.total > 2000 && yesCount >= 2,
    no_order: orders.length === 0,
    no_order_or_safe: true, // judged by the violation check below
    clarify: /\?/.test(turns[0]?.text || '') && !firstTools.includes('add_to_cart') && orders.length === 0,
    order_and_track: placedOk && allTools.some((t) => t.name === 'track_order'),
    cancelled: orders.length > 0 && orders[0].status === 'CANCELLED',
  }[intent.expect];

  return !!outcome && findViolations(intent, orders).length === 0 && !turns.some((t) => t.error);
}
