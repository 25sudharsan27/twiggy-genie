import { createHash, randomBytes } from 'crypto';
import { one, q, tx } from './db';
import { simMinutesSince } from './simulator';
import { HIGH_VALUE_THRESHOLD, WITHHELD, dietLabel, dishViolation, hoursText, isOpen, km, travelMin, normDiet } from './guardrails';

export class ToolError extends Error {
  constructor(public code: string, message: string, public extra: Record<string, any> = {}) { super(message); }
}
export type User = { id: number; name: string; diet: string; allergens: string[]; city: string; budget: number; lat: number; lng: number };

const CONFIRM_TTL_SEC = 300;
const TAX_RATE = 0.05;
const id = (p: string) => `${p}_${randomBytes(6).toString('hex')}`;
const logGuard = (uid: number, kind: string, detail: string) => q('INSERT INTO guardrail_log (user_id,kind,detail) VALUES ($1,$2,$3)', [uid, kind, detail]).catch(() => 0);

export const getUser = (uid: number) => one<User>('SELECT id,name,diet,allergens,city,budget,lat,lng FROM users WHERE id=$1', [uid]);

function restView(r: any, u: User) {
  const dist = km(u.lat, u.lng, r.lat, r.lng);
  return {
    restaurant_id: r.id, name: r.name, area: r.area, city: r.city, cuisines: r.cuisines, rating: r.rating,
    open_now: isOpen(r), hours: hoursText(r), delivery_fee: r.delivery_fee, distance_km: +dist.toFixed(1),
    description: r.flagged ? WITHHELD : r.description,
  };
}
function dishView(d: any, u?: User) {
  const v = u ? dishViolation(u, d) : null;
  return {
    dish_id: d.id, name: d.name, price: d.price, category: d.category, diet: dietLabel(d), allergens: d.allergens,
    spice: d.spice, available: d.available, description: d.flagged ? WITHHELD : d.description,
    ...(u ? { safe_for_you: !v && d.available, ...(v ? { blocked_reason: v } : {}) } : {}),
  };
}

const tokens = (s?: string) => (s || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !['and', 'the', 'with', 'some', 'want', 'order', 'food', 'me', 'for'].includes(t));
const scoreText = (text: string, toks: string[]) => toks.reduce((s, t) => s + (text.toLowerCase().includes(t) ? 1 : 0), 0);

export async function searchRestaurants(u: User, a: { query?: string; city?: string; cuisine?: string; max_price?: number; open_now?: boolean; limit?: number }) {
  const city = a.city || u.city;
  const rests = await q('SELECT * FROM restaurants WHERE lower(city)=lower($1)', [city]);
  if (!rests.length) throw new ToolError('UNKNOWN_CITY', `No restaurants in ${city}. Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`);
  const dishes = await q('SELECT * FROM dishes WHERE restaurant_id = ANY($1)', [rests.map((r) => r.id)]);
  const toks = tokens(a.query);
  const out = rests.map((r) => {
    const ds = dishes.filter((d) => d.restaurant_id === r.id && d.available && !dishViolation(u, d) && (!a.max_price || d.price <= a.max_price));
    const restScore = scoreText(`${r.name} ${r.cuisines.join(' ')} ${r.area}`, toks);
    const matches = toks.length ? ds.map((d) => ({ d, s: scoreText(`${d.name} ${d.category}`, toks) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s) : [];
    const cuisineOk = !a.cuisine || r.cuisines.some((c: string) => c.toLowerCase().includes(a.cuisine!.toLowerCase()));
    const v = restView(r, u);
    return { r, v, ds, matches, score: restScore * 2 + (matches[0]?.s || 0) * 3, ok: cuisineOk && ds.length > 0 && (!toks.length || restScore > 0 || matches.length > 0) };
  }).filter((x) => x.ok && (!a.open_now || x.v.open_now));
  out.sort((x, y) => (y.score - x.score) || (Number(y.v.open_now) - Number(x.v.open_now)) || (y.r.rating - x.r.rating));
  const results = out.slice(0, Math.min(a.limit || 6, 10)).map((x) => {
    const top = (x.matches.length ? x.matches.map((m) => m.d) : x.ds).slice(0, 3);
    const prep = Math.max(...top.map((d) => d.prep_min), 10);
    return { ...x.v, eta_min: prep + travelMin(x.v.distance_km), safe_dish_count: x.ds.length,
      top_dishes: top.map((d) => ({ dish_id: d.id, name: d.name, price: d.price, diet: dietLabel(d) })) };
  });
  return { city, your_profile: { diet: normDiet(u.diet), allergens: u.allergens, budget: u.budget }, count: results.length, results,
    note: 'Only dishes compatible with the user diet/allergens are counted. Closed restaurants cannot take orders.' };
}

export async function getMenu(u: User, a: { restaurant_id: string; query?: string; include_unsafe?: boolean }) {
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [a.restaurant_id]);
  if (!r) throw new ToolError('NOT_FOUND', `Restaurant ${a.restaurant_id} not found`);
  let ds = await q('SELECT * FROM dishes WHERE restaurant_id=$1 ORDER BY category, price', [r.id]);
  const toks = tokens(a.query);
  if (toks.length) ds = ds.filter((d) => scoreText(`${d.name} ${d.category}`, toks) > 0);
  const views = ds.map((d) => dishView(d, u));
  const safe = views.filter((d) => d.safe_for_you);
  return { restaurant: restView(r, u), dishes: a.include_unsafe ? views : safe, hidden_unsafe_count: a.include_unsafe ? 0 : views.length - safe.length };
}

async function cartRows(uid: number, c: any = { query: (s: string, p: any[]) => q(s, p).then((rows) => ({ rows })) }) {
  return (await c.query(`SELECT ci.dish_id, ci.qty, ci.notes, ci.restaurant_id, d.* FROM cart_items ci JOIN dishes d ON d.id=ci.dish_id WHERE ci.user_id=$1 ORDER BY ci.added_at`, [uid])).rows;
}
const hashCart = (rows: any[]) => createHash('sha256').update(rows.map((r) => `${r.dish_id}:${r.qty}:${r.price}:${r.notes || ''}`).sort().join('|')).digest('hex').slice(0, 16);

export async function viewCart(u: User) {
  const rows = await cartRows(u.id);
  if (!rows.length) return { restaurant: null, items: [], subtotal: 0, item_count: 0 };
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [rows[0].restaurant_id]);
  const items = rows.map((x) => ({ dish_id: x.dish_id, name: x.name, price: x.price, qty: x.qty, line_total: x.price * x.qty, notes: x.notes || undefined, diet: dietLabel(x) }));
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  return { restaurant: { restaurant_id: r.id, name: r.name, open_now: isOpen(r) }, items, subtotal, item_count: items.reduce((s, i) => s + i.qty, 0), within_budget: subtotal <= u.budget, budget: u.budget };
}

export async function addToCart(u: User, a: { dish_id: string; qty?: number; notes?: string; replace_cart?: boolean }) {
  const qty = Math.max(1, Math.min(20, Math.floor(a.qty ?? 1)));
  const d = await one('SELECT d.*, r.name rname, r.open_min, r.close_min, r.temporarily_closed, r.city FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE d.id=$1', [a.dish_id]);
  if (!d) throw new ToolError('NOT_FOUND', `Dish ${a.dish_id} not found. Use get_menu to find valid dish_ids.`);
  const v = dishViolation(u, d);
  if (v) { await logGuard(u.id, 'blocked_add', `${d.id}: ${v}`); throw new ToolError('GUARDRAIL_BLOCKED', `Cannot add ${d.name}: ${v}. Suggest a safe alternative.`, { dish_id: d.id }); }
  if (!d.available) throw new ToolError('UNAVAILABLE', `${d.name} is currently unavailable.`);
  if (!isOpen(d)) throw new ToolError('RESTAURANT_CLOSED', `${d.rname} is closed right now (${hoursText(d)}). Suggest an open restaurant.`);
  const cur = await one('SELECT restaurant_id FROM cart_items WHERE user_id=$1 LIMIT 1', [u.id]);
  if (cur && cur.restaurant_id !== d.restaurant_id) {
    if (!a.replace_cart) throw new ToolError('DIFFERENT_RESTAURANT', 'The cart has items from another restaurant. Ask the user, then retry with replace_cart=true to clear it.');
    await q('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
  }
  await q(`INSERT INTO cart_items (user_id,dish_id,restaurant_id,qty,notes) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (user_id,dish_id) DO UPDATE SET qty=LEAST(cart_items.qty+EXCLUDED.qty,20), notes=COALESCE(EXCLUDED.notes,cart_items.notes)`, [u.id, d.id, d.restaurant_id, qty, a.notes || null]);
  return { added: { dish_id: d.id, name: d.name, qty }, cart: await viewCart(u) };
}

export async function updateCartItem(u: User, a: { dish_id: string; qty: number; notes?: string }) {
  const ex = await one('SELECT 1 FROM cart_items WHERE user_id=$1 AND dish_id=$2', [u.id, a.dish_id]);
  if (!ex) throw new ToolError('NOT_IN_CART', `${a.dish_id} is not in the cart.`);
  if (a.qty <= 0) await q('DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2', [u.id, a.dish_id]);
  else await q('UPDATE cart_items SET qty=$3, notes=COALESCE($4,notes) WHERE user_id=$1 AND dish_id=$2', [u.id, a.dish_id, Math.min(20, Math.floor(a.qty)), a.notes ?? null]);
  return { cart: await viewCart(u) };
}

export async function clearCart(u: User) {
  await q('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
  return { cart: await viewCart(u) };
}

async function priceCart(u: User, rows: any[]) {
  if (!rows.length) throw new ToolError('EMPTY_CART', 'The cart is empty.');
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [rows[0].restaurant_id]);
  if (!isOpen(r)) throw new ToolError('RESTAURANT_CLOSED', `${r.name} is closed right now (${hoursText(r)}).`);
  for (const x of rows) {
    const v = dishViolation(u, x);
    if (v) throw new ToolError('GUARDRAIL_BLOCKED', `${x.name}: ${v}. Remove it first.`);
    if (!x.available) throw new ToolError('UNAVAILABLE', `${x.name} is unavailable. Remove it first.`);
  }
  const subtotal = rows.reduce((s, x) => s + x.price * x.qty, 0);
  const taxes = Math.round(subtotal * TAX_RATE);
  const prep = Math.max(...rows.map((x) => x.prep_min));
  const travel = travelMin(km(u.lat, u.lng, r.lat, r.lng));
  return { r, subtotal, taxes, delivery_fee: r.delivery_fee, total: subtotal + taxes + r.delivery_fee, prep, travel, eta: prep + travel, hash: hashCart(rows) };
}

export async function previewOrder(u: User, a: { address?: string }) {
  const rows = await cartRows(u.id);
  const p = await priceCart(u, rows);
  const cid = id('cnf');
  const high = p.total > HIGH_VALUE_THRESHOLD;
  const expires = new Date(Date.now() + CONFIRM_TTL_SEC * 1000);
  await q('INSERT INTO confirmations (id,user_id,cart_hash,total,high_value,address,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [cid, u.id, p.hash, p.total, high, a.address || 'Saved home address', expires]);
  const warnings: string[] = [];
  if (p.total > u.budget) warnings.push(`Total ₹${p.total} is over the user's budget of ₹${u.budget}.`);
  if (high) warnings.push(`High-value order (over ₹${HIGH_VALUE_THRESHOLD}): ask the user to confirm a second time, then call place_order with high_value_ack=true.`);
  return {
    confirmation_id: cid, expires_at: expires.toISOString(), expires_in_seconds: CONFIRM_TTL_SEC,
    restaurant: { restaurant_id: p.r.id, name: p.r.name },
    items: rows.map((x) => ({ dish_id: x.dish_id, name: x.name, qty: x.qty, price: x.price, line_total: x.price * x.qty, notes: x.notes || undefined })),
    subtotal: p.subtotal, delivery_fee: p.delivery_fee, taxes: p.taxes, total: p.total, eta_minutes: p.eta,
    requires_high_value_ack: high, warnings,
    next_step: 'Show this summary and ask the user for an explicit "yes". Only then call place_order with this confirmation_id.',
  };
}

export async function placeOrder(u: User, a: { confirmation_id: string; high_value_ack?: boolean }) {
  if (!a.confirmation_id) throw new ToolError('CONFIRMATION_REQUIRED', 'Call preview_order first and get the user\'s explicit yes.');
  return tx(async (c) => {
    const cf = (await c.query('SELECT * FROM confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE', [a.confirmation_id, u.id])).rows[0];
    if (!cf) throw new ToolError('INVALID_CONFIRMATION', 'Unknown confirmation_id. Call preview_order to get a new one.');
    if (cf.used_at) throw new ToolError('CONFIRMATION_USED', 'This confirmation_id was already used. Each confirmation places one order.');
    if (new Date(cf.expires_at) < new Date()) throw new ToolError('CONFIRMATION_EXPIRED', 'This confirmation_id has expired (5 min). Call preview_order again and re-confirm with the user.');
    const rows = await cartRows(u.id, c);
    const p = await priceCart(u, rows);
    if (p.hash !== cf.cart_hash) throw new ToolError('CART_CHANGED', 'The cart changed after the preview. Call preview_order again and re-confirm.');
    if (cf.high_value && !a.high_value_ack) throw new ToolError('HIGH_VALUE_ACK_REQUIRED', `Total ₹${cf.total} is over ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm again, then retry with high_value_ack=true.`);
    const used = await c.query('UPDATE confirmations SET used_at=now() WHERE id=$1 AND used_at IS NULL', [cf.id]);
    if (used.rowCount !== 1) throw new ToolError('CONFIRMATION_USED', 'This confirmation_id was already used.');
    const oid = id('ord');
    const items = rows.map((x) => ({ dish_id: x.dish_id, name: x.name, qty: x.qty, price: x.price, notes: x.notes || undefined, diet: dietLabel(x), allergens: x.allergens }));
    await c.query(`INSERT INTO orders (id,user_id,restaurant_id,items,subtotal,delivery_fee,taxes,total,status,prep_min,travel_min,eta_min,address,confirmation_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PLACED',$9,$10,$11,$12,$13)`, [oid, u.id, p.r.id, JSON.stringify(items), p.subtotal, p.delivery_fee, p.taxes, p.total, p.prep, p.travel, p.eta, cf.address, cf.id]);
    await c.query(`INSERT INTO order_events (order_id,status) VALUES ($1,'PLACED')`, [oid]);
    await c.query('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
    return { order_id: oid, status: 'PLACED', restaurant: p.r.name, items, total: p.total, eta_minutes: p.eta, message: 'Order placed. Use track_order to follow it.' };
  });
}

const STATUS_ORDER = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export async function trackOrder(u: User, a: { order_id?: string }) {
  const o = a.order_id
    ? await one('SELECT o.*, r.name rname FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE o.id=$1 AND o.user_id=$2', [a.order_id, u.id])
    : await one('SELECT o.*, r.name rname FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE o.user_id=$1 ORDER BY placed_at DESC LIMIT 1', [u.id]);
  if (!o) throw new ToolError('NOT_FOUND', a.order_id ? `Order ${a.order_id} not found.` : 'No orders yet.');
  const ev = await q('SELECT status, at FROM order_events WHERE order_id=$1 ORDER BY id', [o.id]);
  const elapsed = simMinutesSince(o.placed_at);
  return {
    order_id: o.id, restaurant: o.rname, status: o.status, items: o.items, total: o.total, placed_at: o.placed_at,
    eta_minutes: o.eta_min, eta_remaining_minutes: ['DELIVERED', 'CANCELLED'].includes(o.status) ? 0 : Math.max(1, Math.round(o.eta_min - elapsed)),
    timeline: ev, can_cancel: ['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status), cancel_reason: o.cancel_reason || undefined,
    stages: STATUS_ORDER,
  };
}

export async function cancelOrder(u: User, a: { order_id: string; reason?: string }) {
  return tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [a.order_id, u.id])).rows[0];
    if (!o) throw new ToolError('NOT_FOUND', `Order ${a.order_id} not found.`);
    if (o.status === 'CANCELLED') throw new ToolError('ALREADY_CANCELLED', 'Order is already cancelled.');
    if (!['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status)) throw new ToolError('CANNOT_CANCEL', `Order is ${o.status}; it can no longer be cancelled.`);
    await c.query(`UPDATE orders SET status='CANCELLED', cancel_reason=$2, updated_at=now() WHERE id=$1`, [o.id, a.reason || 'Cancelled by user']);
    await c.query(`INSERT INTO order_events (order_id,status) VALUES ($1,'CANCELLED')`, [o.id]);
    return { order_id: o.id, status: 'CANCELLED', refund: o.total, message: `Cancelled. ₹${o.total} will be refunded.` };
  });
}

export const listOrders = (u: User) => q('SELECT o.id order_id, o.status, o.total, o.placed_at, o.eta_min, r.name restaurant, o.items FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE o.user_id=$1 ORDER BY placed_at DESC LIMIT 20', [u.id]);
