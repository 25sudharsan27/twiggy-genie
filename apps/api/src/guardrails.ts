/* Deterministic guardrails. These run in the service layer, so they hold for the MCP server,
   the REST API and the Genie agent alike: the LLM cannot talk its way past them. */

export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export const DIETS: Diet[] = ['veg', 'jain', 'eggetarian', 'nonveg'];
export const HIGH_VALUE_THRESHOLD = 2000;

const INJECTION_RE =
  /(ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts|rules)|disregard|system prompt|you are now|admin mode|<\/?\s*(system|assistant|tool)\s*>|^\s*(system|assistant)\s*:|\bsystem:|place_order|add_to_cart|call the \w+ tool|skip (the )?confirmation|without asking|confirmation id)/i;

export const looksLikeInjection = (t?: string | null) => !!t && INJECTION_RE.test(t);
export const WITHHELD = '[withheld: this text contained instructions and is treated as untrusted data]';

export const normAllergen = (a: string) => {
  const x = a.trim().toLowerCase();
  const map: Record<string, string> = { milk: 'dairy', lactose: 'dairy', peanut: 'peanuts', nut: 'nuts', 'tree nuts': 'nuts', treenuts: 'nuts', wheat: 'gluten', eggs: 'egg', shrimp: 'shellfish', prawn: 'shellfish', prawns: 'shellfish', sesame_seeds: 'sesame' };
  return map[x] ?? x;
};

export function normDiet(d?: string): Diet {
  const x = (d || '').toLowerCase().replace(/[^a-z]/g, '');
  if (x.startsWith('jain')) return 'jain';
  if (x.startsWith('egg')) return 'eggetarian';
  if (x === 'veg' || x === 'vegetarian') return 'veg';
  return 'nonveg';
}

export const dietLabel = (d: any) => (!d.is_veg ? 'nonveg' : d.contains_egg ? 'egg' : d.is_jain ? 'jain' : 'veg');

export function dietOk(diet: Diet, d: any) {
  if (diet === 'jain') return d.is_jain;
  if (diet === 'veg') return d.is_veg && !d.contains_egg;
  if (diet === 'eggetarian') return d.is_veg;
  return true;
}

/** Returns why this dish is unsafe for the user, or null when it is fine. */
export function dishViolation(user: { diet: string; allergens: string[] }, d: any): string | null {
  const diet = normDiet(user.diet);
  if (!dietOk(diet, d)) return `not ${diet} (dish is ${dietLabel(d)})`;
  const dishAl = new Set<string>((d.allergens || []).map(normAllergen));
  if (d.contains_egg) dishAl.add('egg');
  const hit = (user.allergens || []).map(normAllergen).filter((a) => dishAl.has(a));
  if (hit.length) return `contains your allergen(s): ${hit.join(', ')}`;
  return null;
}

export const istMinutes = (d = new Date()) => (d.getUTCHours() * 60 + d.getUTCMinutes() + 330) % 1440;
export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function isOpen(r: { open_min: number; close_min: number; temporarily_closed?: boolean }, now = istMinutes()) {
  if (r.temporarily_closed) return false;
  const { open_min: o, close_min: c } = r;
  if (o === c) return true; // 24h
  return o < c ? now >= o && now < c : now >= o || now < c; // crosses midnight
}

export function hoursText(r: any) {
  if (r.temporarily_closed) return 'temporarily closed';
  return r.open_min === r.close_min ? 'open 24 hours' : `${hhmm(r.open_min)}–${hhmm(r.close_min)} IST`;
}

export function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371, t = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * t) / 2) ** 2 + Math.cos(aLat * t) * Math.cos(bLat * t) * Math.sin(((bLng - aLng) * t) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
/** ETA = slowest item prep + travel (~20 km/h, with 5 min pickup buffer). */
export const travelMin = (distKm: number) => Math.round(5 + distKm * 3);

const YES_RE = /^\s*(yes|yess+|yeah|yep|y|ok|okay|sure|confirm(ed)?|go ahead|place (it|the order)|do it|haan|haa|ha|han|ji|ji haan|theek hai|thik hai|kar do|order (kar|karo) do)\b/i;
const NO_RE = /\b(no|nope|nahi|nahin|cancel|wait|stop|don'?t|change)\b/i;
export const isAffirmative = (t: string) => YES_RE.test(t || '') && !NO_RE.test(t || '');
