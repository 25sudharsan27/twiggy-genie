import { useCallback, useEffect, useState } from 'react';
import type { Cart, OrderSummary } from '../types';
import { api } from '../lib/api';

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

  const cancel = async (orderId: string) => { await api.cancelOrder(token, orderId); refreshOrders(); };

  return { cart, setCart, orders, refreshOrders, refreshAll, cancel };
}
