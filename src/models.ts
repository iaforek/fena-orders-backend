import {
  DataTypes,
  Model,
  Optional,
} from 'sequelize';
import { sequelize } from './db';

type Category = 'furniture' | 'electronics' | null;
type Country = 'GB' | 'IE';
type Currency = 'GBP' | 'EUR';

export class Customer extends Model {
  declare id: string;
  declare name: string;
  declare email: string;
  declare password: string;
  declare deliveryCountry: Country;
  declare orderCurrency: Currency;
  declare completedOrdersCount: number;
  declare abandonedOrdersCount: number;
  declare coupons?: DiscountCoupon[];
  declare addCoupon: (coupon: DiscountCoupon) => Promise<void>;
}
Customer.init({
  id: { type: DataTypes.STRING, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  email: { type: DataTypes.STRING, allowNull: false, unique: true },
  password: { type: DataTypes.STRING, allowNull: false },
  deliveryCountry: { type: DataTypes.ENUM('GB', 'IE'), allowNull: false },
  orderCurrency: { type: DataTypes.ENUM('GBP', 'EUR'), allowNull: false },
  completedOrdersCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  abandonedOrdersCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { sequelize, modelName: 'Customer', tableName: 'customers', timestamps: false });

export class Admin extends Model {
  declare id: string;
  declare name: string;
  declare email: string;
  declare password: string;
}
Admin.init({
  id: { type: DataTypes.STRING, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  email: { type: DataTypes.STRING, allowNull: false, unique: true },
  password: { type: DataTypes.STRING, allowNull: false },
}, { sequelize, modelName: 'Admin', tableName: 'admins', timestamps: false });

export class DiscountCoupon extends Model {
  declare id: string;
  declare code: string;
  declare expired: boolean;
  declare discountPercentage: number;
  declare category: Category;
}
DiscountCoupon.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING, allowNull: false },
  expired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  discountPercentage: { type: DataTypes.FLOAT, allowNull: false },
  category: { type: DataTypes.ENUM('furniture', 'electronics'), allowNull: true },
}, { sequelize, modelName: 'DiscountCoupon', tableName: 'discount_coupons', timestamps: false });

export class Product extends Model {
  declare id: string;
  declare name: string;
  declare shortDescription: string;
  declare inStock: number;
  declare allowSellingWhenOutOfStock: boolean;
  declare category: Category;
  declare gbpMinor: number | null;
  declare eurMinor: number | null;
}
Product.init({
  id: { type: DataTypes.STRING, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  shortDescription: { type: DataTypes.TEXT, allowNull: false },
  inStock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  allowSellingWhenOutOfStock: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  category: { type: DataTypes.ENUM('furniture', 'electronics'), allowNull: true },
  gbpMinor: { type: DataTypes.INTEGER, allowNull: true },
  eurMinor: { type: DataTypes.INTEGER, allowNull: true },
}, { sequelize, modelName: 'Product', tableName: 'products', timestamps: false });

export class Order extends Model {
  declare id: string;
  declare customerId: string;
  declare customerEmail: string;
  declare deliveryCountry: Country;
  declare currency: Currency;
  declare status: 'pending_payment' | 'confirmed' | 'expired' | 'refunded';
  declare paymentStatus: 'pending' | 'paid' | 'expired' | 'refunded';
  declare couponCode: string | null;
  declare subtotalMinor: number;
  declare discountMinor: number;
  declare taxRatePercent: number;
  declare taxMinor: number;
  declare totalMinor: number;
  declare expiresAt: Date;
  declare paidAt: Date | null;
  declare items?: OrderItem[];
  declare paymentAttempts?: PaymentAttempt[];
  declare customer?: Customer;
}
Order.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.STRING, allowNull: false },
  customerEmail: { type: DataTypes.STRING, allowNull: false },
  deliveryCountry: { type: DataTypes.ENUM('GB', 'IE'), allowNull: false },
  currency: { type: DataTypes.ENUM('GBP', 'EUR'), allowNull: false },
  status: { type: DataTypes.ENUM('pending_payment', 'confirmed', 'expired', 'refunded'), allowNull: false },
  paymentStatus: { type: DataTypes.ENUM('pending', 'paid', 'expired', 'refunded'), allowNull: false },
  couponCode: { type: DataTypes.STRING, allowNull: true },
  subtotalMinor: { type: DataTypes.INTEGER, allowNull: false },
  discountMinor: { type: DataTypes.INTEGER, allowNull: false },
  taxRatePercent: { type: DataTypes.FLOAT, allowNull: false },
  taxMinor: { type: DataTypes.INTEGER, allowNull: false },
  totalMinor: { type: DataTypes.INTEGER, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  paidAt: { type: DataTypes.DATE, allowNull: true },
}, { sequelize, modelName: 'Order', tableName: 'orders' });

export class OrderItem extends Model {
  declare id: string;
  declare orderId: string;
  declare productId: string;
  declare productName: string;
  declare category: Category;
  declare quantity: number;
  declare unitPriceMinor: number;
  declare lineSubtotalMinor: number;
  declare lineDiscountMinor: number;
  declare lineTaxMinor: number;
  declare lineTotalMinor: number;
}
OrderItem.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  orderId: { type: DataTypes.UUID, allowNull: false },
  productId: { type: DataTypes.STRING, allowNull: false },
  productName: { type: DataTypes.STRING, allowNull: false },
  category: { type: DataTypes.ENUM('furniture', 'electronics'), allowNull: true },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  unitPriceMinor: { type: DataTypes.INTEGER, allowNull: false },
  lineSubtotalMinor: { type: DataTypes.INTEGER, allowNull: false },
  lineDiscountMinor: { type: DataTypes.INTEGER, allowNull: false },
  lineTaxMinor: { type: DataTypes.INTEGER, allowNull: false },
  lineTotalMinor: { type: DataTypes.INTEGER, allowNull: false },
}, { sequelize, modelName: 'OrderItem', tableName: 'order_items', timestamps: false });

export class PaymentAttempt extends Model {
  declare id: string;
  declare orderId: string;
  declare outcome: 'succeeded' | 'failed';
  declare createdAt: Date;
}
PaymentAttempt.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  orderId: { type: DataTypes.UUID, allowNull: false },
  outcome: { type: DataTypes.ENUM('succeeded', 'failed'), allowNull: false },
}, { sequelize, modelName: 'PaymentAttempt', tableName: 'payment_attempts' });

export class Refund extends Model {
  declare id: string;
  declare orderId: string;
  declare amountMinor: number;
  declare status: 'succeeded';
  declare createdAt: Date;
}
Refund.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  orderId: { type: DataTypes.UUID, allowNull: false },
  amountMinor: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.ENUM('succeeded'), allowNull: false },
}, { sequelize, modelName: 'Refund', tableName: 'refunds' });

export class EmailOutbox extends Model {
  declare id: string;
  declare orderId: string;
  declare recipient: string;
  declare subject: string;
  declare payload: string;
  declare status: 'pending' | 'retrying' | 'delivered' | 'failed';
  declare attempts: number;
  declare nextAttemptAt: Date;
  declare lastError: string | null;
  declare deliveredAt: Date | null;
}
EmailOutbox.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  orderId: { type: DataTypes.UUID, allowNull: false },
  recipient: { type: DataTypes.STRING, allowNull: false },
  subject: { type: DataTypes.STRING, allowNull: false },
  payload: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'retrying', 'delivered', 'failed'), allowNull: false, defaultValue: 'pending' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false },
  lastError: { type: DataTypes.TEXT, allowNull: true },
  deliveredAt: { type: DataTypes.DATE, allowNull: true },
}, { sequelize, modelName: 'EmailOutbox', tableName: 'email_outbox' });

Customer.belongsToMany(DiscountCoupon, { through: 'customer_coupons', as: 'coupons', foreignKey: 'customerId', otherKey: 'couponId' });
DiscountCoupon.belongsToMany(Customer, { through: 'customer_coupons', as: 'customers', foreignKey: 'couponId', otherKey: 'customerId' });
Customer.hasMany(Order, { as: 'orders', foreignKey: 'customerId' });
Order.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Order.hasMany(OrderItem, { as: 'items', foreignKey: 'orderId' });
OrderItem.belongsTo(Order, { as: 'order', foreignKey: 'orderId' });
Order.hasMany(PaymentAttempt, { as: 'paymentAttempts', foreignKey: 'orderId' });
PaymentAttempt.belongsTo(Order, { as: 'order', foreignKey: 'orderId' });
Order.hasMany(Refund, { as: 'refunds', foreignKey: 'orderId' });
Refund.belongsTo(Order, { as: 'order', foreignKey: 'orderId' });
Order.hasMany(EmailOutbox, { as: 'emailNotifications', foreignKey: 'orderId' });
EmailOutbox.belongsTo(Order, { as: 'order', foreignKey: 'orderId' });
