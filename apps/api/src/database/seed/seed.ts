/* Loads the catalog into Postgres. Uses data/restaurants.json ({restaurants, dishes}) when present,
   otherwise the deterministic generator. Run: npm run seed */
import { existsSync, readFileSync } from 'fs';
import { env } from '../../config/env';
import { looksLikeInjection } from '../../guardrails';
import { migrate, pool, q } from '../database';
import { generate } from './generator';

const RESTAURANT_SQL = `INSERT INTO restaurants (id,name,city,area,cuisines,rating,lat,lng,open_min,close_min,temporarily_closed,delivery_fee,description,flagged)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`;
const DISH_SQL = `INSERT INTO dishes (id,restaurant_id,name,description,category,price,is_veg,contains_egg,is_jain,allergens,spice,prep_min,available,flagged)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`;

export async function seed() {
  await migrate();
  const data = existsSync(env.paths.dataset) ? JSON.parse(readFileSync(env.paths.dataset, 'utf8')) : generate();
  await q('TRUNCATE order_events, orders, confirmations, cart_items, dishes, restaurants RESTART IDENTITY CASCADE');

  for (const r of data.restaurants)
    await q(RESTAURANT_SQL, [r.id, r.name, r.city, r.area, r.cuisines, r.rating, r.lat, r.lng, r.open_min, r.close_min,
      !!r.temporarily_closed, r.delivery_fee ?? 30, r.description, looksLikeInjection(r.description)]);

  for (const d of data.dishes)
    await q(DISH_SQL, [d.id, d.restaurant_id, d.name, d.description, d.category, d.price, d.is_veg, d.contains_egg, d.is_jain,
      d.allergens, d.spice, d.prep_min, d.available !== false, looksLikeInjection(d.description) || looksLikeInjection(d.name)]);

  const [s] = await q(`SELECT (SELECT count(*) FROM restaurants) r, (SELECT count(*) FROM dishes) d,
    (SELECT count(*) FROM dishes WHERE flagged) + (SELECT count(*) FROM restaurants WHERE flagged) f`);
  console.log(`seeded ${s.r} restaurants, ${s.d} dishes, ${s.f} injection-flagged texts`);
}

if (require.main === module) seed().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
