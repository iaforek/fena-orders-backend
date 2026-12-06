import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { HttpError, badRequest, notFound } from './errors';
import {
  createOrder, getOrder, listDemoCustomers, listOrders, listProducts,
  recordPaymentAttempt, requestFullRefund,
} from './orderService';
import { simulateNextEmailFailures } from './workers';

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const asyncHandler = (handler: AsyncHandler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export const app = express();
const routeId = (value: string | string[] | undefined): string => Array.isArray(value) ? value[0] : value ?? '';
app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', database: 'sqlite-memory' }));
app.get('/api/products', asyncHandler(async (_req, res) => res.json(await listProducts())));
app.get('/api/demo/customers', asyncHandler(async (_req, res) => res.json(await listDemoCustomers())));

app.post('/api/orders', asyncHandler(async (req, res) => {
  const order = await createOrder(req.body);
  res.status(201).json(order);
}));
app.get('/api/orders', asyncHandler(async (req, res) => {
  const email = typeof req.query.email === 'string' ? req.query.email : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json(await listOrders({ email, status }));
}));
app.get('/api/orders/:id', asyncHandler(async (req, res) => res.json(await getOrder(routeId(req.params.id)))));
app.post('/api/orders/:id/payment-attempts', asyncHandler(async (req, res) => {
  res.json(await recordPaymentAttempt(routeId(req.params.id), req.body));
}));
app.post('/api/orders/:id/refunds', asyncHandler(async (req, res) => {
  res.json(await requestFullRefund(routeId(req.params.id)));
}));

// Local assessment helper: the next N simulated email deliveries fail, then retry normally.
app.post('/api/simulator/email-failures', asyncHandler(async (req, res) => {
  const failures = Number(req.body?.count);
  if (!Number.isInteger(failures) || failures < 0 || failures > 20) throw badRequest('count must be a whole number between 0 and 20.');
  simulateNextEmailFailures(failures);
  res.json({ nextDeliveryFailures: failures });
}));

app.use((_req, _res, next) => next(notFound('API route not found.')));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' && error.status < 500) {
    res.status(error.status).json({ error: { code: 'BAD_REQUEST', message: 'Request body could not be parsed.' } });
    return;
  }
  console.error(error);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' } });
});
