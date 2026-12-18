import type { ChatMessage } from '../types';
import { OrderPreviewCard } from './OrderPreviewCard';
import { ToolTrace } from './ToolTrace';

type Props = { message: ChatMessage; isLast: boolean; busy: boolean; onSend: (text: string) => void };

export function MessageBubble({ message: m, isLast, busy, onSend }: Props) {
  const thinking = !m.text && m.role === 'assistant' && busy && isLast;
  return (
    <div className={'bubble ' + m.role}>
      <ToolTrace tools={m.tools} />
      {m.text && <div className="text">{m.text}</div>}
      {thinking && <div className="typing">●●●</div>}
      {m.status && busy && isLast && <div className="queue">⏳ {m.status}</div>}
      {m.preview && (
        <OrderPreviewCard preview={m.preview} showActions={isLast && !busy} onConfirm={() => onSend('Yes, place it')} onDecline={() => onSend('No, wait')} />
      )}
      {m.order && <div className="placed">✅ Order {m.order.order_id} placed · ₹{m.order.total} · ETA {m.order.eta_minutes} min</div>}
      {m.error && <div className="err">{m.error}</div>}
      {m.meta?.latencyMs > 0 && (
        <div className="meta">{m.meta.toolCalls} tool calls · {(m.meta.latencyMs / 1000).toFixed(1)}s · {(m.meta.inputTokens || 0) + (m.meta.outputTokens || 0)} tokens</div>
      )}
    </div>
  );
}
