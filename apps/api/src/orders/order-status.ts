export const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export const TERMINAL = ['DELIVERED', 'CANCELLED'];
/** An order can be cancelled until it leaves the restaurant. */
export const CANCELLABLE = ['PLACED', 'ACCEPTED', 'PREPARING'];

/** Status an order should have after `m` simulated minutes. */
export function statusAt(o: { prep_min: number; eta_min: number }, m: number) {
  if (m >= o.eta_min) return 'DELIVERED';
  if (m >= o.prep_min + 3) return 'OUT_FOR_DELIVERY';
  if (m >= 3) return 'PREPARING';
  if (m >= 1) return 'ACCEPTED';
  return 'PLACED';
}

export const rank = (s: string) => STAGES.indexOf(s as any);
