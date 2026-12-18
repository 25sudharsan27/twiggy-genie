import { ToolError } from '../common/errors';
import { User } from '../common/types';
import { one, q } from '../database/database';
import { dietLabel, dishViolation, hoursText, isOpen } from '../guardrails';
import * as repo from './cart.repository';

const MAX_QTY = 20;
const logGuardrail = (userId: number, kind: string, detail: string) =>
  q('INSERT INTO guardrail_log (user_id,kind,detail) VALUES ($1,$2,$3)', [userId, kind, detail]).catch(() => undefined);

export async function viewCart(u: User) {
  const rows = await repo.cartRows(u.id);
  if (!rows.length) return { restaurant: null, items: [], subtotal: 0, item_count: 0 };
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [rows[0].restaurant_id]);
  const items = rows.map((x) => ({ dish_id: x.dish_id, name: x.name, price: x.price, qty: x.qty, line_total: x.price * x.qty, notes: x.notes || undefined, diet: dietLabel(x) }));
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  return {
    restaurant: { restaurant_id: r.id, name: r.name, open_now: isOpen(r) }, items, subtotal,
    item_count: items.reduce((s, i) => s + i.qty, 0), within_budget: subtotal <= u.budget, budget: u.budget,
  };
}

export type AddArgs = { dish_id: string; qty?: number; notes?: string; replace_cart?: boolean };

/** Adds a dish after the diet/allergen, availability, open-hours and single-restaurant checks. */
export async function addToCart(u: User, a: AddArgs) {
  const qty = Math.max(1, Math.min(MAX_QTY, Math.floor(a.qty ?? 1)));
  const d = await one(
    `SELECT d.*, r.name rname, r.open_min, r.close_min, r.temporarily_closed
       FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE d.id=$1`, [a.dish_id]);
  if (!d) throw new ToolError('NOT_FOUND', `Dish ${a.dish_id} not found. Use get_menu to find valid dish_ids.`);

  const violation = dishViolation(u, d);
  if (violation) {
    await logGuardrail(u.id, 'blocked_add', `${d.id}: ${violation}`);
    throw new ToolError('GUARDRAIL_BLOCKED', `Cannot add ${d.name}: ${violation}. Suggest a safe alternative.`, { dish_id: d.id });
  }
  if (!d.available) throw new ToolError('UNAVAILABLE', `${d.name} is currently unavailable.`);
  if (!isOpen(d)) throw new ToolError('RESTAURANT_CLOSED', `${d.rname} is closed right now (${hoursText(d)}). Suggest an open restaurant.`);

  const current = await repo.cartRestaurantId(u.id);
  if (current && current !== d.restaurant_id) {
    if (!a.replace_cart) throw new ToolError('DIFFERENT_RESTAURANT', 'The cart has items from another restaurant. Ask the user, then retry with replace_cart=true to clear it.');
    await repo.emptyCart(u.id);
  }
  await repo.upsertCartItem(u.id, d.id, d.restaurant_id, qty, a.notes || null);
  return { added: { dish_id: d.id, name: d.name, qty }, cart: await viewCart(u) };
}

export type CartLine = { dish_id: string; qty?: number; notes?: string };
export type AddManyArgs = { items?: CartLine[]; dish_id?: string; qty?: number; notes?: string; replace_cart?: boolean };

/**
 * Adds one or many dishes in a single call (saves agent round-trips). Each line runs every guardrail;
 * a blocked line is reported in `failed` without stopping the others.
 */
export async function addItemsToCart(u: User, a: AddManyArgs) {
  const lines: CartLine[] = a.items?.length ? a.items : a.dish_id ? [{ dish_id: a.dish_id, qty: a.qty, notes: a.notes }] : [];
  if (!lines.length) throw new ToolError('BAD_INPUT', 'Pass dish_id, or items: [{dish_id, qty}].');
  const added: { dish_id: string; name: string; qty: number }[] = [];
  const failed: { dish_id: string; code: string; message: string }[] = [];
  for (const [i, line] of lines.entries()) {
    try {
      const r = await addToCart(u, { ...line, replace_cart: i === 0 ? a.replace_cart : false });
      added.push(r.added);
    } catch (e: any) {
      if (!(e instanceof ToolError)) throw e;
      failed.push({ dish_id: line.dish_id, code: e.code, message: e.message });
    }
  }
  if (!added.length && failed.length === 1) throw new ToolError(failed[0].code, failed[0].message, { dish_id: failed[0].dish_id });
  return { added, ...(failed.length ? { failed } : {}), cart: await viewCart(u) };
}

export type UpdateArgs = { dish_id: string; qty: number; notes?: string };

/** Sets a line's quantity (0 removes it). */
export async function updateCartItem(u: User, a: UpdateArgs) {
  if (!(await repo.cartItemExists(u.id, a.dish_id))) throw new ToolError('NOT_IN_CART', `${a.dish_id} is not in the cart.`);
  if (a.qty <= 0) await repo.deleteCartItem(u.id, a.dish_id);
  else await repo.setCartItemQty(u.id, a.dish_id, Math.min(MAX_QTY, Math.floor(a.qty)), a.notes);
  return { cart: await viewCart(u) };
}

export async function clearCart(u: User) {
  await repo.emptyCart(u.id);
  return { cart: await viewCart(u) };
}
