const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app } = require('../../dist/app.js');
const { initializeDatabase } = require('../../dist/database.js');
const { sequelize } = require('../../dist/db.js');
const { Order, Product } = require('../../dist/models.js');

async function loginCustomer(email = 'ana@example.test', password = 'testpassword1') {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}

async function loginAdmin() {
  const response = await request(app).post('/api/admin/login').send({
    email: 'admin@example.test',
    password: 'adminpassword1',
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}

async function createOrder(token, items, couponCode) {
  return request(app)
    .post('/api/orders')
    .set('Authorization', `Bearer ${token}`)
    .send({ email: 'ana@example.test', items, ...(couponCode ? { couponCode } : {}) });
}

test.beforeEach(async () => {
  await initializeDatabase();
});

test('rejects invalid credentials and requires authentication for protected routes', async () => {
  const badCustomerLogin = await request(app).post('/api/auth/login').send({
    email: 'ana@example.test', password: 'wrong-password',
  });
  assert.equal(badCustomerLogin.status, 401);

  const badAdminLogin = await request(app).post('/api/admin/login').send({
    email: 'admin@example.test', password: 'wrong-password',
  });
  assert.equal(badAdminLogin.status, 401);

  const customerOrders = await request(app).get('/api/orders');
  assert.equal(customerOrders.status, 401);
  const adminCustomers = await request(app).get('/api/admin/customers');
  assert.equal(adminCustomers.status, 401);
});

test('failed payment leaves stock unchanged; successful payment deducts it once', async () => {
  const { token } = await loginCustomer();
  const initialStock = (await Product.findByPk('prod-chair-001')).inStock;
  const created = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 2 }]);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const orderId = created.body.id;

  let products = await request(app).get('/api/products');
  assert.equal(products.body.find((product) => product.id === 'prod-chair-001').inStock, initialStock);

  const failedPayment = await request(app)
    .post(`/api/orders/${orderId}/payment-attempts`)
    .set('Authorization', `Bearer ${token}`)
    .send({ outcome: 'failed' });
  assert.equal(failedPayment.status, 200);
  assert.equal(failedPayment.body.status, 'pending_payment');
  assert.equal((await Product.findByPk('prod-chair-001')).inStock, initialStock);

  const successfulPayment = await request(app)
    .post(`/api/orders/${orderId}/payment-attempts`)
    .set('Authorization', `Bearer ${token}`)
    .send({ outcome: 'succeeded' });
  assert.equal(successfulPayment.status, 200, JSON.stringify(successfulPayment.body));
  assert.equal(successfulPayment.body.status, 'confirmed');
  assert.equal(successfulPayment.body.paymentStatus, 'paid');
  assert.equal(successfulPayment.body.emailNotifications.length, 1);
  assert.equal((await Product.findByPk('prod-chair-001')).inStock, initialStock - 2);

  const repeatedPayment = await request(app)
    .post(`/api/orders/${orderId}/payment-attempts`)
    .set('Authorization', `Bearer ${token}`)
    .send({ outcome: 'succeeded' });
  assert.equal(repeatedPayment.status, 409);
  assert.equal((await Product.findByPk('prod-chair-001')).inStock, initialStock - 2);
});

test('blocks payment if stock became insufficient after the order was created', async () => {
  const { token } = await loginCustomer();
  const created = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 2 }]);
  assert.equal(created.status, 201, JSON.stringify(created.body));

  await Product.update({ inStock: 1 }, { where: { id: 'prod-chair-001' } });
  const payment = await request(app)
    .post(`/api/orders/${created.body.id}/payment-attempts`)
    .set('Authorization', `Bearer ${token}`)
    .send({ outcome: 'succeeded' });

  assert.equal(payment.status, 409);
  assert.equal((await Product.findByPk('prod-chair-001')).inStock, 1);
  const order = await Order.findByPk(created.body.id);
  assert.equal(order.status, 'pending_payment');
});

test('rejects invalid orders and calculates coupon discount and VAT', async () => {
  const { token } = await loginCustomer();
  const invalidQuantity = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 0 }]);
  assert.equal(invalidQuantity.status, 400);

  const invalidCoupon = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 1 }], 'NOPE');
  assert.equal(invalidCoupon.status, 400);

  const order = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 1 }], 'FURNITURE15');
  assert.equal(order.status, 201, JSON.stringify(order.body));
  assert.equal(order.body.subtotalMinor, 12999);
  assert.equal(order.body.discountMinor, 1950);
  assert.equal(order.body.taxMinor, 2210);
  assert.equal(order.body.totalMinor, 13259);
});

test('customers cannot read one another’s orders, while admins can inspect all order details', async () => {
  const ana = await loginCustomer();
  const created = await createOrder(ana.token, [{ productId: 'prod-chair-001', quantity: 1 }]);
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const liam = await loginCustomer('liam@example.test', 'testpassword2');
  const customerRead = await request(app)
    .get(`/api/orders/${created.body.id}`)
    .set('Authorization', `Bearer ${liam.token}`);
  assert.equal(customerRead.status, 404);

  const customerUsingAdminApi = await request(app)
    .get('/api/admin/customers')
    .set('Authorization', `Bearer ${ana.token}`);
  assert.equal(customerUsingAdminApi.status, 401);

  const admin = await loginAdmin();
  const customers = await request(app)
    .get('/api/admin/customers')
    .set('Authorization', `Bearer ${admin.token}`);
  assert.equal(customers.status, 200);
  assert.equal(customers.body.length, 3);
  assert.equal(customers.body.some((customer) => 'password' in customer), false);

  const orders = await request(app)
    .get('/api/admin/orders')
    .set('Authorization', `Bearer ${admin.token}`);
  assert.equal(orders.status, 200);
  assert.equal(orders.body.length, 1);

  const detail = await request(app)
    .get(`/api/admin/orders/${created.body.id}`)
    .set('Authorization', `Bearer ${admin.token}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.id, created.body.id);
  assert.equal(detail.body.items[0].productName, 'Oak dining chair');

  const stock = await request(app)
    .get('/api/admin/products')
    .set('Authorization', `Bearer ${admin.token}`);
  assert.equal(stock.status, 200);
  assert.equal(stock.body.find((product) => product.id === 'prod-chair-001').inStock, 12);
});

test('expired orders cannot be paid', async () => {
  const { token } = await loginCustomer();
  const created = await createOrder(token, [{ productId: 'prod-chair-001', quantity: 1 }]);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await Order.update({ expiresAt: new Date(Date.now() - 1_000) }, { where: { id: created.body.id } });

  const payment = await request(app)
    .post(`/api/orders/${created.body.id}/payment-attempts`)
    .set('Authorization', `Bearer ${token}`)
    .send({ outcome: 'succeeded' });

  assert.equal(payment.status, 409);
  const order = await Order.findByPk(created.body.id);
  assert.equal(order.status, 'expired');
  assert.equal((await Product.findByPk('prod-chair-001')).inStock, 12);
});

test.after(async () => {
  await sequelize.close();
});
