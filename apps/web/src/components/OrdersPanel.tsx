import type { OrderSummary } from '../types';
import { CANCELLABLE, ORDER_STAGES } from '../constants';

type Props = { orders: OrderSummary[]; onCancel: (orderId: string) => void };

/** Recent orders with a live stage bar (updated over SSE) and a cancel button while allowed. */
export function OrdersPanel({ orders, onCancel }: Props) {
  if (!orders.length) return null;
  return (
    <div className="card">
      <h3>📦 Orders</h3>
      {orders.slice(0, 4).map((o) => {
        const reached = ORDER_STAGES.indexOf(o.status);
        return (
          <div key={o.order_id} className="order">
            <div className="row"><b>{o.restaurant}</b><span>₹{o.total}</span></div>
            {o.status === 'CANCELLED' ? (
              <div className="warnline">Cancelled</div>
            ) : (
              <div className="stages">
                {ORDER_STAGES.map((s, i) => <span key={s} className={i <= reached ? 'done' : ''} title={s}>{s.replace(/_/g, ' ').toLowerCase()}</span>)}
              </div>
            )}
            {CANCELLABLE.includes(o.status) && <button className="link" onClick={() => onCancel(o.order_id)}>Cancel</button>}
          </div>
        );
      })}
    </div>
  );
}
