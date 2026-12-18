import type { ChatMessage } from '../types';

export type GenieEvent = { event: string; data: any };

/**
 * Turns the UI transcript into API history. Tool calls are folded into a compact <tool_log>
 * so the next turn still knows dish_ids, confirmation ids and order ids.
 */
export function toHistory(msgs: ChatMessage[]) {
  return msgs
    .filter((m) => m.text || m.tools.length)
    .map((m) => ({
      role: m.role,
      content:
        m.role === 'user'
          ? m.text
          : (m.text || '(tool calls only)') +
            (m.tools.length
              ? `\n<tool_log>${m.tools.map((t) => `${t.name}(${JSON.stringify(t.input)}) -> ${JSON.stringify(t.output).slice(0, 900)}`).join('\n')}</tool_log>`
              : ''),
    }));
}

/** POSTs a chat turn and yields each Server-Sent Event as it arrives. */
export async function* streamGenie(token: string, history: ReturnType<typeof toHistory>): AsyncGenerator<GenieEvent> {
  const res = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ messages: history }),
  });
  if (!res.ok || !res.body) throw new Error(`Genie request failed (${res.status})`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      const event = /event: (.*)/.exec(chunk)?.[1];
      const raw = /data: (.*)/s.exec(chunk)?.[1];
      if (event && raw) yield { event, data: JSON.parse(raw) };
    }
  }
}
