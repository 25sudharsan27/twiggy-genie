import { tool } from 'ai';
import { z } from 'zod';
import { User } from '../common/types';
import { viewCart } from '../cart/cart.service';
import { runTool, TOOLS } from '../tools/tool-registry';
import { YesGate } from './yes-gate';

type Emit = (event: string, data: unknown) => void;

/** What happened during this turn; lets the controller stop early and write the reply itself. */
export type TurnOutcome = { preview?: any; order?: any; toolCalls: number };

/** Wraps the shared registry as AI SDK tools, adding the yes-gate and live UI events (cart, preview, order). */
export function buildAgentTools(user: User, gate: YesGate, emit: Emit, outcome: TurnOutcome) {
  const tools: Record<string, any> = {};
  for (const [name, def] of Object.entries(TOOLS)) {
    tools[name] = tool({
      description: def.description,
      inputSchema: z.object(def.shape),
      execute: async (args: any) => {
        outcome.toolCalls++;
        if (name === 'place_order') {
          const blocked = gate.check(args.confirmation_id);
          if (blocked) return blocked;
          args = { ...args, high_value_ack: gate.highValue };
        }
        const out = await runTool(name, user, args);
        if (out?.error) {
          if (def.mutatesCart) emit('cart', await viewCart(user));
          return out;
        }

        // add_to_cart(preview=true) returns the preview inline; preview_order returns it directly.
        const preview = name === 'preview_order' ? out : name === 'add_to_cart' ? out.preview : undefined;
        if (name === 'place_order') {
          gate.onPlaced();
          outcome.order = out;
          emit('order', out);
        } else if (def.mutatesCart) {
          gate.onCartChanged();
        }
        if (preview) {
          gate.onPreview(preview.confirmation_id, preview.requires_high_value_ack);
          outcome.preview = preview;
          emit('preview', preview);
        }
        if (def.mutatesCart || preview) emit('cart', await viewCart(user));
        return out;
      },
    });
  }
  return tools;
}

/** Stop the tool loop as soon as a preview is shown or an order placed: the server writes that reply (saves a model call). */
export const stopAfterPreviewOrOrder = (outcome: TurnOutcome) => () => !!(outcome.preview || outcome.order);

export function previewReply(p: any) {
  const items = p.items.map((i: any) => `${i.qty} × ${i.name}`).join(', ');
  const warnings = (p.warnings || []).filter((w: string) => !w.startsWith('High-value')); // high value is explained below
  const lines = [
    `Here's your order from ${p.restaurant.name}: ${items}.`,
    `Total ₹${p.total} (incl. delivery ₹${p.delivery_fee} + taxes ₹${p.taxes}), arriving in ~${p.eta_minutes} min.`,
    ...warnings.map((w: string) => `⚠ ${w}`),
    ...(p.requires_high_value_ack ? ["This is above ₹2,000, so I'll ask you to confirm twice."] : []),
    'Shall I place it?',
  ];
  return lines.join('\n');
}

export const orderReply = (o: any) =>
  `Order placed! 🎉 ${o.order_id} from ${o.restaurant}, ₹${o.total}, arriving in ~${o.eta_minutes} min. You can follow it live in the Orders panel.`;
