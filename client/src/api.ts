import type { Admin, AdminAuthResponse, ApiError, AuthResponse, Customer, Order, Product } from './types';

async function request<T>(url: string, init?: RequestInit, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  new Headers(init?.headers).forEach((value, key) => { headers[key] = value; });
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    ...init,
    headers,
  });
  const body = response.status === 204 ? undefined : await response.json() as T & ApiError;
  if (!response.ok) throw new Error(body?.error?.message ?? `Request failed (${response.status}).`);
  return body as T;
}

export const api = {
  products: () => request<Product[]>('/api/products'),
  login: (email: string, password: string) => request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: (token: string) => request<Customer>('/api/auth/me', undefined, token),
  logout: (token: string) => request<void>('/api/auth/logout', { method: 'POST' }, token),
  orders: (token: string) => request<Order[]>('/api/orders', undefined, token),
  order: (id: string, token: string) => request<Order>(`/api/orders/${id}`, undefined, token),
  createOrder: (token: string, payload: { email: string; items: { productId: string; quantity: number }[]; couponCode?: string }) =>
    request<Order>('/api/orders', { method: 'POST', body: JSON.stringify(payload) }, token),
  pay: (id: string, outcome: 'succeeded' | 'failed', token: string) =>
    request<Order>(`/api/orders/${id}/payment-attempts`, { method: 'POST', body: JSON.stringify({ outcome }) }, token),
  refund: (id: string, token: string) => request<Order>(`/api/orders/${id}/refunds`, { method: 'POST', body: '{}' }, token),
  simulateEmailFailures: (count: number, token: string) =>
    request<{ nextDeliveryFailures: number }>('/api/simulator/email-failures', { method: 'POST', body: JSON.stringify({ count }) }, token),
  adminLogin: (email: string, password: string) => request<AdminAuthResponse>('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  adminMe: (token: string) => request<Admin>('/api/admin/me', undefined, token),
  adminLogout: (token: string) => request<void>('/api/admin/logout', { method: 'POST' }, token),
  adminCustomers: (token: string) => request<Customer[]>('/api/admin/customers', undefined, token),
  adminOrders: (token: string) => request<Order[]>('/api/admin/orders', undefined, token),
  adminOrder: (id: string, token: string) => request<Order>(`/api/admin/orders/${id}`, undefined, token),
  adminProducts: (token: string) => request<Product[]>('/api/admin/products', undefined, token),
};
