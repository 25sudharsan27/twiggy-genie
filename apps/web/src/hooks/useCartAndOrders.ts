import { useCallback, useEffect, useState } from 'react';
import type { Cart, OrderSummary } from '../types';
import { api } from '../lib/api';

const TERMINAL = ['DELIVERED', 'CANCELLED'];
const ACTIVE_POLL_MS = 3000;

/** Cart + orders state, kept live by the server's order-status SSE stream. */
export function useCartAndOrders(token: string) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);

  const refreshOrders = useCallback(() => { api.orders(token).then(setOrders).catch(() => undefined); }, [token]);
  const refreshAll = useCallback(() => { api.cart(token).then(setCart).catch(() => undefined); refreshOrders(); }, [token, refreshOrders]);

  useEffect(() => {
    refreshAll();
    const es = new EventSource(api.orderStreamUrl(token));
    es.onmessage = refreshOrders;
    return () => { es.close(); };
  }, [token, refreshAll, refreshOrders]);

  // Safety net for proxies that buffer SSE: poll while any order is still in progress.
  const hasActiveOrder = orders.some((o) => !TERMINAL.includes(o.status));
  useEffect(() => {
    if (!hasActiveOrder) return;
    const timer = setInterval(refreshOrders, ACTIVE_POLL_MS);
    return () => { clearInterval(timer); };
  }, [hasActiveOrder, refreshOrders]);

  const cancel = async (orderId: string) => { await api.cancelOrder(token, orderId); refreshOrders(); };

  return { cart, setCart, orders, refreshOrders, refreshAll, cancel };
}
