export type User = { id: number; name: string; diet: string; allergens: string[]; city: string; budget: number };

export type ToolEvent = { id: string; name: string; input?: any; output?: any };

export type ChatMessage = {
  role: 'user' | 'assistant';
  text: string;
  tools: ToolEvent[];
  preview?: any;
  order?: any;
  meta?: any;
  error?: string;
  /** Transient notice, e.g. queued behind the Gemini rate limit. */
  status?: string;
};

export type CartItem = { dish_id: string; name: string; price: number; qty: number; line_total: number; diet: string };

export type Cart = {
  restaurant: { restaurant_id: string; name: string; open_now: boolean } | null;
  items: CartItem[];
  subtotal: number;
  item_count: number;
  within_budget?: boolean;
};

export type OrderSummary = { order_id: string; status: string; total: number; restaurant: string; placed_at: string };

export type ProfileInput = { name?: string; email?: string; password?: string; diet: string; allergens: string[]; city: string; budget: number };
