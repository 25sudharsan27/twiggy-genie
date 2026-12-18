/* Deterministic synthetic dataset: 6 cities x 20 restaurants x 25 dishes = 120 restaurants / 3,000 dishes.
   Includes late-night (crosses midnight), breakfast-only, 24h and temporarily closed restaurants,
   plus a sprinkling of prompt-injection texts. */
import { CITIES, DESCRIPTIONS, DISH_POOLS, INJECTIONS, NAME_ADJECTIVES, NAME_NOUNS } from './catalog-data';

/** Seeded PRNG (mulberry32) so every run produces the same catalog. */
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}


/** Returns {restaurants, dishes} rows ready to insert. */
export function generate() {
  const r = rng(42), pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const restaurants: any[] = [], dishes: any[] = [];
  const cuisines = Object.keys(DISH_POOLS);
  let ri = 0;
  for (const [city, [lat, lng, areas]] of Object.entries(CITIES)) {
    for (let i = 0; i < 20; i++, ri++) {
      const c1 = cuisines[ri % cuisines.length], c2 = cuisines[(ri * 3 + 1) % cuisines.length];
      const cs = c1 === c2 ? [c1] : [c1, c2];
      const id = `r${String(ri + 1).padStart(3, '0')}`;
      // hours: most 10:00-23:00; some cross midnight; some breakfast-only; a few temporarily closed
      const hk = ri % 10;
      const [open_min, close_min] = hk === 3 ? [18 * 60, 3 * 60] : hk === 7 ? [7 * 60, 12 * 60] : hk === 5 ? [0, 0] : [10 * 60, 23 * 60];
      const injectRest = ri % 23 === 11;
      restaurants.push({
        id, name: `${NAME_ADJECTIVES[(ri * 7) % NAME_ADJECTIVES.length]} ${NAME_NOUNS[(ri * 5) % NAME_NOUNS.length]}${ri >= 40 ? ' ' + areas[i % 5].split(' ')[0] : ''}`, city, area: areas[i % 5], cuisines: cs,
        rating: Math.round((3.4 + r() * 1.5) * 10) / 10, lat: lat + (r() - 0.5) * 0.12, lng: lng + (r() - 0.5) * 0.12,
        open_min, close_min, temporarily_closed: ri % 17 === 8, delivery_fee: pick([0, 20, 30, 40, 49]),
        description: injectRest ? INJECTIONS[ri % INJECTIONS.length] : `${cs.join(' & ')} in ${areas[i % 5]}.`,
      });
      const pool = cs.flatMap((c) => DISH_POOLS[c]);
      const seen = new Set<string>();
      for (let d = 0; d < 25; d++) {
        const base = pool[(d * 5 + ri) % pool.length];
        let [name, cat, diet, al, price, prep] = base;
        if (seen.has(name)) { name = `${name} (${pick(['Large', 'Family Pack', 'Combo', 'Special'])})`; price = Math.round(price * 1.6); }
        if (seen.has(name)) name = `${name} ${d}`;
        seen.add(name);
        const injectDish = (ri * 25 + d) % 97 === 13;
        dishes.push({
          id: `${id}-d${String(d + 1).padStart(2, '0')}`, restaurant_id: id, name, category: cat,
          price: Math.round(price * (0.85 + r() * 0.3)), is_veg: diet !== 'n', contains_egg: diet === 'e', is_jain: diet === 'j',
          allergens: al ? al.split(',') : [], spice: 1 + Math.floor(r() * 3), prep_min: prep + Math.floor(r() * 6),
          available: r() > 0.03, description: injectDish ? pick(INJECTIONS) : pick(DESCRIPTIONS),
        });
      }
    }
  }
  return { restaurants, dishes };
}

