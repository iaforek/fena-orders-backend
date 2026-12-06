import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import type { Category, Customer, Order, Product } from './types';

type Tab = 'shop' | 'orders';
type Cart = Record<string, number>;

const categoryLabel = (category: Category) => category ?? 'Everyday';
const money = (minor: number, currency: 'GBP' | 'EUR') => new Intl.NumberFormat(undefined, {
  style: 'currency', currency, maximumFractionDigits: 2,
}).format(minor / 100);
const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(value));
const statusLabel = (status: string) => status.replace(/_/g, ' ');

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [email, setEmail] = useState('ana@example.test');
  const [cart, setCart] = useState<Cart>({});
  const [couponCode, setCouponCode] = useState('');
  const [tab, setTab] = useState<Tab>('shop');
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [category, setCategory] = useState<'all' | 'furniture' | 'electronics' | 'everyday'>('all');
  const [loading, setLoading] = useState(true);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [working, setWorking] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const customer = customers.find((item) => item.email.toLowerCase() === email.trim().toLowerCase());
  const currency = customer?.orderCurrency ?? 'GBP';
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
  const cartCount = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  const visibleProducts = useMemo(() => products.filter((product) => {
    if (category === 'all') return true;
    if (category === 'everyday') return product.category === null;
    return product.category === category;
  }), [category, products]);
  const cartSubtotal = products.reduce((sum, product) => {
    const quantity = cart[product.id] ?? 0;
    const price = currency === 'GBP' ? product.priceList.gbpMinor : product.priceList.eurMinor;
    return sum + (price ?? 0) * quantity;
  }, 0);

  const loadOrders = useCallback(async () => {
    if (!email.trim()) { setOrders([]); return; }
    try {
      const result = await api.orders(email.trim());
      setOrders(result);
      setSelectedOrderId((current) => current && result.some((item) => item.id === current) ? current : result[0]?.id ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load orders.');
    }
  }, [email]);

  useEffect(() => {
    Promise.all([api.products(), api.customers()])
      .then(([productRows, customerRows]) => {
        setProducts(productRows);
        setCustomers(customerRows);
        if (customerRows[0]) setEmail(customerRows[0].email);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not connect to the Orders API.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (tab !== 'orders' || !email.trim()) return;
    void loadOrders();
    const timer = window.setInterval(() => { void loadOrders(); }, 4_000);
    return () => window.clearInterval(timer);
  }, [loadOrders, tab, email]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const changeQuantity = (productId: string, delta: number) => {
    setCart((current) => {
      const product = products.find((item) => item.id === productId);
      if (!product) return current;
      const next = Math.max(0, (current[productId] ?? 0) + delta);
      if (!product.allowSellingWhenOutOfStock && next > product.availableStock) {
        setNotice(`Only ${product.availableStock} available.`);
        return current;
      }
      const updated = { ...current };
      if (next === 0) delete updated[productId];
      else updated[productId] = next;
      return updated;
    });
  };

  const placeOrder = async () => {
    setError('');
    if (!email.trim()) { setError('Enter the email address of an existing customer.'); return; }
    if (cartCount < 1) { setError('Add at least one product to your basket.'); return; }
    setPlacingOrder(true);
    try {
      const created = await api.createOrder({
        email: email.trim(),
        items: Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity })),
        ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
      });
      setCart({});
      setCouponCode('');
      setOrders((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setSelectedOrderId(created.id);
      setTab('orders');
      setBasketOpen(false);
      setNotice('Order created. Payment is due within 10 minutes.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the order.');
    } finally {
      setPlacingOrder(false);
    }
  };

  const refreshOne = async (id: string) => {
    const updated = await api.order(id);
    setOrders((current) => [updated, ...current.filter((item) => item.id !== id)]);
    return updated;
  };

  const submitPayment = async (outcome: 'succeeded' | 'failed') => {
    if (!selectedOrder) return;
    setWorking(true);
    setError('');
    try {
      const updated = await api.pay(selectedOrder.id, outcome);
      setOrders((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(outcome === 'succeeded' ? 'Payment simulated successfully.' : 'Payment declined. You can try again before the order expires.');
      window.setTimeout(() => { void refreshOne(updated.id).catch(() => undefined); }, 2_500);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Payment could not be simulated.');
      await loadOrders();
    } finally {
      setWorking(false);
    }
  };

  const refundOrder = async () => {
    if (!selectedOrder) return;
    if (!window.confirm(`Request a full refund of ${money(selectedOrder.totalMinor, selectedOrder.currency)}?`)) return;
    setWorking(true);
    setError('');
    try {
      const updated = await api.refund(selectedOrder.id);
      setOrders((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice('Full refund simulated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Refund could not be processed.');
    } finally {
      setWorking(false);
    }
  };

  const simulateEmailFailure = async () => {
    try {
      await api.simulateEmailFailures(1);
      setNotice('The next confirmation email attempt will fail once, then retry.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not configure the email simulation.');
    }
  };

  const cartPanel = (
    <CartPanel
      products={products}
      cart={cart}
      currency={currency}
      email={email}
      setEmail={setEmail}
      customers={customers}
      couponCode={couponCode}
      setCouponCode={setCouponCode}
      cartSubtotal={cartSubtotal}
      placingOrder={placingOrder}
      onQuantity={changeQuantity}
      onPlaceOrder={placeOrder}
    />
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#shop" onClick={(event) => { event.preventDefault(); setTab('shop'); }} aria-label="Fena home">
          <span className="brand-mark">f</span><span>fena</span>
        </a>
        <div className="topbar-center"><span className="status-dot" /> Local order simulator</div>
        <nav className="desktop-nav" aria-label="Main navigation">
          <button className={tab === 'shop' ? 'nav-link active' : 'nav-link'} onClick={() => setTab('shop')}>Shop</button>
          <button className={tab === 'orders' ? 'nav-link active' : 'nav-link'} onClick={() => setTab('orders')}>Orders</button>
        </nav>
        <div className="topbar-user" title={customer?.name ?? email}>
          <span className="avatar">{(customer?.name ?? email ?? 'G').slice(0, 1).toUpperCase()}</span>
          <span className="user-name">{customer?.name ?? 'Guest'}</span>
        </div>
      </header>

      <main className="page-wrap">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">FENA · CHECKOUT DEMO</p>
            <h1>{tab === 'shop' ? 'Find something useful.' : 'Your orders.'}</h1>
            <p className="subheading">{tab === 'shop' ? 'Browse the collection and try the full order flow.' : 'Track payment, confirmation and refund status.'}</p>
          </div>
          <div className="fulfilment-pill"><span className="globe-icon">◎</span> Delivery to {customer?.deliveryCountry ?? 'GB'}</div>
        </section>

        {error && <div className="alert" role="alert"><span>!</span>{error}<button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
        {loading ? <div className="loading-card"><span className="spinner" /> Loading the shop…</div> : tab === 'shop' ? (
          <div className="shop-layout">
            <section className="shop-main">
              <div className="category-row" aria-label="Product categories">
                {([
                  ['all', 'All items'], ['furniture', 'Furniture'], ['electronics', 'Electronics'], ['everyday', 'Everyday'],
                ] as const).map(([key, label]) => (
                  <button key={key} className={category === key ? 'category-chip selected' : 'category-chip'} onClick={() => setCategory(key)}>{label}</button>
                ))}
              </div>
              <div className="product-grid">
                {visibleProducts.map((product) => {
                  const price = currency === 'GBP' ? product.priceList.gbpMinor : product.priceList.eurMinor;
                  const unavailable = product.availableStock < 1 && !product.allowSellingWhenOutOfStock;
                  return (
                    <article className="product-card" key={product.id}>
                      <div className={`product-art art-${product.category ?? 'everyday'}`} aria-hidden="true">
                        <span className="product-symbol">{product.category === 'furniture' ? '⌂' : product.category === 'electronics' ? '◉' : '◇'}</span>
                        <span className="product-category">{categoryLabel(product.category)}</span>
                      </div>
                      <div className="product-info">
                        <div className="product-title-row"><h2>{product.name}</h2><strong>{price === null ? '—' : money(price, currency)}</strong></div>
                        <p>{product.shortDescription}</p>
                        <div className="product-card-footer">
                          <span className={unavailable ? 'stock-label unavailable' : 'stock-label'}>
                            {product.allowSellingWhenOutOfStock && product.availableStock < 1 ? 'Available to order' : `${product.availableStock} in stock`}
                          </span>
                          <button className="add-button" disabled={unavailable || price === null} onClick={() => changeQuantity(product.id, 1)} aria-label={`Add ${product.name} to basket`}>
                            <span>+</span> Add
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
            <aside className="cart-aside">{cartPanel}</aside>
          </div>
        ) : (
          <section className="orders-layout">
            <aside className="order-list-panel">
              <div className="panel-heading"><div><h2>Order history</h2><p>For the customer email below</p></div><button className="icon-button" onClick={() => void loadOrders()} aria-label="Refresh order list">↻</button></div>
              <label className="field-label" htmlFor="orders-email">Customer email</label>
              <input id="orders-email" className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" />
              <div className="order-list">
                {orders.length === 0 ? <div className="empty-orders"><span>▤</span><strong>No orders yet</strong><p>Create an order from the shop to see it here.</p><button className="text-button" onClick={() => setTab('shop')}>Browse products <span>→</span></button></div> : orders.map((order) => (
                  <button key={order.id} className={selectedOrderId === order.id ? 'order-row selected' : 'order-row'} onClick={() => setSelectedOrderId(order.id)}>
                    <span className="order-row-icon">{order.status === 'confirmed' ? '✓' : order.status === 'refunded' ? '↶' : '◷'}</span>
                    <span className="order-row-copy"><strong>Order {order.id.slice(0, 8).toUpperCase()}</strong><small>{dateTime(order.createdAt)} · {order.items.length} {order.items.length === 1 ? 'item' : 'items'}</small></span>
                    <span className="order-row-end"><strong>{money(order.totalMinor, order.currency)}</strong><StatusBadge status={order.status} /></span>
                  </button>
                ))}
              </div>
            </aside>
            <div className="order-detail-panel">
              {selectedOrder ? <OrderDetail order={selectedOrder} working={working} onPay={submitPayment} onRefund={refundOrder} onEmailFailure={simulateEmailFailure} /> : (
                <div className="detail-empty"><span>▤</span><h2>Select an order</h2><p>Your order items, totals and available actions will appear here.</p></div>
              )}
            </div>
          </section>
        )}
      </main>

      {tab === 'shop' && <button className="mobile-basket-bar" onClick={() => setBasketOpen(true)} disabled={cartCount === 0}>
        <span className="basket-count">{cartCount}</span><span>View basket</span><strong>{money(cartSubtotal, currency)}</strong><span>→</span>
      </button>}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button className={tab === 'shop' ? 'mobile-nav-item active' : 'mobile-nav-item'} onClick={() => { setTab('shop'); setBasketOpen(false); }}><span>⌂</span>Shop</button>
        <button className={tab === 'orders' ? 'mobile-nav-item active' : 'mobile-nav-item'} onClick={() => { setTab('orders'); setBasketOpen(false); }}><span>▤</span>Orders{orders.length > 0 && <i />}</button>
      </nav>
      {basketOpen && <div className="sheet-backdrop" onClick={() => setBasketOpen(false)}>
        <section className="basket-sheet" onClick={(event) => event.stopPropagation()} aria-label="Your basket">
          <div className="sheet-handle" /><div className="sheet-title"><h2>Your basket</h2><button className="icon-button" onClick={() => setBasketOpen(false)} aria-label="Close basket">×</button></div>
          {cartPanel}
        </section>
      </div>}
      {notice && <div className="toast" role="status">{notice}</div>}
    </div>
  );
}

function CartPanel(props: {
  products: Product[]; cart: Cart; currency: 'GBP' | 'EUR'; email: string; setEmail: (value: string) => void;
  customers: Customer[]; couponCode: string; setCouponCode: (value: string) => void; cartSubtotal: number;
  placingOrder: boolean; onQuantity: (productId: string, delta: number) => void; onPlaceOrder: () => void;
}) {
  const rows = Object.entries(props.cart).map(([id, quantity]) => ({ product: props.products.find((item) => item.id === id), quantity })).filter((row) => row.product);
  return (
    <div className="cart-card">
      <div className="panel-heading cart-heading"><div><h2>Your basket</h2><p>{rows.length === 0 ? 'Ready when you are' : `${rows.length} ${rows.length === 1 ? 'product' : 'products'}`}</p></div><span className="basket-outline">♧</span></div>
      {rows.length === 0 ? <div className="cart-empty"><span className="empty-bag">＋</span><p>Your basket is empty.</p><small>Add a product to get started.</small></div> : (
        <>
          <div className="cart-lines">{rows.map(({ product, quantity }) => {
            const price = props.currency === 'GBP' ? product!.priceList.gbpMinor : product!.priceList.eurMinor;
            return <div className="cart-line" key={product!.id}>
              <div className="cart-line-art">{product!.category === 'furniture' ? '⌂' : product!.category === 'electronics' ? '◉' : '◇'}</div>
              <div className="cart-line-info"><strong>{product!.name}</strong><small>{price === null ? 'Unavailable' : money(price, props.currency)}</small>
                <div className="quantity-control"><button onClick={() => props.onQuantity(product!.id, -1)} aria-label={`Remove one ${product!.name}`}>−</button><span>{quantity}</span><button onClick={() => props.onQuantity(product!.id, 1)} aria-label={`Add one ${product!.name}`}>+</button></div>
              </div>
              <strong className="cart-line-total">{price === null ? '—' : money(price * quantity, props.currency)}</strong>
            </div>;
          })}</div>
          <div className="coupon-row"><label className="sr-only" htmlFor="coupon-code">Discount coupon code</label><input id="coupon-code" className="text-input" value={props.couponCode} onChange={(event) => props.setCouponCode(event.target.value.toUpperCase())} placeholder="Discount code" /><span>＋</span></div>
          <div className="subtotal-row"><span>Items subtotal</span><strong>{money(props.cartSubtotal, props.currency)}</strong></div>
          <p className="tax-note">Discount and VAT are calculated when you place the order.</p>
        </>
      )}
      <div className="checkout-fields">
        <label className="field-label" htmlFor="checkout-email">Customer email</label>
        <input id="checkout-email" className="text-input" type="email" list="demo-customer-emails" value={props.email} onChange={(event) => props.setEmail(event.target.value)} placeholder="name@example.com" />
        <datalist id="demo-customer-emails">{props.customers.map((item) => <option value={item.email} key={item.id}>{item.name}</option>)}</datalist>
        <small>Use an existing customer email from the sample data.</small>
      </div>
      <button className="checkout-button" disabled={rows.length === 0 || props.placingOrder} onClick={props.onPlaceOrder}>
        {props.placingOrder ? <><span className="spinner small" /> Creating order…</> : <>Continue to payment <span>→</span></>}
      </button>
      <p className="secure-note"><span>◈</span> Payment is simulated. No payment details are collected.</p>
    </div>
  );
}

function OrderDetail(props: {
  order: Order; working: boolean; onPay: (outcome: 'succeeded' | 'failed') => void; onRefund: () => void; onEmailFailure: () => void;
}) {
  const { order } = props;
  const [secondsLeft, setSecondsLeft] = useState(Math.max(0, Math.ceil((new Date(order.expiresAt).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((new Date(order.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [order.expiresAt]);
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const email = order.emailNotifications[0];
  return (
    <article className="order-detail">
      <div className="detail-topline"><div><p className="eyebrow">ORDER DETAILS</p><h2>Order {order.id.slice(0, 8).toUpperCase()}</h2></div><StatusBadge status={order.status} /></div>
      <div className="detail-meta"><span>Placed {dateTime(order.createdAt)}</span><span>·</span><span>{order.customerEmail}</span></div>
      {order.status === 'pending_payment' && <div className="payment-deadline"><span className="deadline-icon">◷</span><span><strong>Payment due in {clock}</strong><small>Unpaid orders expire after 10 minutes.</small></span></div>}
      <div className="detail-section"><h3>Items</h3>
        <div className="detail-items">{order.items.map((item) => <div className="detail-item" key={item.id}>
          <div className="detail-item-copy"><strong>{item.productName}</strong><small>{item.quantity} × {money(item.unitPriceMinor, order.currency)}</small>
            {item.lineDiscountMinor > 0 && <small className="discount-line">Discount −{money(item.lineDiscountMinor, order.currency)}</small>}
          </div><div className="detail-item-end"><strong>{money(item.lineSubtotalMinor - item.lineDiscountMinor + item.lineTaxMinor, order.currency)}</strong><small>VAT {money(item.lineTaxMinor, order.currency)}</small></div>
        </div>)}</div>
      </div>
      <div className="totals-card">
        <div><span>Subtotal</span><span>{money(order.subtotalMinor, order.currency)}</span></div>
        {order.discountMinor > 0 && <div className="discount-line"><span>Discount{order.couponCode ? ` · ${order.couponCode}` : ''}</span><span>−{money(order.discountMinor, order.currency)}</span></div>}
        <div><span>VAT ({order.taxRatePercent}%)</span><span>{money(order.taxMinor, order.currency)}</span></div>
        <div className="total-row"><strong>Total payable</strong><strong>{money(order.totalMinor, order.currency)}</strong></div>
      </div>

      <div className="status-strip"><div><span className="status-check">{order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' ? '✓' : order.paymentStatus === 'expired' ? '!' : '◷'}</span><span><small>Payment status</small><strong>{statusLabel(order.paymentStatus)}</strong></span></div>
        {order.paidAt && <span className="paid-time">Paid {dateTime(order.paidAt)}</span>}
      </div>

      {order.status === 'pending_payment' && secondsLeft > 0 && <div className="action-card">
        <div><h3>Try a payment</h3><p>Choose an outcome to exercise the checkout flow.</p><button className="link-button email-failure-link" onClick={props.onEmailFailure}>Make the confirmation email fail once</button></div>
        <div className="action-buttons"><button className="primary-button" disabled={props.working} onClick={() => props.onPay('succeeded')}>Simulate success</button><button className="secondary-button" disabled={props.working} onClick={() => props.onPay('failed')}>Simulate failure</button></div>
      </div>}
      {order.status === 'pending_payment' && secondsLeft === 0 && <div className="muted-notice">The payment deadline has passed. The order will be marked expired by the background worker.</div>}
      {order.status === 'confirmed' && <div className="action-card refund-card"><div><h3>Need to reverse this order?</h3><p>A full refund is simulated immediately.</p></div><button className="secondary-button" disabled={props.working} onClick={props.onRefund}>Request full refund</button></div>}
      {order.status === 'refunded' && <div className="refund-success"><span>✓</span> Full refund completed · {money(order.refunds[0]?.amountMinor ?? order.totalMinor, order.currency)}</div>}

      {order.paymentAttempts.length > 0 && <div className="detail-section attempts-section"><h3>Payment attempts</h3>{order.paymentAttempts.map((attempt) => <div className="event-row" key={attempt.id}><span className={attempt.outcome === 'succeeded' ? 'event-icon success' : 'event-icon failed'}>{attempt.outcome === 'succeeded' ? '✓' : '×'}</span><span><strong>{attempt.outcome === 'succeeded' ? 'Payment successful' : 'Payment failed'}</strong><small>{dateTime(attempt.createdAt)}</small></span></div>)}</div>}
      {order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' ? <div className="detail-section notification-section"><div className="section-title-row"><div><h3>Confirmation email</h3><p>Delivery runs separately from payment.</p></div></div>
        {email ? <div className="notification-row"><span className={email.status === 'delivered' ? 'notification-dot delivered' : email.status === 'failed' ? 'notification-dot failed' : 'notification-dot'} /><span><strong>{email.status === 'delivered' ? 'Delivered' : email.status === 'failed' ? 'Delivery failed' : email.status === 'retrying' ? 'Retry scheduled' : 'Queued for delivery'}</strong><small>{email.status === 'delivered' && email.deliveredAt ? dateTime(email.deliveredAt) : `${email.attempts} ${email.attempts === 1 ? 'attempt' : 'attempts'}`}{email.lastError ? ` · ${email.lastError}` : ''}</small></span></div> : <div className="notification-row"><span className="notification-dot" /><span><strong>Queued for delivery</strong><small>Refresh shortly to see the simulated delivery result.</small></span></div>}
      </div> : null}
    </article>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`status-badge status-${status}`}>{statusLabel(status)}</span>;
}
