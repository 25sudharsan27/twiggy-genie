import { CITIES } from '../database/seed/catalog-data';
import { normAllergen, normDiet } from '../guardrails';

const CITY_ALIASES: [RegExp, string][] = [
  [/bangalore/i, 'Bengaluru'], [/bombay/i, 'Mumbai'], [/new delhi|ncr|gurgaon|noida/i, 'Delhi'], [/madras/i, 'Chennai'],
];

/** Maps free-text city input to a served city (defaults to Bengaluru). */
export function normCity(c?: string) {
  const text = (c || '').trim();
  const exact = Object.keys(CITIES).find((x) => x.toLowerCase() === text.toLowerCase());
  return exact ?? CITY_ALIASES.find(([re]) => re.test(text))?.[1] ?? 'Bengaluru';
}

/** A random home location near the city centre (used for distance and ETA). */
export function randomLocation(city: string): [number, number] {
  const [lat, lng] = CITIES[city];
  return [lat + (Math.random() - 0.5) * 0.08, lng + (Math.random() - 0.5) * 0.08];
}

/** Validates and normalizes a user profile payload. */
export function normalizeProfile(b: any) {
  const allergens = Array.isArray(b.allergens)
    ? [...new Set<string>(b.allergens.map((a: any) => normAllergen(String(a))).filter(Boolean))]
    : [];
  const budget = Number.isFinite(+b.budget) && +b.budget > 0 ? Math.round(+b.budget) : 500;
  return { diet: normDiet(b.diet), allergens, city: normCity(b.city), budget };
}
