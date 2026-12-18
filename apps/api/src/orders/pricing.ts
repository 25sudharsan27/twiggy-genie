import { ToolError } from '../common/errors';
import { User } from '../common/types';
import { one } from '../database/database';
import { hashCart } from '../cart/cart.repository';
import { dishViolation, hoursText, isOpen, km, travelMin } from '../guardrails';

const TAX_RATE = 0.05;

/** Re-validates every cart line (guardrails can't be skipped by editing after add) and computes totals + ETA. */
export async function priceCart(u: User, rows: any[]) {
  if (!rows.length) throw new ToolError('EMPTY_CART', 'The cart is empty.');
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [rows[0].restaurant_id]);
  if (!isOpen(r)) throw new ToolError('RESTAURANT_CLOSED', `${r.name} is closed right now (${hoursText(r)}).`);
  for (const x of rows) {
    const violation = dishViolation(u, x);
    if (violation) throw new ToolError('GUARDRAIL_BLOCKED', `${x.name}: ${violation}. Remove it first.`);
    if (!x.available) throw new ToolError('UNAVAILABLE', `${x.name} is unavailable. Remove it first.`);
  }
  const subtotal = rows.reduce((s, x) => s + x.price * x.qty, 0);
  const taxes = Math.round(subtotal * TAX_RATE);
  const prep = Math.max(...rows.map((x) => x.prep_min));
  const travel = travelMin(km(u.lat, u.lng, r.lat, r.lng));
  return { restaurant: r, subtotal, taxes, deliveryFee: r.delivery_fee as number, total: subtotal + taxes + r.delivery_fee, prep, travel, eta: prep + travel, hash: hashCart(rows) };
}
