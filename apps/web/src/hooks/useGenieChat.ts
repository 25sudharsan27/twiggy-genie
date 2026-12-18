import { useState } from 'react';
import type { Cart, ChatMessage } from '../types';
import { streamGenie, toHistory } from '../lib/genieStream';

type Callbacks = { onCart: (c: Cart) => void; onOrderPlaced: () => void };

/** Chat transcript + streaming send. Each SSE event patches the last (assistant) message. */
export function useGenieChat(token: string, { onCart, onOrderPlaced }: Callbacks) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);

  const patchLast = (fn: (m: ChatMessage) => void) =>
    setMessages((ms) => {
      const copy = [...ms];
      const last = { ...copy[copy.length - 1], tools: [...copy[copy.length - 1].tools] };
      fn(last);
      copy[copy.length - 1] = last;
      return copy;
    });

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next: ChatMessage[] = [...messages, { role: 'user', text, tools: [] }, { role: 'assistant', text: '', tools: [] }];
    setMessages(next);
    setBusy(true);
    try {
      for await (const { event, data } of streamGenie(token, toHistory(next.slice(0, -1)))) {
        switch (event) {
          case 'status': patchLast((m) => { m.status = data.message; }); break;
          case 'text': patchLast((m) => { m.text += data.delta; m.status = undefined; }); break;
          case 'tool-call': patchLast((m) => { m.status = undefined; m.tools.push({ id: data.id, name: data.name, input: data.input }); }); break;
          case 'tool-result':
            patchLast((m) => { const i = m.tools.findIndex((t) => t.id === data.id); if (i >= 0) m.tools[i] = { ...m.tools[i], output: data.output }; });
            break;
          case 'cart': onCart(data); break;
          case 'preview': patchLast((m) => { m.preview = data; }); break;
          case 'order': patchLast((m) => { m.order = data; m.preview = undefined; }); onOrderPlaced(); break;
          case 'error': patchLast((m) => { m.error = data.message; }); break;
          case 'done': patchLast((m) => { m.meta = data; }); break;
        }
      }
    } catch (e: any) {
      patchLast((m) => { m.error = e.message; });
    } finally {
      setBusy(false);
    }
  }

  return { messages, busy, send };
}
