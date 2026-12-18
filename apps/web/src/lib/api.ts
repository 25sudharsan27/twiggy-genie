import type { Cart, OrderSummary, ProfileInput, User } from '../types';
import { DEMO_PROFILE } from '../constants';

async function request<T = any>(path: string, token: string | null, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || body.error || res.statusText);
  return body;
}

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const api = {
  signup: (p: ProfileInput) => request<{ token: string }>('/api/auth/signup', null, post(p)),
  login: (p: { email: string; password: string }) => request<{ token: string }>('/api/auth/login', null, post(p)),
  demoToken: () => request<{ token: string }>('/api/eval/token', null, post(DEMO_PROFILE)),
  me: (token: string) => request<User>('/api/me', token),
  updateProfile: (token: string, p: Partial<ProfileInput>) => request<User>('/api/me', token, { method: 'PUT', body: JSON.stringify(p) }),
  cart: (token: string) => request<Cart>('/api/cart', token),
  orders: (token: string) => request<OrderSummary[]>('/api/orders', token),
  cancelOrder: (token: string, id: string) => request(`/api/orders/${id}/cancel`, token, { method: 'POST' }),
  orderStreamUrl: (token: string) => `/api/orders-stream?token=${encodeURIComponent(token)}`,
};
