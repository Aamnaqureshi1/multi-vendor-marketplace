import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CreditCard, HandCoins, Star, Trash2 } from 'lucide-react';
import { api, authPath, guestCart, useAction, useLoad, useSession } from '../session.jsx';
import { day, Empty, Field, formData, ItemLines, Load, METHODS, moment, Pages, Picture, plural, RiderCard, rs, Stars, Status, Table, Track, words } from '../ui.jsx';
import { ProductCard, Quantity } from './shop.jsx';
import { Stat } from '../charts.jsx';

const byStore = (items) => Object.values(items.reduce((g, i) => { const s = i.product.seller; (g[s._id] ??= { seller: s, items: [] }).items.push(i); return g; }, {}));
const sums = (cart, fee) => { const items = cart.items.reduce((t, i) => t + i.lineTotal, 0), delivery = byStore(cart.items).length * fee; return { items, delivery, total: items + delivery }; };
const Totals = ({ t, stores }) => <dl className="totals"><div><dt>Items</dt><dd>{rs(t.items)}</dd></div><div><dt>Delivery, {plural(stores, 'package')}</dt><dd>{rs(t.delivery)}</dd></div><div className="sum"><dt>Total</dt><dd>{rs(t.total)}</dd></div></dl>;
// The practice gateway is a page of this site; Stripe is another site.
const openPayment = (url, go) => (url.startsWith('/') ? go(url) : window.location.assign(url));

// The cart page itself, shared by customers and visitors.
function CartView({ cart, busy, onSet, onCheckout, note }) {
  const { config } = useSession();
  if (!cart.items.length) return <Empty to="/products" action="Browse products">Your cart is empty.</Empty>;
  return (
    <div className="split"><div>{byStore(cart.items).map((g) => (
      <section className="panel" key={g.seller._id}><h2 className="from"><small>Package from</small>{g.seller.storeName}</h2>
        <ul className="cart">{g.items.map(({ product: p, quantity, lineTotal, problem }) => <li key={p._id}><Picture src={p.image} /><div><Link to={`/products/${p._id}`}>{p.name}</Link><small>{rs(p.price)} each</small>{problem && <span className="sold-out">{problem}</span>}</div><Quantity value={quantity} max={Math.min(p.stock, 99)} busy={busy} onChange={(q) => onSet(p._id, q)} /><b>{rs(lineTotal)}</b><button className="icon-btn" disabled={busy} onClick={() => onSet(p._id, 0)} aria-label={`Remove ${p.name}`}><Trash2 size={18} /></button></li>)}</ul></section>))}</div>
      <aside className="panel summary"><h2>Order summary</h2><Totals t={sums(cart, config.deliveryFee)} stores={byStore(cart.items).length} />
        {cart.items.some((i) => i.problem) ? <p className="sold-out">Fix the marked products to continue.</p> : <button className="btn big block" onClick={onCheckout}>Proceed to checkout</button>}
        {note && <p className="muted small-note">{note}</p>}</aside></div>
  );
}

export function CartPage() {
  const { config, setCartCount } = useSession();
  const first = useLoad('/cart');
  const [cart, setCart] = useState(null);
  const [run, busy] = useAction();
  const go = useNavigate();
  useEffect(() => { if (first.data) { setCart(first.data); setCartCount(first.data.count); } }, [first.data, setCartCount]);
  const set = (id, quantity) => run(async () => { const c = await api(`/cart/${id}`, { method: 'PUT', body: { quantity } }); setCart(c); setCartCount(c.count); });
  return (
    <div className="wrap page"><h1>Shopping cart</h1>
      <Load of={{ ...first, data: cart && config }}>{() => <CartView cart={cart} busy={busy} onSet={set} onCheckout={() => go('/checkout')} />}</Load>
    </div>
  );
}

// A visitor's cart: kept in the browser, priced with the live product data.
export function GuestCart() {
  const { config, setCartCount } = useSession();
  const [products, setProducts] = useState(null);
  const [items, setItems] = useState(guestCart.items);
  const go = useNavigate();
  useEffect(() => {
    Promise.all(guestCart.items().map((i) => api(`/products/${i.id}`).catch(() => null)))
      .then((list) => setProducts(new Map(list.filter(Boolean).map((p) => [p._id, p]))));
  }, []);
  const set = (id, quantity) => {
    const next = quantity ? items.map((i) => (i.id === id ? { id, quantity } : i)) : items.filter((i) => i.id !== id);
    guestCart.save(next); setItems(next); setCartCount(guestCart.count());
  };
  const cart = products && {
    items: items.filter((i) => products.has(i.id)).map(({ id, quantity }) => {
      const p = products.get(id);
      return { product: p, quantity, lineTotal: p.price * quantity, problem: p.stock < quantity ? (p.stock ? `Only ${p.stock} left` : 'Out of stock') : null };
    }),
  };
  return (
    <div className="wrap page"><h1>Shopping cart</h1>
      <Load of={{ data: cart && config && cart }}>{(c) => <CartView cart={c} onSet={set} onCheckout={() => go(authPath('/checkout'))} note="You create an account or log in on the next step. Your cart is kept." />}</Load>
    </div>
  );
}

function AddressForm({ onSaved }) {
  const { setUser, user } = useSession();
  const [run, busy] = useAction();
  return <form className="form" onSubmit={(e) => { const form = e.currentTarget, body = formData(e); run(async () => { const u = await api('/auth/addresses', { method: 'POST', body }); setUser(u); form.reset(); onSaved?.(u.addresses.at(-1)._id); }, 'Address saved'); }}>
    <div className="two"><Field label="Label" name="label" placeholder="Home" required maxLength={30} /><Field label="City" name="city" autoComplete="address-level2" required /></div>
    <Field label="Address" name="line" autoComplete="street-address" required minLength={5} />
    <Field label="Phone for the rider" name="phone" type="tel" defaultValue={user.phone} required />
    <button className="btn quiet" disabled={busy}>Save address</button></form>;
}

export function Checkout() {
  const { user, config, setCartCount } = useSession();
  const cart = useLoad('/cart');
  const [address, setAddress] = useState(user.addresses[0]?._id);
  const [method, setMethod] = useState('cod');
  const [adding, setAdding] = useState(!user.addresses.length);
  const [run, busy] = useAction();
  const go = useNavigate();
  const place = (total) => run(async () => {
    try {
      const r = await api('/checkout', { method: 'POST', body: { addressId: address, method, expectedTotal: total } });
      setCartCount(0);
      if (r.paymentUrl) openPayment(r.paymentUrl, go); else go(`/orders/${r.orderId}`, { replace: true });
    } catch (e) { cart.reload(); throw e; }
  });
  return (
    <div className="wrap page"><h1>Checkout</h1>
      <Load of={{ ...cart, data: cart.data && config && cart.data }}>{(c) => !c.items.length ? <Empty to="/products" action="Browse products">Your cart is empty.</Empty> : (
        <div className="split"><div>
          <section className="panel"><h2>Deliver to</h2>
            <div className="choices">{user.addresses.map((a) => <label key={a._id}><input type="radio" name="address" checked={address === a._id} onChange={() => setAddress(a._id)} /><span><b>{a.label}</b>{a.line}, {a.city}<small>{a.phone}</small></span></label>)}</div>
            {adding ? <AddressForm onSaved={(id) => { setAddress(id); setAdding(false); }} /> : <button className="link" onClick={() => setAdding(true)}>Add another address</button>}</section>
          <section className="panel"><h2>Pay with</h2><div className="choices">{config.paymentMethods.map((m) => <label key={m.id}><input type="radio" name="method" checked={method === m.id} onChange={() => setMethod(m.id)} />{m.id === 'cod' ? <HandCoins aria-hidden /> : <CreditCard aria-hidden />}<span><b>{m.label}</b>{m.id === 'cod' ? 'Pay the rider when your package arrives.' : m.id === 'stripe' ? 'You continue on Stripe. Test cards only.' : 'Shows how a card payment works. Test cards only.'}</span></label>)}</div></section>
        </div>
          <aside className="panel"><h2>Your order</h2>{byStore(c.items).map((g) => <div key={g.seller._id}><h3>{g.seller.storeName}</h3><ItemLines items={g.items.map((i) => ({ ...i.product, product: i.product._id, quantity: i.quantity }))} /></div>)}
            <Totals t={sums(c, config.deliveryFee)} stores={byStore(c.items).length} />
            <button className="btn big" disabled={busy || !address} onClick={() => place(sums(c, config.deliveryFee).total)}>{method === 'cod' ? 'Place order' : 'Place order and pay'}</button>
            {!address && <p className="muted">Save an address first.</p>}</aside></div>)}</Load>
    </div>
  );
}

export function PayPage() {
  const { id } = useParams();
  const pay = useLoad(`/sandbox/${id}`);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = useNavigate(), form = useRef();
  useEffect(() => { setError(''); setBusy(false); }, [id]); // a new payment page opened for another try
  const retry = async (order) => { // after a decline: open a fresh payment for the same order
    setBusy(true); setError('');
    try { openPayment((await api(`/orders/${order}/pay`, { method: 'POST' })).paymentUrl, go); }
    catch (x) { setError(x.message); setBusy(false); }
  };
  const submit = async (e) => {
    const body = formData(e); setBusy(true); setError('');
    try { const r = await api(`/sandbox/${id}`, { method: 'POST', body }); go(`/orders/${r.order}?payment=done`, { replace: true }); }
    catch (x) { setError(x.message); setBusy(false); if (x.status === 402) pay.reload(); }
  };
  const fill = (n) => { const f = form.current.elements; f.card.value = n; f.expiry.value = '12/40'; f.cvc.value = '123'; };
  return (
    <main className="pay"><Load of={pay}>{(p) => (
      <div className="panel form"><Link to="/" className="logo"><img src="/icon.svg" alt="" width="34" height="34" />MultiMart</Link>
        <p className="notice"><CreditCard size={18} aria-hidden /><span>Practice payment gateway. No money moves. Never enter a real card.</span></p>
        <p className="muted">Amount to pay</p><h1>{rs(p.amount)}</h1><p>Order {p.orderNumber}</p>
        {error && <p className="notice bad" role="alert"><span>{error}</span></p>}
        {p.status === 'pending' ? <><form ref={form} className="form" onSubmit={submit} autoComplete="off">
          <Field label="Test card number" name="card" inputMode="numeric" placeholder="4242 4242 4242 4242" required maxLength={23} />
          <div className="two"><Field label="Expiry (MM/YY)" name="expiry" placeholder="12/40" required maxLength={5} /><Field label="CVC" name="cvc" inputMode="numeric" placeholder="123" required maxLength={3} /></div>
          <button className="btn big" disabled={busy}>Pay {rs(p.amount)}</button></form>
          <div className="test-cards"><h2>Test cards</h2>{[['4242 4242 4242 4242', 'Payment works'], ['4000 0000 0000 0002', 'Bank declines'], ['4000 0000 0000 9995', 'Not enough balance']].map(([n, l]) => <button type="button" key={n} onClick={() => fill(n)}><span>{n}</span>{l}</button>)}</div></>
          : p.status === 'failed' ? <><p>This card did not work. You can try again with another card.</p><button type="button" className="btn big" disabled={busy} onClick={() => retry(p.order)}>Try another card</button></>
            : <p>This payment is closed ({words(p.status).toLowerCase()}).</p>}
        <Link to={`/orders/${p.order}`}>Back to the order</Link></div>)}</Load></main>
  );
}

export function Orders() {
  const [params] = useSearchParams();
  const list = useLoad(`/orders?page=${params.get('page') || 1}`);
  return (
    <div className="wrap page"><div className="section-head"><h1>My orders</h1><Link to="/payments">Payments and refunds</Link></div>
      <Load of={list}>{(d) => !d.items.length ? <Empty to="/products" action="Browse products">You have not ordered anything yet.</Empty> : <><ul className="order-list">{d.items.map((o) => <li key={o._id}><Link to={`/orders/${o._id}`} className="panel"><div><b>{o.orderNumber}</b><small>{day(o.createdAt)}</small></div><div className="thumbs">{o.packages.flatMap((p) => p.items).slice(0, 4).map((i, k) => <Picture key={k} src={i.image} alt={i.name} />)}</div><Status value={o.status} /><b>{rs(o.total)}</b></Link></li>)}</ul><Pages data={d} /></>}</Load></div>
  );
}

export function OrderPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const order = useLoad(`/orders/${id}`);
  const { say } = useSession();
  const [run, busy] = useAction();
  const go = useNavigate();
  const sessionId = params.get('session_id'), result = params.get('payment');
  const { reload } = order;
  useEffect(() => { // coming back from a payment page
    if (sessionId) api(`/orders/${id}/confirm-stripe`, { method: 'POST', body: { sessionId } }).then(() => say('Payment received'), (e) => say(e.message, true)).finally(() => { setParams({}, { replace: true }); reload(); });
    else if (result) { say(result === 'done' ? 'Payment received' : 'Payment not finished. You can pay from this page.', result !== 'done'); setParams({}, { replace: true }); }
  }, [sessionId, result]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = order.data && !['delivered', 'cancelled'].includes(order.data.status);
  useEffect(() => { if (!open) return undefined; const t = setInterval(reload, 15000); return () => clearInterval(t); }, [open, reload]); // live tracking
  const cancel = (packageId, text) => window.confirm(text) && run(async () => { await api(`/orders/${id}/cancel`, { method: 'POST', body: { packageId } }); reload(); }, 'Cancelled');
  return (
    <div className="wrap page"><Load of={order}>{(o) => <>
      <div className="section-head"><div><h1>Order {o.orderNumber}</h1><p className="muted">Placed {moment(o.createdAt)}</p></div><Status value={o.status} /></div>
      {o.status === 'awaiting_payment' && <div className="notice pay-now"><span>Pay before {moment(o.payBefore)}. After that the order is cancelled and the products go back on sale.</span><button className="btn" disabled={busy} onClick={() => run(async () => openPayment((await api(`/orders/${id}/pay`, { method: 'POST' })).paymentUrl, go))}>Pay {rs(o.total)}</button><button className="btn quiet" disabled={busy} onClick={() => cancel(undefined, 'Cancel this order?')}>Cancel order</button></div>}
      <div className="split"><div>{o.packages.map((p) => (
        <section className="panel" key={p._id}><div className="panel-head"><h2>{p.storeName}</h2>{o.status !== 'awaiting_payment' && ['pending', 'confirmed'].includes(p.status) && <button className="link danger" disabled={busy} onClick={() => cancel(p._id, `Cancel the package from ${p.storeName}?`)}>Cancel package</button>}</div>
          {o.status !== 'awaiting_payment' && <Track pkg={p} />}
          {p.rider && p.status !== 'cancelled' && <><h3>{p.status === 'delivered' ? 'Delivered by' : 'Your rider'}</h3><RiderCard rider={p.rider} /></>}
          <ItemLines items={p.items} />
          {p.status === 'delivered' && <p className="muted">Want to rate a product? {p.items.map((i, k) => <span key={i.product}>{k > 0 && ', '}<Link to={`/products/${i.product}`}>{i.name}</Link></span>)}</p>}
        </section>))}</div>
        <aside><section className="panel"><h2>Payment</h2><p>{METHODS[o.paymentMethod]} <Status value={o.paymentStatus} /></p><Totals t={{ items: o.itemsTotal, delivery: o.deliveryTotal, total: o.total }} stores={o.packages.length} />
          {o.transactions.length > 0 && <><h3>Transactions</h3><ul className="txns">{o.transactions.map((t) => <li key={t._id}><div><b>{words(t.type)}</b><b>{t.type === 'refund' ? '+' : ''}{rs(t.amount)}</b></div><small>{t.reference}{t.cardLast4 && `, card ending ${t.cardLast4}`}</small><Status value={t.status} />{t.failureReason && <small>{t.failureReason}</small>}</li>)}</ul></>}</section>
          <section className="panel"><h2>Deliver to</h2><p>{o.shippingAddress.line}, {o.shippingAddress.city}<br />{o.shippingAddress.phone}</p></section></aside></div>
    </>}</Load></div>
  );
}

export function Payments() {
  const [params] = useSearchParams();
  const list = useLoad(`/my-transactions?page=${params.get('page') || 1}`);
  return <div className="wrap page"><h1>Payments and refunds</h1><Load of={list}>{(d) => <><Table head={['Reference', 'Date', 'Order', 'Type', 'Method', '#Amount', 'Status']} empty="No payments yet.">{d.items.map((t) => <tr key={t._id}><td>{t.reference}</td><td>{moment(t.createdAt)}</td><td><Link to={`/orders/${t.order}`}>{t.orderNumber}</Link></td><td>{words(t.type)}</td><td>{METHODS[t.gateway]}</td><td className="num">{rs(t.amount)}</td><td><Status value={t.status} /></td></tr>)}</Table><Pages data={d} /></>}</Load></div>;
}

export function PasswordForm() {
  const [run, busy] = useAction();
  return <form className="panel form" onSubmit={(e) => { const form = e.currentTarget, body = formData(e); run(async () => { await api('/auth/password', { method: 'POST', body }); form.reset(); }, 'Password changed'); }}><h2>Password</h2><Field label="Current password" name="current" type="password" autoComplete="current-password" required /><Field label="New password" name="next" type="password" autoComplete="new-password" minLength={8} required /><button className="btn" disabled={busy}>Change password</button></form>;
}
export function Account() {
  const { user, setUser } = useSession();
  const [run, busy] = useAction();
  return (
    <div className="wrap page"><h1>Account</h1><div className="grid-2">
      <div><form className="panel form" onSubmit={(e) => { const body = formData(e); run(async () => setUser(await api('/auth/me', { method: 'PATCH', body })), 'Details saved'); }}><h2>Your details</h2><Field label="Full name" name="name" defaultValue={user.name} required /><Field label="Email" value={user.email} disabled readOnly /><Field label="Mobile number" name="phone" type="tel" defaultValue={user.phone} required /><button className="btn" disabled={busy}>Save details</button></form><PasswordForm /></div>
      <section className="panel"><h2>Addresses</h2><ul className="lines">{user.addresses.map((a) => <li key={a._id}><span><b>{a.label}</b><small>{a.line}, {a.city}</small><small>{a.phone}</small></span><button className="icon-btn" disabled={busy} aria-label={`Delete ${a.label}`} onClick={() => run(async () => setUser(await api(`/auth/addresses/${a._id}`, { method: 'DELETE' })), 'Address deleted')}><Trash2 size={18} /></button></li>)}</ul><h3>Add an address</h3><AddressForm /></section></div></div>
  );
}

export function Overview() {
  const { user } = useSession();
  const page = useLoad('/my-overview');
  return <Load of={page}>{(d) => <><h1>Welcome, {user.name.split(' ')[0]}</h1>
    <div className="stats"><Stat label="Orders placed" value={d.orders} note={`${plural(d.delivered, 'package')} delivered`} /><Stat label="On the way or in progress" value={d.active.length === 5 ? '5 or more' : d.active.length} /><Stat label="Total spent" value={rs(d.spent)} note={d.refunded ? `${rs(d.refunded)} refunded` : 'Delivered packages'} /><Stat label="Reviews written" value={d.reviews} /></div>
    <div className="section-head"><h2>Current orders</h2><Link to="/orders">All orders</Link></div>
    {!d.active.length ? <section className="panel"><Empty to="/products" action="Browse products">No order is on its way right now.</Empty></section>
      : d.active.map((o) => <section className="panel" key={o._id}><div className="panel-head"><div><h3><Link to={`/orders/${o._id}`}>{o.orderNumber}</Link></h3><small>{day(o.createdAt)}, {rs(o.total)}</small></div>{o.status === 'awaiting_payment' ? <Link className="btn" to={`/orders/${o._id}`}>Pay now</Link> : <Status value={o.status} />}</div>
        {o.status !== 'awaiting_payment' && o.packages.map((p) => <div key={p._id} className="mini-pack"><p><b>{p.storeName}</b> {p.items.map((i) => i.name).join(', ')}</p><Track pkg={p} />{p.rider && p.status === 'out_for_delivery' && <RiderCard rider={p.rider} />}</div>)}</section>)}
    <div className="grid-2"><section className="panel"><h2>Waiting for your review</h2>{d.awaitingReview.length ? <ul className="lines">{d.awaitingReview.map((p) => <li key={p._id}><Picture src={p.image} /><span>{p.name}<small>Delivered {day(p.at)}</small></span><Link className="btn quiet" to={`/products/${p._id}#reviews`}><Star size={16} aria-hidden />Review</Link></li>)}</ul> : <p className="muted">You have reviewed everything you received.</p>}</section>
      <section className="panel"><h2>Your favourite shops</h2>{d.byStore.length ? <Table head={['Shop', '#Spent']}>{d.byStore.map((s) => <tr key={s._id}><td>{s._id}</td><td className="num">{rs(s.total)}</td></tr>)}</Table> : <p className="muted">They appear after your first delivery.</p>}</section></div></>}</Load>;
}

export function Wishlist() {
  const list = useLoad('/wishlist');
  return <><h1>Wishlist</h1><Load of={list}>{(d) => (d.length ? <div className="products">{d.map((p) => <ProductCard key={p._id} p={p} onChange={list.reload} />)}</div> : <Empty to="/products" action="Browse products">Your wishlist is empty. Press the heart on a product to save it here.</Empty>)}</Load></>;
}

export function MyReviews() {
  const [params] = useSearchParams();
  const list = useLoad(`/my-reviews?page=${params.get('page') || 1}`);
  const [run, busy] = useAction();
  return <><h1>My reviews</h1><Load of={list}>{(d) => !d.items.length ? <Empty to="/orders" action="My orders">You have not written a review yet. You can review a product after it is delivered.</Empty> : <><ul className="reviews panel">{d.items.map((r) => <li key={r._id}><div>{r.product && <Picture src={r.product.image} className="tiny" />}{r.product?.isActive && r.product.isListed ? <Link to={`/products/${r.product._id}`}>{r.product.name}</Link> : <b>{r.product?.name}</b>}<Stars value={r.rating} /><small>{day(r.createdAt)}</small><button className="icon-btn push" disabled={busy} aria-label="Delete review" onClick={() => window.confirm('Delete this review?') && run(async () => { await api(`/reviews/${r._id}`, { method: 'DELETE' }); list.reload(); }, 'Review deleted')}><Trash2 size={16} /></button></div>{r.comment && <p>{r.comment}</p>}</li>)}</ul><Pages data={d} /></>}</Load></>;
}
