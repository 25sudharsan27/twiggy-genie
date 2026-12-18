import { useState } from 'react';
import type { ToolEvent } from '../types';

/** Visible tool calls: pending ⏳, ok ✓, blocked ⛔. Click a chip to see its input/output. */
export function ToolTrace({ tools }: { tools: ToolEvent[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!tools.length) return null;
  return (
    <div className="tools">
      {tools.map((t, i) => {
        const state = t.output ? (t.output.error ? 'bad' : 'ok') : 'run';
        const icon = { bad: '⛔', ok: '✓', run: '⏳' }[state];
        return (
          <div key={t.id + i} className={'tool ' + state} onClick={() => setOpen(open === i ? null : i)}>
            <span>{icon} {t.name}</span>
            {t.output?.error && <small> {t.output.error.code}</small>}
            {open === i && <pre>{JSON.stringify({ input: t.input, output: t.output }, null, 2)}</pre>}
          </div>
        );
      })}
    </div>
  );
}
