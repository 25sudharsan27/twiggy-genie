/* Order confirmation rules: explicit "yes" detection and the high-value re-ask. */

export const HIGH_VALUE_THRESHOLD = 2000;
export const CONFIRMATION_TTL_SEC = 300;

const YES_RE = /^\s*(yes|yess+|yeah|yep|y|ok|okay|sure|confirm(ed)?|go ahead|place (it|the order)|do it|haan|haa|ha|han|ji|ji haan|theek hai|thik hai|kar do|order (kar|karo) do)\b/i;
const NO_RE = /\b(no|nope|nahi|nahin|cancel|wait|stop|don'?t|change)\b/i;

/** True only for a clear yes (English or Hinglish) with no hedging words. */
export const isAffirmative = (text: string) => YES_RE.test(text || '') && !NO_RE.test(text || '');
