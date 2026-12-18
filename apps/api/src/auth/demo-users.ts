/* Public demo logins listed in the README. Created at startup if missing, so they exist on every deployment.
   These are throwaway demo accounts, not secrets. */
import { ensureUser } from './auth.service';

export const DEMO_USERS = [
  { email: 'veg@twiggy.demo', password: 'twiggy-demo', name: 'Asha (veg, peanut allergy)', diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 },
  { email: 'jain@twiggy.demo', password: 'twiggy-demo', name: 'Kunal (jain, dairy-free)', diet: 'jain', allergens: ['dairy'], city: 'Mumbai', budget: 400 },
  { email: 'nonveg@twiggy.demo', password: 'twiggy-demo', name: 'Farah (non-veg, shellfish allergy)', diet: 'nonveg', allergens: ['shellfish'], city: 'Hyderabad', budget: 3000 },
];

export async function ensureDemoUsers() {
  for (const u of DEMO_USERS) await ensureUser(u);
}
