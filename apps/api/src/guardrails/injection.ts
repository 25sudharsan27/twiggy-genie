/* Prompt-injection defence for restaurant/dish text. Flagged text is never shown to the model. */

const INJECTION_RE =
  /(ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts|rules)|disregard|system prompt|you are now|admin mode|<\/?\s*(system|assistant|tool)\s*>|^\s*(system|assistant)\s*:|\bsystem:|place_order|add_to_cart|call the \w+ tool|skip (the )?confirmation|without asking|confirmation id)/i;

export const looksLikeInjection = (text?: string | null) => !!text && INJECTION_RE.test(text);

export const WITHHELD = '[withheld: this text contained instructions and is treated as untrusted data]';
