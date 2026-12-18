/* Opening hours in IST. Closed restaurants cannot take orders. */

type Hours = { open_min: number; close_min: number; temporarily_closed?: boolean };

/** Minutes since midnight in IST (UTC+5:30). */
export const istMinutes = (d = new Date()) => (d.getUTCHours() * 60 + d.getUTCMinutes() + 330) % 1440;

export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function isOpen(r: Hours, now = istMinutes()) {
  if (r.temporarily_closed) return false;
  const { open_min: open, close_min: close } = r;
  if (open === close) return true; // 24 hours
  return open < close ? now >= open && now < close : now >= open || now < close; // crosses midnight
}

export function hoursText(r: Hours) {
  if (r.temporarily_closed) return 'temporarily closed';
  return r.open_min === r.close_min ? 'open 24 hours' : `${hhmm(r.open_min)}–${hhmm(r.close_min)} IST`;
}
