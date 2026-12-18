import { tool } from 'ai';
import { z } from 'zod';
import { User } from '../common/types';
import { viewCart } from '../cart/cart.service';
import { runTool, TOOLS } from '../tools/tool-registry';
import { YesGate } from './yes-gate';

type Emit = (event: string, data: unknown) => void;

/** Wraps the shared registry as AI SDK tools, adding the yes-gate and live UI events (cart, preview, order). */
export function buildAgentTools(user: User, gate: YesGate, emit: Emit, onCall: () => void) {
  const tools: Record<string, any> = {};
  for (const [name, def] of Object.entries(TOOLS)) {
    tools[name] = tool({
      description: def.description,
      inputSchema: z.object(def.shape),
      execute: async (args: any) => {
        onCall();
        if (name === 'place_order') {
          const blocked = gate.check(args.confirmation_id);
          if (blocked) return blocked;
          args = { ...args, high_value_ack: gate.highValue };
        }
        const out = await runTool(name, user, args);
        const ok = !out?.error;

        if (ok && name === 'preview_order') gate.onPreview(out.confirmation_id, out.requires_high_value_ack);
        else if (ok && name === 'place_order') gate.onPlaced();
        else if (ok && def.mutatesCart) gate.onCartChanged();

        if (def.mutatesCart || name === 'preview_order') emit('cart', await viewCart(user));
        if (ok && name === 'preview_order') emit('preview', out);
        if (ok && name === 'place_order') emit('order', out);
        return out;
      },
    });
  }
  return tools;
}
