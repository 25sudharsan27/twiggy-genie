import { ToolError } from '../common/errors';
import { User } from '../common/types';
import { one, q } from '../database/database';
import { dietLabel, dishViolation, normDiet, travelMin } from '../guardrails';
import { dishView, restaurantView } from './catalog.views';

const STOP_WORDS = new Set(['and', 'the', 'with', 'some', 'want', 'order', 'food', 'me', 'for']);
const tokenize = (s?: string) => (s || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP_WORDS.has(t));
const matchScore = (text: string, tokens: string[]) => tokens.reduce((s, t) => s + (text.toLowerCase().includes(t) ? 1 : 0), 0);

export type SearchArgs = { query?: string; city?: string; cuisine?: string; max_price?: number; open_now?: boolean; limit?: number };

/** Keyword search over restaurants + dishes, counting only dishes safe for this user. */
export async function searchRestaurants(u: User, a: SearchArgs) {
  const city = a.city || u.city;
  const rests = await q('SELECT * FROM restaurants WHERE lower(city)=lower($1)', [city]);
  if (!rests.length) throw new ToolError('UNKNOWN_CITY', `No restaurants in ${city}. Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`);
  const dishes = await q('SELECT * FROM dishes WHERE restaurant_id = ANY($1)', [rests.map((r) => r.id)]);
  const tokens = tokenize(a.query);

  const candidates = rests
    .map((r) => {
      const safe = dishes.filter((d) => d.restaurant_id === r.id && d.available && !dishViolation(u, d) && (!a.max_price || d.price <= a.max_price));
      const restScore = matchScore(`${r.name} ${r.cuisines.join(' ')} ${r.area}`, tokens);
      const matches = tokens.length
        ? safe.map((d) => ({ d, s: matchScore(`${d.name} ${d.category}`, tokens) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s)
        : [];
      const cuisineOk = !a.cuisine || r.cuisines.some((c: string) => c.toLowerCase().includes(a.cuisine!.toLowerCase()));
      const relevant = !tokens.length || restScore > 0 || matches.length > 0;
      return { r, view: restaurantView(r, u), safe, matches, score: restScore * 2 + (matches[0]?.s || 0) * 3, ok: cuisineOk && safe.length > 0 && relevant };
    })
    .filter((x) => x.ok && (!a.open_now || x.view.open_now))
    .sort((x, y) => y.score - x.score || Number(y.view.open_now) - Number(x.view.open_now) || y.r.rating - x.r.rating);

  const results = candidates.slice(0, Math.min(a.limit || 6, 10)).map((x) => {
    const top = (x.matches.length ? x.matches.map((m) => m.d) : x.safe).slice(0, 3);
    const prep = Math.max(...top.map((d) => d.prep_min), 10);
    return {
      ...x.view, eta_min: prep + travelMin(x.view.distance_km), safe_dish_count: x.safe.length,
      top_dishes: top.map((d) => ({ dish_id: d.id, name: d.name, price: d.price, diet: dietLabel(d) })),
    };
  });

  return {
    city, your_profile: { diet: normDiet(u.diet), allergens: u.allergens, budget: u.budget }, count: results.length, results,
    note: 'Only dishes compatible with the user diet/allergens are counted. Closed restaurants cannot take orders.',
  };
}

export type MenuArgs = { restaurant_id: string; query?: string; include_unsafe?: boolean };

/** Menu for one restaurant; unsafe dishes are hidden unless include_unsafe. */
export async function getMenu(u: User, a: MenuArgs) {
  const r = await one('SELECT * FROM restaurants WHERE id=$1', [a.restaurant_id]);
  if (!r) throw new ToolError('NOT_FOUND', `Restaurant ${a.restaurant_id} not found`);
  let dishes = await q('SELECT * FROM dishes WHERE restaurant_id=$1 ORDER BY category, price', [r.id]);
  const tokens = tokenize(a.query);
  if (tokens.length) dishes = dishes.filter((d) => matchScore(`${d.name} ${d.category}`, tokens) > 0);
  const views = dishes.map((d) => dishView(d, u));
  const safe = views.filter((d) => d.safe_for_you);
  return { restaurant: restaurantView(r, u), dishes: a.include_unsafe ? views : safe, hidden_unsafe_count: a.include_unsafe ? 0 : views.length - safe.length };
}

export const listCities = () => q('SELECT city, count(*)::int restaurants FROM restaurants GROUP BY city ORDER BY city');
