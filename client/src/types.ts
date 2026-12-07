export type Currency = 'GBP' | 'EUR';
export type Category = 'furniture' | 'electronics' | null;

export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  category: Category;
  inStock: number;
  availableStock: number;
  allowSellingWhenOutOfStock: boolean;
  priceList: { gbpMinor: number | null; eurMinor: number | null };
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  deliveryCountry: 'GB' | 'IE';
  orderCurrency: Currency;
  completedOrdersCount?: number;
  abandonedOrdersCount?: number;
}

export interface Admin {
  id: string;
  name: string;
  email: string;
}

export interface AuthResponse {
  token: string;
  customer: Customer;
}

export interface AdminAuthResponse {
  token: string;
  admin: Admin;
}

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: number;
  lineSubtotalMinor: number;
  lineDiscountMinor: number;
  lineTaxMinor: number;
  lineTotalMinor: number;
}

export interface PaymentAttempt {
  id: string;
  outcome: 'succeeded' | 'failed';
  createdAt: string;
}

export interface EmailNotification {
  id: string;
  status: 'pending' | 'retrying' | 'delivered' | 'failed';
  attempts: number;
  lastError: string | null;
  deliveredAt: string | null;
}

export interface Refund {
  id: string;
  amountMinor: number;
  status: string;
}

export interface Order {
  id: string;
  customerEmail: string;
  deliveryCountry: 'GB' | 'IE';
  currency: Currency;
  status: 'pending_payment' | 'confirmed' | 'expired' | 'refunded';
  paymentStatus: 'pending' | 'paid' | 'expired' | 'refunded';
  couponCode: string | null;
  subtotalMinor: number;
  discountMinor: number;
  taxRatePercent: number;
  taxMinor: number;
  totalMinor: number;
  expiresAt: string;
  createdAt: string;
  paidAt: string | null;
  items: OrderItem[];
  paymentAttempts: PaymentAttempt[];
  refunds: Refund[];
  emailNotifications: EmailNotification[];
}

export interface ApiError {
  error?: { code?: string; message?: string };
}
