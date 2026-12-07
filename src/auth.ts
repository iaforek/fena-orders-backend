import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { Customer } from './models';
import { badRequest, unauthorized } from './errors';

export interface AuthContext { customerId: string; email: string }
declare global {
  namespace Express {
    interface Request { auth?: AuthContext }
  }
}

// Local demo sessions are process-memory only and expire when the API restarts.
const sessions = new Map<string, AuthContext>();

export function toPublicCustomer(customer: Customer) {
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    deliveryCountry: customer.deliveryCountry,
    orderCurrency: customer.orderCurrency,
    completedOrdersCount: customer.completedOrdersCount,
    abandonedOrdersCount: customer.abandonedOrdersCount,
  };
}

export async function login(emailValue: unknown, passwordValue: unknown) {
  if (typeof emailValue !== 'string' || !emailValue.trim() || typeof passwordValue !== 'string' || !passwordValue) {
    throw badRequest('Email and password are required.');
  }
  const email = emailValue.trim().toLowerCase();
  const customer = await Customer.findOne({ where: { email } });
  if (!customer || customer.password !== passwordValue) throw unauthorized('Email or password is incorrect.');
  const token = randomUUID();
  sessions.set(token, { customerId: customer.id, email: customer.email });
  return { token, customer: toPublicCustomer(customer) };
}

export async function currentCustomer(context: AuthContext) {
  const customer = await Customer.findByPk(context.customerId);
  if (!customer) throw unauthorized('This login session is no longer valid.');
  return toPublicCustomer(customer);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authorization = req.header('authorization');
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  const context = match ? sessions.get(match[1]) : undefined;
  if (!context) {
    next(unauthorized('Please log in to continue.'));
    return;
  }
  req.auth = context;
  next();
}

export function logout(tokenValue: unknown): void {
  if (typeof tokenValue === 'string') sessions.delete(tokenValue);
}

export function tokenFromRequest(req: Request): string | undefined {
  const match = req.header('authorization')?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}
