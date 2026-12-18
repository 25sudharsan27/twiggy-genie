export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];
export const ALLERGENS = ['dairy', 'gluten', 'nuts', 'peanuts', 'soy', 'egg', 'shellfish', 'fish', 'sesame'];
export const ORDER_STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export const CANCELLABLE = ['PLACED', 'ACCEPTED', 'PREPARING'];
export const TOKEN_KEY = 'tg_token';
export const DEMO_PROFILE = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 600 };

/** Starter prompts that change with the time of day. */
export function suggestions() {
  const h = new Date().getHours();
  const meal =
    h < 11 ? ['Idli and filter coffee for breakfast', 'Something light under ₹200']
    : h < 16 ? ['Veg thali for lunch under ₹350', 'Biryani for 2']
    : h < 19 ? ['Evening snacks: momos or dhokla', 'Cold coffee and a sandwich']
    : ['Paneer butter masala with 2 naan', 'Pizza for 4 friends'];
  return [...meal, 'Kuch spicy chahiye, budget 300', 'Track my last order'];
}
