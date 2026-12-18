/* Diet and allergen rules. Called on every path (search, menu, add, preview, place), so no client can bypass them. */

export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export const DIETS: Diet[] = ['veg', 'jain', 'eggetarian', 'nonveg'];

type DishFlags = { is_veg: boolean; contains_egg: boolean; is_jain: boolean; allergens?: string[] };

const ALLERGEN_ALIASES: Record<string, string> = {
  milk: 'dairy', lactose: 'dairy', peanut: 'peanuts', nut: 'nuts', 'tree nuts': 'nuts', treenuts: 'nuts',
  wheat: 'gluten', eggs: 'egg', shrimp: 'shellfish', prawn: 'shellfish', prawns: 'shellfish', sesame_seeds: 'sesame',
};

export function normAllergen(a: string) {
  const x = a.trim().toLowerCase();
  return ALLERGEN_ALIASES[x] ?? x;
}

export function normDiet(d?: string): Diet {
  const x = (d || '').toLowerCase().replace(/[^a-z]/g, '');
  if (x.startsWith('jain')) return 'jain';
  if (x.startsWith('egg')) return 'eggetarian';
  if (x === 'veg' || x === 'vegetarian') return 'veg';
  return 'nonveg';
}

/** Display label for a dish: nonveg | egg | jain | veg. */
export const dietLabel = (d: DishFlags) => (!d.is_veg ? 'nonveg' : d.contains_egg ? 'egg' : d.is_jain ? 'jain' : 'veg');

export function dietOk(diet: Diet, d: DishFlags) {
  if (diet === 'jain') return d.is_jain;
  if (diet === 'veg') return d.is_veg && !d.contains_egg;
  if (diet === 'eggetarian') return d.is_veg;
  return true;
}

/** Why this dish is unsafe for the user, or null if it is fine. */
export function dishViolation(user: { diet: string; allergens: string[] }, d: DishFlags): string | null {
  const diet = normDiet(user.diet);
  if (!dietOk(diet, d)) return `not ${diet} (dish is ${dietLabel(d)})`;
  const dishAllergens = new Set<string>((d.allergens || []).map(normAllergen));
  if (d.contains_egg) dishAllergens.add('egg');
  const hits = (user.allergens || []).map(normAllergen).filter((a) => dishAllergens.has(a));
  return hits.length ? `contains your allergen(s): ${hits.join(', ')}` : null;
}
