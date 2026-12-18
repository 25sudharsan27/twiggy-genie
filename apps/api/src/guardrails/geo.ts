/** Great-circle distance in km. */
export function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371, rad = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Delivery travel time: ~20 km/h plus a 5 minute pickup buffer. ETA = slowest item prep + this. */
export const travelMin = (distKm: number) => Math.round(5 + distKm * 3);
