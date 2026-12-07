import fs from 'node:fs';
import path from 'node:path';
import { Admin, Customer, DiscountCoupon, Product } from './models';

type CouponSeed = { code: string; expired: boolean; discountPercentage: number; category: 'furniture' | 'electronics' | null };
type CustomerSeed = {
  id: string; name: string; email: string; password: string; deliveryCountry: 'GB' | 'IE'; orderCurrency: 'GBP' | 'EUR';
  completedOrdersCount: number; abandonedOrdersCount: number; discountCoupons: CouponSeed[];
};
type AdminSeed = { id: string; name: string; email: string; password: string };
type ProductSeed = {
  id: string; name: string; shortDescription: string; inStock: number; allowSellingWhenOutOfStock: boolean;
  category: 'furniture' | 'electronics' | null; priceList: { gbpMinor?: number; eurMinor?: number };
};

function readData<T>(name: string): T {
  const file = path.resolve(process.cwd(), 'data', name);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

export async function seedDatabase(): Promise<void> {
  const customers = readData<CustomerSeed[]>('customers.json');
  const admin = readData<AdminSeed>('admin.json');
  const products = readData<ProductSeed[]>('products.json');
  for (const seed of customers) {
    const customer = await Customer.create({
      id: seed.id, name: seed.name, email: seed.email.toLowerCase(), password: seed.password,
      deliveryCountry: seed.deliveryCountry, orderCurrency: seed.orderCurrency,
      completedOrdersCount: seed.completedOrdersCount, abandonedOrdersCount: seed.abandonedOrdersCount,
    });
    for (const couponSeed of seed.discountCoupons) {
      const coupon = await DiscountCoupon.create(couponSeed);
      await customer.addCoupon(coupon);
    }
  }
  await Admin.create(admin);
  await Product.bulkCreate(products.map((seed) => ({
    id: seed.id,
    name: seed.name,
    shortDescription: seed.shortDescription,
    inStock: seed.inStock,
    allowSellingWhenOutOfStock: seed.allowSellingWhenOutOfStock,
    category: seed.category,
    gbpMinor: seed.priceList.gbpMinor ?? null,
    eurMinor: seed.priceList.eurMinor ?? null,
  })));
}
