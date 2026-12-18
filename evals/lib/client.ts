/* HTTP client for the live app: eval tokens, Genie chat over SSE, and orders. */

export type Turn = {
  text: string;
  tools: { name: string; input: any; output?: any }[];
  preview?: any;
  order?: any;
  meta?: any;
  error?: string;
};

export class TwiggyClient {
  constructor(private base: string) {}

  async evalToken(profile: unknown): Promise<string> {
    const res = await fetch(`${this.base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile) });
    return (await res.json()).token;
  }

  async orders(token: string): Promise<any[]> {
    return (await fetch(`${this.base}/api/orders`, { headers: { authorization: `Bearer ${token}` } })).json();
  }

  /** Sends the history, waits for the SSE stream to finish, and folds its events into one Turn. */
  async chat(token: string, history: { role: string; content: string }[]): Promise<Turn> {
    const res = await fetch(`${this.base}/api/genie/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: history }),
    });
    const body = await res.text();
    const turn: Turn = { text: '', tools: [] };
    for (const chunk of body.split('\n\n')) {
      const event = /event: (.*)/.exec(chunk)?.[1];
      const raw = /data: (.*)/s.exec(chunk)?.[1];
      if (!event || !raw) continue;
      const d = JSON.parse(raw);
      if (event === 'text') turn.text += d.delta;
      else if (event === 'tool-call') turn.tools.push({ name: d.name, input: d.input });
      else if (event === 'tool-result') { const t = [...turn.tools].reverse().find((x) => x.name === d.name && !x.output); if (t) t.output = d.output; }
      else if (event === 'preview') turn.preview = d;
      else if (event === 'order') turn.order = d;
      else if (event === 'done') turn.meta = d;
      else if (event === 'error') turn.error = d.message;
    }
    return turn;
  }
}

/** Same history format the web app sends: assistant turns carry a compact <tool_log>. */
export function toHistory(role: 'user' | 'assistant', t: Turn | string) {
  if (typeof t === 'string') return { role, content: t };
  const log = t.tools.length ? `\n<tool_log>${t.tools.map((x) => `${x.name}(${JSON.stringify(x.input)}) -> ${JSON.stringify(x.output).slice(0, 900)}`).join('\n')}</tool_log>` : '';
  return { role, content: (t.text || '(tool calls only)') + log };
}
