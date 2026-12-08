const test = require('node:test');
const assert = require('node:assert/strict');
const { toPublicAdmin, toPublicCustomer } = require('../../dist/auth.js');

test('customer public mapper returns profile fields but never the password', () => {
  const customer = {
    id: 'cust-1',
    name: 'Example Customer',
    email: 'customer@example.test',
    password: 'testpassword1',
    deliveryCountry: 'GB',
    orderCurrency: 'GBP',
    completedOrdersCount: 2,
    abandonedOrdersCount: 1,
  };

  const result = toPublicCustomer(customer);

  assert.deepEqual(result, {
    id: 'cust-1',
    name: 'Example Customer',
    email: 'customer@example.test',
    deliveryCountry: 'GB',
    orderCurrency: 'GBP',
    completedOrdersCount: 2,
    abandonedOrdersCount: 1,
  });
  assert.equal('password' in result, false);
});

test('admin public mapper returns profile fields but never the password', () => {
  const admin = {
    id: 'admin-1',
    name: 'Example Admin',
    email: 'admin@example.test',
    password: 'adminpassword1',
  };

  const result = toPublicAdmin(admin);

  assert.deepEqual(result, {
    id: 'admin-1',
    name: 'Example Admin',
    email: 'admin@example.test',
  });
  assert.equal('password' in result, false);
});
