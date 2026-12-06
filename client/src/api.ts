import type { ApiError, Customer, Order, Product } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await response.json() as T & ApiError;
  if (!response.ok) throw new Error(body.error?.message ?? `Request failed (${response.status}).`);
  return body;
}

export const api = {
  products: () => request<Product[]>('/api/products'),
  customers: () => request<Customer[]>('/api/demo/customers'),
  orders: (email: string) => request<Order[]>(`/api/orders?email=${encodeURIComponent(email)}`),
  order: (id: string) => request<Order>(`/api/orders/${id}`),
  createOrder: (payload: { email: string; items: { productId: string; quantity: number }[]; couponCode?: string }) =>
    request<Order>('/api/orders', { method: 'POST', body: JSON.stringify(payload) }),
  pay: (id: string, outcome: 'succeeded' | 'failed') =>
    request<Order>(`/api/orders/${id}/payment-attempts`, { method: 'POST', body: JSON.stringify({ outcome }) }),
  refund: (id: string) => request<Order>(`/api/orders/${id}/refunds`, { method: 'POST', body: '{}' }),
  simulateEmailFailures: (count: number) =>
    request<{ nextDeliveryFailures: number }>('/api/simulator/email-failures', { method: 'POST', body: JSON.stringify({ count }) }),
};
