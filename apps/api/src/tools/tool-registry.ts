/* The single tool registry, shared by the MCP server and the Genie agent. */
import { z } from 'zod';
import { ToolError } from '../common/errors';
import { User } from '../common/types';
import { getMenu, searchRestaurants } from '../catalog/catalog.service';
import { addItemsToCart, clearCart, updateCartItem, viewCart } from '../cart/cart.service';
import { cancelOrder, placeOrder, previewOrder, trackOrder } from '../orders/orders.service';

export type ToolDef = {
  description: string;
  shape: z.ZodRawShape;
  run: (u: User, args: any) => Promise<any>;
  /** The cart changed, so UIs should refresh and any earlier preview is stale. */
  mutatesCart?: boolean;
};

export const TOOLS: Record<string, ToolDef> = {
  search_restaurants: {
    description: "Search restaurants in a city (defaults to the user's city). Results only count dishes that fit the user's diet and allergens, and include open_now, ETA and top matching dishes with dish_ids.",
    shape: {
      query: z.string().optional().describe('Dish, cuisine or restaurant name, e.g. "paneer", "biryani", "dosa"'),
      city: z.string().optional(),
      cuisine: z.string().optional(),
      max_price: z.number().optional().describe('Max price per dish in rupees'),
      open_now: z.boolean().optional().describe('Only open restaurants'),
      limit: z.number().optional(),
    },
    run: searchRestaurants,
  },
  get_menu: {
    description: 'Get a restaurant menu. By default only dishes safe for the user (diet + allergens) are returned. Descriptions marked [withheld] were untrusted.',
    shape: { restaurant_id: z.string(), query: z.string().optional().describe('Filter dishes by text'), include_unsafe: z.boolean().optional() },
    run: getMenu,
  },
  add_to_cart: {
    description:
      "Add dishes to the cart: one (dish_id, qty) or several at once (items). Each dish is blocked if it violates the user's diet/allergens, " +
      'is unavailable, or its restaurant is closed; the cart holds one restaurant (pass replace_cart=true only after the user agrees). ' +
      'Set preview=true when the user wants to order: the response then also includes the order preview with its confirmation_id.',
    shape: {
      dish_id: z.string().optional(),
      qty: z.number().int().optional(),
      notes: z.string().optional(),
      items: z.array(z.object({ dish_id: z.string(), qty: z.number().int().optional(), notes: z.string().optional() })).optional()
        .describe('Add several dishes in one call'),
      replace_cart: z.boolean().optional(),
      preview: z.boolean().optional().describe('Also price the cart and return a confirmation_id (same as preview_order)'),
    },
    run: async (u, a) => {
      const result: any = await addItemsToCart(u, a);
      if (a.preview && !result.failed) {
        try { result.preview = await previewOrder(u, {}); } catch (e) {
          if (!(e instanceof ToolError)) throw e;
          result.preview_error = { code: e.code, message: e.message };
        }
      }
      return result;
    },
    mutatesCart: true,
  },
  update_cart_item: {
    description: 'Change the quantity of a cart item (qty 0 removes it) or its notes.',
    shape: { dish_id: z.string(), qty: z.number().int(), notes: z.string().optional() },
    run: updateCartItem,
    mutatesCart: true,
  },
  clear_cart: { description: 'Remove everything from the cart.', shape: {}, run: (u) => clearCart(u), mutatesCart: true },
  view_cart: { description: 'Show the current cart with subtotal.', shape: {}, run: (u) => viewCart(u) },
  preview_order: {
    description: 'Price the cart (subtotal, fees, taxes, total, ETA) and return a confirmation_id valid for 5 minutes. Show it to the user and wait for an explicit yes.',
    shape: { address: z.string().optional() },
    run: previewOrder,
  },
  place_order: {
    description: 'Place the order. Requires a valid, unexpired, unused confirmation_id from preview_order for the unchanged cart. Orders over ₹2000 also need high_value_ack=true after a second user confirmation.',
    shape: { confirmation_id: z.string(), high_value_ack: z.boolean().optional() },
    run: placeOrder,
    mutatesCart: true,
  },
  track_order: {
    description: 'Track an order (latest if order_id omitted): status, timeline, ETA remaining.',
    shape: { order_id: z.string().optional() },
    run: trackOrder,
  },
  cancel_order: {
    description: 'Cancel an order before it is out for delivery.',
    shape: { order_id: z.string(), reason: z.string().optional() },
    run: cancelOrder,
  },
};

/** Validates input and runs a tool. Expected failures come back as {error:{code,message}} rather than throwing. */
export async function runTool(name: string, u: User, args: unknown) {
  const def = TOOLS[name];
  if (!def) return { error: { code: 'UNKNOWN_TOOL', message: name } };
  const parsed = z.object(def.shape).safeParse(args ?? {});
  if (!parsed.success) return { error: { code: 'BAD_INPUT', message: parsed.error.message } };
  try {
    return await def.run(u, parsed.data);
  } catch (e: any) {
    if (e instanceof ToolError) return { error: { code: e.code, message: e.message, ...e.extra } };
    console.error(`tool ${name}:`, e);
    return { error: { code: 'INTERNAL', message: 'Unexpected error' } };
  }
}
