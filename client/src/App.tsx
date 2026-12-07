import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from './api';
import type { Admin, Category, Customer, Order, Product } from './types';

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
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('fena-demo-token'));
  const [loginEmail, setLoginEmail] = useState('ana@example.test');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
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

  const email = customer?.email ?? '';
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
    if (!token) { setOrders([]); return; }
    try {
      const result = await api.orders(token);
      setOrders(result);
      setSelectedOrderId((current) => current && result.some((item) => item.id === current) ? current : result[0]?.id ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load orders.');
    }
  }, [token]);

  useEffect(() => {
    api.products()
      .then((productRows) => setProducts(productRows))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not connect to the Orders API.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!token) { setCustomer(null); setAuthLoading(false); return; }
    setAuthLoading(true);
    api.me(token)
      .then((signedInCustomer) => { setCustomer(signedInCustomer); setLoginEmail(signedInCustomer.email); })
      .catch(() => { localStorage.removeItem('fena-demo-token'); setToken(null); setCustomer(null); })
      .finally(() => setAuthLoading(false));
  }, [token]);

  useEffect(() => {
    if (tab !== 'orders' || !token) return;
    void loadOrders();
    const timer = window.setInterval(() => { void loadOrders(); }, 4_000);
    return () => window.clearInterval(timer);
  }, [loadOrders, tab, token]);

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
    if (!customer || !token) { setError('Log in with an existing customer account first.'); return; }
    if (cartCount < 1) { setError('Add at least one product to your basket.'); return; }
    setPlacingOrder(true);
    try {
      const created = await api.createOrder(token, {
        email: customer.email,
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
    if (!token) return;
    const updated = await api.order(id, token);
    setOrders((current) => [updated, ...current.filter((item) => item.id !== id)]);
    return updated;
  };

  const submitPayment = async (outcome: 'succeeded' | 'failed') => {
    if (!selectedOrder) return;
    setWorking(true);
    setError('');
    try {
      if (!token) return;
      const updated = await api.pay(selectedOrder.id, outcome, token);
      setOrders((current) => current.map((item) => item.id === updated.id ? updated : item));
      if (outcome === 'succeeded') api.products().then(setProducts).catch(() => undefined);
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
      if (!token) return;
      const updated = await api.refund(selectedOrder.id, token);
      setOrders((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice('Full refund simulated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Refund could not be processed.');
    } finally {
      setWorking(false);
    }
  };

  const simulateEmailFailure = async () => {
    if (!token) return;
    try {
      await api.simulateEmailFailures(1, token);
      setNotice('The next confirmation email attempt will fail once, then retry.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not configure the email simulation.');
    }
  };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const result = await api.login(loginEmail, loginPassword);
      localStorage.setItem('fena-demo-token', result.token);
      setCustomer(result.customer);
      setToken(result.token);
      setLoginEmail(result.customer.email);
      setLoginPassword('');
      setError('');
    } catch (reason) {
      setLoginError(reason instanceof Error ? reason.message : 'Could not log in.');
    } finally {
      setLoginBusy(false);
    }
  };

  const signOut = async () => {
    const activeToken = token;
    localStorage.removeItem('fena-demo-token');
    setToken(null);
    setCustomer(null);
    setOrders([]);
    setSelectedOrderId(null);
    setCart({});
    setCouponCode('');
    setTab('shop');
    setBasketOpen(false);
    if (activeToken) { try { await api.logout(activeToken); } catch { /* local logout still completes if the API has restarted */ } }
  };

  const cartPanel = (
    <CartPanel
      products={products}
      cart={cart}
      currency={currency}
      email={email}
      couponCode={couponCode}
      setCouponCode={setCouponCode}
      cartSubtotal={cartSubtotal}
      placingOrder={placingOrder}
      onQuantity={changeQuantity}
      onPlaceOrder={placeOrder}
    />
  );

  if (window.location.pathname.startsWith('/admin')) return <AdminPortal />;

  if (authLoading) {
    return <div className="auth-loading"><span className="spinner" /> Checking your session…</div>;
  }
  if (!customer || !token) {
    return <LoginScreen
      email={loginEmail}
      password={loginPassword}
      error={loginError}
      busy={loginBusy}
      setEmail={setLoginEmail}
      setPassword={setLoginPassword}
      onSubmit={handleLogin}
    />;
  }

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
          <button className="signout-button" onClick={() => void signOut()}><span>↪</span> Sign out</button>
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
              <div className="panel-heading"><div><h2>Order history</h2><p>Signed in as {email}</p></div><button className="icon-button" onClick={() => void loadOrders()} aria-label="Refresh order list">↻</button></div>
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
  products: Product[]; cart: Cart; currency: 'GBP' | 'EUR'; email: string;
  couponCode: string; setCouponCode: (value: string) => void; cartSubtotal: number;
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
        <input id="checkout-email" className="text-input" type="email" value={props.email} readOnly />
        <small>This order will be created for the signed-in customer.</small>
      </div>
      <button className="checkout-button" disabled={rows.length === 0 || props.placingOrder} onClick={props.onPlaceOrder}>
        {props.placingOrder ? <><span className="spinner small" /> Creating order…</> : <>Continue to payment <span>→</span></>}
      </button>
      <p className="secure-note"><span>◈</span> Payment is simulated. No payment details are collected.</p>
    </div>
  );
}

const demoAccounts = [
  { name: 'Ana Murphy', email: 'ana@example.test', password: 'testpassword1', country: 'United Kingdom' },
  { name: 'Liam Byrne', email: 'liam@example.test', password: 'testpassword2', country: 'Ireland' },
  { name: 'Mia Campbell', email: 'mia@example.test', password: 'testpassword3', country: 'United Kingdom' },
];

function LoginScreen(props: {
  email: string; password: string; error: string; busy: boolean;
  setEmail: (value: string) => void; setPassword: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div className="login-shell">
      <header className="login-topbar"><a className="brand" href="#login"><span className="brand-mark">f</span><span>fena</span></a><span className="login-demo-pill"><span className="status-dot" /> Local assessment demo</span></header>
      <main className="login-main">
        <section className="login-intro">
          <p className="eyebrow">CUSTOMER CHECKOUT</p>
          <h1>Welcome back.</h1>
          <p>Sign in to browse products, simulate checkout and manage your orders.</p>
          <div className="login-illustration" aria-hidden="true"><div className="login-art-card"><span>f</span><i /><i /><i /></div><div className="login-art-circle" /><div className="login-art-spark">✦</div></div>
          <div className="login-points"><span><b>✓</b> Your own customer profile</span><span><b>✓</b> Orders stay separate by account</span></div>
        </section>
        <section className="login-card">
          <div className="login-card-heading"><span className="login-lock">⌑</span><div><h2>Sign in</h2><p>Use one of the sample customer accounts.</p></div></div>
          <form onSubmit={props.onSubmit}>
            <label className="field-label" htmlFor="login-email">Email address</label>
            <input id="login-email" className="text-input login-input" type="email" autoComplete="username" required value={props.email} onChange={(event) => props.setEmail(event.target.value)} placeholder="you@example.com" />
            <label className="field-label password-label" htmlFor="login-password">Password</label>
            <div className="password-input-wrap"><input id="login-password" className="text-input login-input" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={props.password} onChange={(event) => props.setPassword(event.target.value)} placeholder="Enter your password" /><button type="button" className="show-password" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div>
            {props.error && <div className="login-error" role="alert">{props.error}</div>}
            <button className="login-submit" type="submit" disabled={props.busy}>{props.busy ? <><span className="spinner small" /> Signing in…</> : <>Continue <span>→</span></>}</button>
          </form>
          <div className="demo-account-heading"><span>DEMO ACCOUNTS</span><i /></div>
          <div className="demo-account-list">{demoAccounts.map((account) => (
            <button className="demo-account" type="button" key={account.email} onClick={() => { props.setEmail(account.email); props.setPassword(account.password); }}>
              <span className="demo-avatar">{account.name.slice(0, 1)}</span>
              <span className="demo-account-main"><strong>{account.name}</strong><small>{account.email}</small></span>
              <span className="demo-account-side"><small>{account.country}</small><code>{account.password}</code></span>
            </button>
          ))}</div>
          <p className="login-footnote">These sample credentials are stored in the local JSON seed file. This is a demo login, not production authentication.</p>
        </section>
      </main>
      <footer className="login-footer">Fena Orders <span>·</span> Local application <a className="admin-entry-link" href="/admin/login">Admin sign in <span>→</span></a></footer>
    </div>
  );
}

function AdminPortal() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('fena-admin-token'));
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'customers'>('orders');
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [email, setEmail] = useState('admin@example.test');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const isProductsPage = window.location.pathname === '/admin/products';

  useEffect(() => {
    if (!token) { setAdmin(null); setAuthLoading(false); return; }
    setAuthLoading(true);
    setDataLoading(true);
    Promise.all([
      api.adminMe(token), api.adminCustomers(token), api.adminOrders(token), api.adminProducts(token),
    ]).then(([currentAdmin, customerRows, orderRows, productRows]) => {
      setAdmin(currentAdmin);
      setCustomers(customerRows);
      setOrders(orderRows);
      setProducts(productRows);
      setEmail(currentAdmin.email);
    }).catch(() => {
      localStorage.removeItem('fena-admin-token');
      setToken(null);
      setAdmin(null);
    }).finally(() => { setAuthLoading(false); setDataLoading(false); });
  }, [token]);

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      const result = await api.adminLogin(email, password);
      localStorage.setItem('fena-admin-token', result.token);
      setAdmin(result.admin);
      setToken(result.token);
      setPassword('');
      window.history.replaceState(null, '', '/admin');
    } catch (reason) {
      setLoginError(reason instanceof Error ? reason.message : 'Could not sign in as admin.');
    } finally {
      setLoginBusy(false);
    }
  };

  const signOutAdmin = async () => {
    const activeToken = token;
    localStorage.removeItem('fena-admin-token');
    setToken(null);
    setAdmin(null);
    setSelectedOrder(null);
    if (activeToken) { try { await api.adminLogout(activeToken); } catch { /* clear this browser even if the API has restarted */ } }
    window.location.href = '/admin/login';
  };

  const openOrder = async (id: string) => {
    if (!token) return;
    setDetailLoading(true);
    try { setSelectedOrder(await api.adminOrder(id, token)); }
    catch (reason) { setLoginError(reason instanceof Error ? reason.message : 'Could not load order details.'); }
    finally { setDetailLoading(false); }
  };

  if (authLoading) return <div className="auth-loading"><span className="spinner" /> Checking admin session…</div>;
  if (!token || !admin) return <AdminLoginScreen email={email} password={password} busy={loginBusy} error={loginError} setEmail={setEmail} setPassword={setPassword} onSubmit={submitLogin} />;

  const pendingOrders = orders.filter((order) => order.status === 'pending_payment').length;
  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <a className="brand" href="/admin"><span className="brand-mark">f</span><span>fena</span></a>
        <span className="admin-badge">ADMIN</span>
        <div className="admin-topbar-actions"><span className="admin-name"><span className="admin-avatar">{admin.name.slice(0, 1)}</span>{admin.name}</span><a className="store-link" href="/">Customer shop</a><button className="signout-button" onClick={() => void signOutAdmin()}>↪ Sign out</button></div>
      </header>
      <main className="admin-page">
        <div className="admin-page-heading"><div><p className="eyebrow">FENA · ADMINISTRATION</p><h1>Overview</h1><p>Review customer accounts, orders and product stock.</p></div><span className="admin-session-label"><span className="status-dot" /> Admin session</span></div>
        <div className="admin-stats">
          <div className="admin-stat"><span className="admin-stat-icon teal">♙</span><span><small>Customers</small><strong>{customers.length}</strong></span></div>
          <div className="admin-stat"><span className="admin-stat-icon violet">▤</span><span><small>Total orders</small><strong>{orders.length}</strong></span></div>
          <div className="admin-stat"><span className="admin-stat-icon amber">◷</span><span><small>Awaiting payment</small><strong>{pendingOrders}</strong></span></div>
          <div className="admin-stat"><span className="admin-stat-icon blue">◇</span><span><small>Products</small><strong>{products.length}</strong></span></div>
        </div>
        <nav className="admin-tabs" aria-label="Admin sections">
          <button className={!isProductsPage && activeTab === 'orders' ? 'admin-tab active' : 'admin-tab'} onClick={() => { setActiveTab('orders'); if (isProductsPage) window.location.href = '/admin'; }}>Orders</button>
          <button className={!isProductsPage && activeTab === 'customers' ? 'admin-tab active' : 'admin-tab'} onClick={() => { setActiveTab('customers'); if (isProductsPage) window.location.href = '/admin'; }}>Customers</button>
          <a className={isProductsPage ? 'admin-tab active' : 'admin-tab'} href="/admin/products">Products</a>
        </nav>
        {dataLoading ? <div className="loading-card"><span className="spinner" /> Loading admin data…</div> : isProductsPage ? (
          <section className="admin-panel">
            <div className="admin-panel-heading"><div><h2>Products in stock</h2><p>Current inventory counts after successful payments.</p></div><span className="admin-count-pill">{products.length} products</span></div>
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Product</th><th>Category</th><th>GBP</th><th>EUR</th><th>In stock</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.id}</small></td><td>{categoryLabel(product.category)}</td><td>{product.priceList.gbpMinor === null ? '—' : money(product.priceList.gbpMinor, 'GBP')}</td><td>{product.priceList.eurMinor === null ? '—' : money(product.priceList.eurMinor, 'EUR')}</td><td><StockBadge count={product.inStock} canBackorder={product.allowSellingWhenOutOfStock} /></td></tr>)}</tbody></table></div>
          </section>
        ) : activeTab === 'customers' ? (
          <section className="admin-panel">
            <div className="admin-panel-heading"><div><h2>All customers</h2><p>Customer profiles and completed or abandoned order totals.</p></div><span className="admin-count-pill">{customers.length} customers</span></div>
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Customer</th><th>Delivery</th><th>Currency</th><th>Completed</th><th>Abandoned</th></tr></thead><tbody>{customers.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.email}</small></td><td>{item.deliveryCountry === 'GB' ? 'United Kingdom' : 'Ireland'}</td><td>{item.orderCurrency}</td><td>{item.completedOrdersCount ?? 0}</td><td>{item.abandonedOrdersCount ?? 0}</td></tr>)}</tbody></table></div>
          </section>
        ) : (
          <section className="admin-orders-layout">
            <div className="admin-panel admin-orders-panel">
              <div className="admin-panel-heading"><div><h2>All orders</h2><p>Select an order to inspect its details.</p></div><span className="admin-count-pill">{orders.length} orders</span></div>
              <div className="admin-order-list">{orders.length === 0 ? <div className="admin-empty">No orders have been created yet.</div> : orders.map((order) => <button key={order.id} className={selectedOrder?.id === order.id ? 'admin-order-row active' : 'admin-order-row'} onClick={() => void openOrder(order.id)}>
                <span className="admin-order-glyph">{order.status === 'confirmed' ? '✓' : order.status === 'refunded' ? '↶' : '◷'}</span><span className="admin-order-copy"><strong>{order.id.slice(0, 8).toUpperCase()}</strong><small>{order.customerEmail} · {dateTime(order.createdAt)}</small></span><span className="admin-order-total"><strong>{money(order.totalMinor, order.currency)}</strong><StatusBadge status={order.status} /></span>
              </button>)}</div>
            </div>
            <div className="admin-panel admin-order-detail-panel">
              {detailLoading ? <div className="detail-loading"><span className="spinner" /> Loading order…</div> : selectedOrder ? <AdminOrderDetail order={selectedOrder} /> : <div className="admin-empty-detail"><span>▤</span><strong>Order details</strong><p>Choose an order from the list.</p></div>}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function AdminLoginScreen(props: {
  email: string; password: string; busy: boolean; error: string;
  setEmail: (value: string) => void; setPassword: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className="admin-login-shell">
      <header className="login-topbar"><a className="brand" href="/admin/login"><span className="brand-mark">f</span><span>fena</span></a><span className="admin-badge">ADMIN</span></header>
      <main className="admin-login-main"><section className="admin-login-card">
        <span className="admin-lock-icon">⌑</span><p className="eyebrow">RESTRICTED AREA</p><h1>Administrator sign in</h1><p className="admin-login-intro">Sign in to review customers, orders and product stock.</p>
        <form onSubmit={props.onSubmit}><label className="field-label" htmlFor="admin-email">Admin email</label><input id="admin-email" className="text-input login-input" type="email" autoComplete="username" required value={props.email} onChange={(event) => props.setEmail(event.target.value)} />
          <label className="field-label password-label" htmlFor="admin-password">Password</label><input id="admin-password" className="text-input login-input" type="password" autoComplete="current-password" required value={props.password} onChange={(event) => props.setPassword(event.target.value)} />
          {props.error && <div className="login-error" role="alert">{props.error}</div>}
          <button className="login-submit" type="submit" disabled={props.busy}>{props.busy ? 'Signing in…' : <>Sign in to admin <span>→</span></>}</button>
        </form>
        <div className="admin-demo-credential"><small>LOCAL DEMO ACCOUNT</small><strong>admin@example.test</strong><code>adminpassword1</code></div>
        <a className="back-to-customer" href="/">← Back to customer sign in</a>
      </section></main>
    </div>
  );
}

function AdminOrderDetail({ order }: { order: Order }) {
  return <article className="admin-order-detail"><p className="eyebrow">ORDER DETAILS</p><div className="admin-order-detail-title"><h2>{order.id.slice(0, 8).toUpperCase()}</h2><StatusBadge status={order.status} /></div>
    <p className="admin-order-customer">{order.customerEmail}<br /><small>{dateTime(order.createdAt)} · {order.deliveryCountry} · {order.currency}</small></p>
    <h3>Items</h3>{order.items.map((item) => <div className="admin-detail-line" key={item.id}><span><strong>{item.productName}</strong><small>{item.quantity} × {money(item.unitPriceMinor, order.currency)}</small></span><strong>{money(item.lineSubtotalMinor - item.lineDiscountMinor + item.lineTaxMinor, order.currency)}</strong></div>)}
    <div className="admin-detail-totals"><div><span>Subtotal</span><span>{money(order.subtotalMinor, order.currency)}</span></div>{order.discountMinor > 0 && <div><span>Discount</span><span>−{money(order.discountMinor, order.currency)}</span></div>}<div><span>VAT</span><span>{money(order.taxMinor, order.currency)}</span></div><div className="grand-total"><strong>Total</strong><strong>{money(order.totalMinor, order.currency)}</strong></div></div>
    <div className="admin-payment-summary"><span>Payment</span><StatusBadge status={order.paymentStatus} /></div>
    {order.paymentAttempts.length > 0 && <><h3>Payment attempts</h3>{order.paymentAttempts.map((attempt) => <div className="admin-event" key={attempt.id}><span>{attempt.outcome === 'succeeded' ? '✓' : '×'}</span>{attempt.outcome} · {dateTime(attempt.createdAt)}</div>)}</>}
    {order.refunds.length > 0 && <div className="admin-refund-summary">Refunded {money(order.refunds[0].amountMinor, order.currency)}</div>}
  </article>;
}

function StockBadge({ count, canBackorder }: { count: number; canBackorder: boolean }) {
  return <span className={count > 0 ? 'stock-badge available' : 'stock-badge empty'}>{count > 0 ? `${count} available` : canBackorder ? '0 · backorder' : '0 · out of stock'}</span>;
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
