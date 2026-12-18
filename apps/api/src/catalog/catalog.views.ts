/* Shapes DB rows into the JSON returned by tools. Flagged (injection) text is replaced, never passed through. */
import { User } from '../common/types';
import { WITHHELD, dietLabel, dishViolation, hoursText, isOpen, km } from '../guardrails';

export function restaurantView(r: any, u: User) {
  return {
    restaurant_id: r.id, name: r.name, area: r.area, city: r.city, cuisines: r.cuisines, rating: r.rating,
    open_now: isOpen(r), hours: hoursText(r), delivery_fee: r.delivery_fee,
    distance_km: +km(u.lat, u.lng, r.lat, r.lng).toFixed(1),
    description: r.flagged ? WITHHELD : r.description,
  };
}

export function dishView(d: any, u: User) {
  const violation = dishViolation(u, d);
  return {
    dish_id: d.id, name: d.name, price: d.price, category: d.category, diet: dietLabel(d), allergens: d.allergens,
    spice: d.spice, available: d.available, description: d.flagged ? WITHHELD : d.description,
    safe_for_you: !violation && d.available,
    ...(violation ? { blocked_reason: violation } : {}),
  };
}
