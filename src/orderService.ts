import { Op, Transaction } from 'sequelize';
import { config } from './config';
import { sequelize } from './db';
import { badRequest, conflict, notFound } from './errors';
import {
  Customer, DiscountCoupon, EmailOutbox, Order, OrderItem, PaymentAttempt, Product, Refund,
} from './models';

type RequestedLine = { productId: string; quantity: number };
type CreateOrderInput = { email: string; items: RequestedLine[]; couponCode?: string };
type PaymentInput = { outcome: 'succeeded' | 'failed' };

function assertLineItems(items: unknown): asserts items is RequestedLine[] {
  if (!Array.isArray(items) || items.length === 0) throw badRequest('Add at least one product to the order.');
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item.productId !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1) {
      throw badRequest('Each item needs a productId and a positive whole-number quantity.');
    }
    if (seen.has(item.productId)) throw badRequest('Each product may appear only once; combine its quantity.');
    seen.add(item.productId);
  }
}

async function expireOrder(order: Order, transaction: Transaction): Promise<void> {
  if (order.status !== 'pending_payment') return;
  order.status = 'expired';
  order.paymentStatus = 'expired';
  await order.save({ transaction });
  const customer = await Customer.findByPk(order.customerId, { transaction });
  if (customer) {
    customer.abandonedOrdersCount += 1;
    await customer.save({ transaction });
  }
}

export async function listProducts() {
  const products = await Product.findAll({ order: [['name', 'ASC']] });
  return products.map((product) => ({
    id: product.id,
    name: product.name,
    shortDescription: product.shortDescription,
    category: product.category,
    inStock: product.inStock,
    availableStock: product.inStock,
    allowSellingWhenOutOfStock: product.allowSellingWhenOutOfStock,
    priceList: { gbpMinor: product.gbpMinor, eurMinor: product.eurMinor },
  }));
}

export async function listDemoCustomers() {
  return Customer.findAll({ attributes: ['id', 'name', 'email', 'deliveryCountry', 'orderCurrency'] });
}

export async function createOrder(input: CreateOrderInput, authenticatedCustomerId: string): Promise<Order> {
  if (!input || typeof input !== 'object') throw badRequest('A JSON order payload is required.');
  if (typeof input.email !== 'string' || !input.email.trim()) throw badRequest('Customer email is required.');
  if (input.couponCode !== undefined && typeof input.couponCode !== 'string') throw badRequest('couponCode must be a string.');
  assertLineItems(input.items);
  const email = input.email.trim().toLowerCase();

  return sequelize.transaction(async (transaction) => {
    const customer = await Customer.findByPk(authenticatedCustomerId, { transaction });
    if (!customer) throw notFound('No existing customer has that email address.');
    if (customer.email.toLowerCase() !== email) throw badRequest('The checkout email must match the logged-in customer.');

    let coupon: DiscountCoupon | null = null;
    if (input.couponCode?.trim()) {
      coupon = await DiscountCoupon.findOne({
        where: { code: input.couponCode.trim().toUpperCase(), expired: false },
        include: [{ model: Customer, as: 'customers', where: { id: customer.id }, through: { attributes: [] } }],
        transaction,
      });
      if (!coupon) throw badRequest('That coupon is invalid, expired, or not assigned to this customer.');
      if (coupon.discountPercentage < 0 || coupon.discountPercentage > 100) throw badRequest('Coupon discount is outside the supported range.');
    }

    const productIds = input.items.map((item) => item.productId);
    const products = await Product.findAll({ where: { id: { [Op.in]: productIds } }, transaction });
    const byId = new Map(products.map((product) => [product.id, product]));
    if (products.length !== productIds.length) throw notFound('One or more selected products do not exist.');

    const rawLines = input.items.map((requested) => {
      const product = byId.get(requested.productId)!;
      if (product.inStock < requested.quantity && !product.allowSellingWhenOutOfStock) {
        throw conflict(`${product.name} does not have enough available stock.`);
      }
      const unitPriceMinor = customer.orderCurrency === 'GBP' ? product.gbpMinor : product.eurMinor;
      if (unitPriceMinor === null || unitPriceMinor === undefined) {
        throw badRequest(`${product.name} does not have a price in ${customer.orderCurrency}.`);
      }
      if (!Number.isSafeInteger(unitPriceMinor * requested.quantity)) throw badRequest('Order amount exceeds the supported range.');
      return {
        product, quantity: requested.quantity, unitPriceMinor,
        lineSubtotalMinor: unitPriceMinor * requested.quantity,
      };
    });

    const eligibleLines = rawLines.filter((line) => !coupon || coupon.category === null || line.product.category === coupon!.category);
    if (coupon && eligibleLines.length === 0) throw badRequest('The coupon does not apply to any product in this order.');
    const discountBps = coupon ? Math.round(coupon.discountPercentage * 100) : 0;
    const vatBps = Math.round(config.vatPercent[customer.deliveryCountry] * 100);
    const lines = rawLines.map((line) => {
      const eligible = eligibleLines.includes(line);
      const lineDiscountMinor = eligible ? Math.round((line.lineSubtotalMinor * discountBps) / 10_000) : 0;
      const taxableMinor = line.lineSubtotalMinor - lineDiscountMinor;
      const lineTaxMinor = Math.round((taxableMinor * vatBps) / 10_000);
      return { ...line, lineDiscountMinor, lineTaxMinor, lineTotalMinor: taxableMinor + lineTaxMinor };
    });

    const subtotalMinor = lines.reduce((sum, line) => sum + line.lineSubtotalMinor, 0);
    const discountMinor = lines.reduce((sum, line) => sum + line.lineDiscountMinor, 0);
    const taxMinor = lines.reduce((sum, line) => sum + line.lineTaxMinor, 0);
    const totalMinor = subtotalMinor - discountMinor + taxMinor;
    const now = new Date();
    const order = await Order.create({
      customerId: customer.id, customerEmail: customer.email, deliveryCountry: customer.deliveryCountry,
      currency: customer.orderCurrency, status: 'pending_payment', paymentStatus: 'pending',
      couponCode: coupon?.code ?? null, subtotalMinor, discountMinor,
      taxRatePercent: config.vatPercent[customer.deliveryCountry], taxMinor, totalMinor,
      expiresAt: new Date(now.getTime() + config.orderExpiryMinutes * 60_000), paidAt: null,
    }, { transaction });

    for (const line of lines) {
      await OrderItem.create({
        orderId: order.id, productId: line.product.id, productName: line.product.name,
        category: line.product.category, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor,
        lineSubtotalMinor: line.lineSubtotalMinor, lineDiscountMinor: line.lineDiscountMinor,
        lineTaxMinor: line.lineTaxMinor, lineTotalMinor: line.lineTotalMinor,
      }, { transaction });
    }
    return getOrder(order.id, transaction);
  });
}

export async function getOrder(id: string, transaction?: Transaction, authenticatedCustomerId?: string): Promise<Order> {
  const where = authenticatedCustomerId ? { id, customerId: authenticatedCustomerId } : { id };
  const order = await Order.findOne({
    where,
    include: [
      { model: OrderItem, as: 'items' },
      { model: PaymentAttempt, as: 'paymentAttempts' },
      { model: Refund, as: 'refunds' },
      { model: EmailOutbox, as: 'emailNotifications', attributes: { exclude: ['payload'] } },
    ],
    transaction,
  });
  if (!order) throw notFound('Order not found.');
  return order;
}

export async function listOrders(authenticatedCustomerId: string, status?: string) {
  const where: Record<string, unknown> = { customerId: authenticatedCustomerId };
  if (status) {
    if (!['pending_payment', 'confirmed', 'expired', 'refunded'].includes(status)) throw badRequest('Invalid order status filter.');
    where.status = status;
  }
  return Order.findAll({
    where,
    include: [
      { model: OrderItem, as: 'items' },
      { model: PaymentAttempt, as: 'paymentAttempts' },
      { model: Refund, as: 'refunds' },
      { model: EmailOutbox, as: 'emailNotifications', attributes: { exclude: ['payload'] } },
    ],
    order: [['createdAt', 'DESC']],
  });
}

export async function listAllCustomers() {
  return Customer.findAll({
    attributes: ['id', 'name', 'email', 'deliveryCountry', 'orderCurrency', 'completedOrdersCount', 'abandonedOrdersCount'],
    order: [['name', 'ASC']],
  });
}

export async function listAllOrders() {
  return Order.findAll({
    include: [
      { model: OrderItem, as: 'items' },
      { model: PaymentAttempt, as: 'paymentAttempts' },
      { model: Refund, as: 'refunds' },
      { model: EmailOutbox, as: 'emailNotifications', attributes: { exclude: ['payload'] } },
    ],
    order: [['createdAt', 'DESC']],
  });
}

export async function recordPaymentAttempt(id: string, input: PaymentInput, authenticatedCustomerId: string): Promise<Order> {
  if (!input || typeof input !== 'object' || !['succeeded', 'failed'].includes(input.outcome)) {
    throw badRequest('outcome must be "succeeded" or "failed".');
  }
  const result = await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(id, { transaction });
    if (!order || order.customerId !== authenticatedCustomerId) throw notFound('Order not found.');
    if (order.status !== 'pending_payment') throw conflict(`Cannot pay an order with status ${order.status}.`);
    if (order.expiresAt.getTime() <= Date.now()) {
      await expireOrder(order, transaction);
      return null;
    }

    const items = await OrderItem.findAll({ where: { orderId: order.id }, transaction });
    if (input.outcome === 'succeeded') {
      for (const item of items) {
        const product = await Product.findByPk(item.productId, { transaction });
        if (!product) throw notFound(`Product ${item.productId} was not found.`);
        if (!product.allowSellingWhenOutOfStock && product.inStock < item.quantity) {
          throw conflict(`${product.name} no longer has enough stock to complete this order.`);
        }
      }
    }

    await PaymentAttempt.create({ orderId: order.id, outcome: input.outcome }, { transaction });
    if (input.outcome === 'failed') return getOrder(order.id, transaction);

    for (const item of items) {
      const product = await Product.findByPk(item.productId, { transaction });
      if (product) {
        product.inStock = Math.max(0, product.inStock - item.quantity);
        await product.save({ transaction });
      }
    }
    order.status = 'confirmed';
    order.paymentStatus = 'paid';
    order.paidAt = new Date();
    await order.save({ transaction });
    const customer = await Customer.findByPk(order.customerId, { transaction });
    if (customer) {
      customer.completedOrdersCount += 1;
      await customer.save({ transaction });
    }
    const emailPayload = {
      orderId: order.id, email: order.customerEmail, currency: order.currency,
      subtotalMinor: order.subtotalMinor, discountMinor: order.discountMinor,
      taxMinor: order.taxMinor, totalMinor: order.totalMinor,
      items: items.map((item) => ({
        product: item.productName, quantity: item.quantity, unitPriceMinor: item.unitPriceMinor,
        discountMinor: item.lineDiscountMinor, taxMinor: item.lineTaxMinor, totalMinor: item.lineTotalMinor,
      })),
    };
    await EmailOutbox.create({
      orderId: order.id, recipient: order.customerEmail, subject: `Order ${order.id} confirmed`,
      payload: JSON.stringify(emailPayload), status: 'pending', attempts: 0,
      nextAttemptAt: new Date(), lastError: null, deliveredAt: null,
    }, { transaction });
    return getOrder(order.id, transaction);
  });
  if (!result) throw conflict('The payment window has expired.');
  return result;
}

export async function requestFullRefund(id: string, authenticatedCustomerId: string): Promise<Order> {
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(id, { transaction });
    if (!order || order.customerId !== authenticatedCustomerId) throw notFound('Order not found.');
    if (order.status !== 'confirmed' || order.paymentStatus !== 'paid') throw conflict('Only successfully paid orders can be refunded.');
    await Refund.create({ orderId: order.id, amountMinor: order.totalMinor, status: 'succeeded' }, { transaction });
    order.status = 'refunded';
    order.paymentStatus = 'refunded';
    await order.save({ transaction });
    return getOrder(order.id, transaction);
  });
}

export async function expireDueOrders(now = new Date()): Promise<number> {
  const orders = await Order.findAll({ where: { status: 'pending_payment', expiresAt: { [Op.lte]: now } }, attributes: ['id'] });
  let expiredCount = 0;
  for (const candidate of orders) {
    await sequelize.transaction(async (transaction) => {
      const order = await Order.findByPk(candidate.id, { transaction });
      if (order && order.status === 'pending_payment' && order.expiresAt.getTime() <= now.getTime()) {
        await expireOrder(order, transaction);
        expiredCount += 1;
      }
    });
  }
  return expiredCount;
}

