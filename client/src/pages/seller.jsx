import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api, useAction, useLoad, useSession } from '../session.jsx';
import { count, Dialog, Field, formData, ItemLines, Load, METHODS, moment, Pages, Picture, RiderCard, rs, Status, Table, Tabs, useFilters, words } from '../ui.jsx';
import { Reports, Stat } from '../charts.jsx';
import { PackageActions } from './packages.jsx';
import { PasswordForm } from './customer.jsx';

export function Waiting() {
  const { user, setUser } = useSession();
  const [run, busy] = useAction();
  const { status, statusReason, storeName } = user.store;
  return <div className="empty"><h1>{status === 'pending' ? `${storeName} is waiting for approval` : `${storeName} is ${status}`}</h1><p>{status === 'pending' ? 'The admin checks every new store. You can add products as soon as it is approved.' : `Reason from the admin: ${statusReason}`}</p><button className="btn quiet" disabled={busy} onClick={() => run(async () => setUser(await api('/auth/me')), 'Status checked')}>Check again</button></div>;
}

export function Overview() {
  const page = useLoad('/seller/overview');
  return <Load of={page}>{({ stats, analytics, lowStock }) => {
    const toDo = analytics.byStatus.filter((s) => ['pending', 'confirmed', 'packed'].includes(s.status)).reduce((t, s) => t + s.count, 0);
    return <><h1>Overview</h1>
      <div className="stats"><Stat label="Revenue" value={rs(stats.totalRevenue)} note={`${rs(stats.netEarnings)} after commission`} /><Stat label="Orders delivered" value={count(stats.completedOrders)} /><Stat label="Products sold" value={count(stats.productsSold)} /><Stat label="Store rating" value={stats.ratingCount ? `${stats.averageRating} / 5` : 'None yet'} note={`${stats.ratingCount} reviews`} /></div>
      <div className="grid-2"><section className="panel"><h2>To do</h2><p>{toDo ? `${toDo} ${toDo === 1 ? 'package needs' : 'packages need'} your attention.` : 'Every package is on its way.'}</p><Link className="btn" to="/seller/orders">Open orders</Link></section>
        <section className="panel"><h2>Low stock</h2>{lowStock.length ? <ul className="lines">{lowStock.map((p) => <li key={p._id}><Picture src={p.image} /><span>{p.name}</span><b className={p.stock ? 'low' : 'sold-out'}>{p.stock ? `${p.stock} left` : 'Sold out'}</b></li>)}</ul> : <p>All products have more than 5 in stock.</p>}</section></div>
      <Reports data={analytics} fileName="store-report" /></>;
  }}</Load>;
}

const STATUSES = ['pending', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled'];
export function Orders() {
  const [params] = useFilters();
  const list = useLoad(`/seller/orders?${params}`);
  return <><h1>Orders</h1><Tabs name="status" options={[['', 'All'], ...STATUSES.map((s) => [s, words(s)])]} />
    <Load of={list}>{(d) => !d.items.length ? <div className="empty"><p>No orders here.</p></div> : <>{d.items.map((o) => (
      <section className="panel order-row" key={o._id}><div className="panel-head"><h2>{o.orderNumber}</h2><small>{moment(o.createdAt)}</small><Status value={o.package.status} /></div>
        <div className="order-cols"><ItemLines items={o.package.items} /><div><b>{o.customerName}</b><p>{o.shippingAddress.line}, {o.shippingAddress.city}<br />{o.shippingAddress.phone}</p></div><div><b>{rs(o.package.total)}</b><p>{METHODS[o.paymentMethod]}<br />{o.paymentMethod === 'cod' && o.package.status !== 'delivered' && o.package.status !== 'cancelled' ? 'Rider collects the cash' : `Order payment: ${words(o.paymentStatus).toLowerCase()}`}</p></div></div>
        {o.package.rider && <RiderCard rider={o.package.rider} />}
        <PackageActions base="/seller" orderId={o._id} pkg={o.package} city={o.shippingAddress.city} onDone={list.reload} /></section>))}<Pages data={d} /></>}</Load></>;
}

function ProductForm({ product, onDone, onClose }) {
  const categories = useLoad('/categories');
  const [image, setImage] = useState(product?.image || '');
  const [run, busy] = useAction();
  const upload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    run(async () => {
      if (file.size > 2e6) throw new Error('The picture is too large. Use one under 2 MB.');
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('The picture could not be read.')); r.readAsDataURL(file); });
      setImage((await api('/seller/images', { method: 'POST', body: { data } })).image);
    }, 'Picture uploaded');
  };
  const save = (e) => { const { file: _, ...f } = formData(e); run(async () => { await api(`/seller/products${product ? `/${product._id}` : ''}`, { method: product ? 'PUT' : 'POST', body: { ...f, image, price: Number(f.price), oldPrice: f.oldPrice ? Number(f.oldPrice) : null, stock: Number(f.stock), stockWas: product?.stock } }); onDone(); }, product ? 'Product saved' : 'Product added'); };
  return <Dialog title={product ? 'Edit product' : 'Add product'} onClose={onClose}><Load of={categories}>{(cats) => <form className="form" onSubmit={save}>
    <Field label="Name" name="name" defaultValue={product?.name} required minLength={3} maxLength={100} />
    <Field label="Category"><select name="category" defaultValue={product?.category._id || ''} required><option value="" disabled>Choose a category</option>{cats.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>
    <Field label="Description"><textarea name="description" rows="4" defaultValue={product?.description} required minLength={10} maxLength={2000} /></Field>
    <div className="two"><Field label="Price in rupees" name="price" type="number" min="1" step="1" defaultValue={product?.price} required /><Field label="Old price (optional)" name="oldPrice" type="number" min="1" step="1" defaultValue={product?.oldPrice || ''} hint="Fill in to show a discount" /></div>
    <Field label="Stock" name="stock" type="number" min="0" step="1" defaultValue={product?.stock} required />
    <div className="upload"><Picture src={image} alt="Product picture" /><Field label="Picture" name="file" type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} hint="PNG, JPG or WebP, up to 2 MB" /></div>
    <button className="btn big" disabled={busy}>{product ? 'Save product' : 'Add product'}</button></form>}</Load></Dialog>;
}
export function Products() {
  const [params] = useFilters();
  const list = useLoad(`/seller/products?${params}`);
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  return <><div className="section-head"><h1>Products</h1><button className="btn" onClick={() => setEdit('new')}><Plus size={18} aria-hidden />Add product</button></div>
    <Load of={list}>{(d) => <><Table head={['Product', 'Category', '#Price', '#Stock', '#Sold', '#Rating', '']} empty="No products yet. Add your first one.">{d.items.map((p) => <tr key={p._id}><td><span className="with-pic"><Picture src={p.image} />{p.name}</span></td><td>{p.category.name}</td><td className="num">{rs(p.price)}{p.discountPercent > 0 && <small>-{p.discountPercent}%</small>}</td><td className={`num ${p.stock === 0 ? 'sold-out' : p.stock <= 5 ? 'low' : ''}`}>{p.stock}</td><td className="num">{p.soldCount}</td><td className="num">{p.ratingCount ? p.averageRating : 'None'}</td><td className="row-actions"><button className="icon-btn" onClick={() => setEdit(p)} aria-label={`Edit ${p.name}`}><Pencil size={18} /></button><button className="icon-btn" disabled={busy} onClick={() => window.confirm(`Delete ${p.name}? Old orders keep it.`) && run(async () => { await api(`/seller/products/${p._id}`, { method: 'DELETE' }); list.reload(); }, 'Product deleted')} aria-label={`Delete ${p.name}`}><Trash2 size={18} /></button></td></tr>)}</Table><Pages data={d} /></>}</Load>
    {edit && <ProductForm product={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} />}</>;
}

export function Transactions() {
  const [params] = useFilters();
  const list = useLoad(`/seller/transactions?${params}`);
  return <><h1>Transactions</h1><p className="muted">When a package is delivered, the marketplace keeps its commission and the rest is your payout.</p><Load of={list}>{(d) => <><Table head={['Reference', 'Date', 'Order', 'Type', '#Amount', 'Status']} empty="No transactions yet. They appear after your first delivery.">{d.items.map((t) => <tr key={t._id}><td>{t.reference}</td><td>{moment(t.createdAt)}</td><td>{t.orderNumber}</td><td>{words(t.type)}</td><td className="num">{t.type === 'commission' ? '−' : ''}{rs(t.amount)}</td><td><Status value={t.status} /></td></tr>)}</Table><Pages data={d} /></>}</Load></>;
}

export function StoreProfile() {
  const { user, setUser } = useSession();
  const [run, busy] = useAction();
  const s = user.store;
  return <><div className="section-head"><h1>Store profile</h1><Link to={`/stores/${s.slug}`}>View my shop</Link></div><div className="grid-2"><form className="panel form" onSubmit={(e) => { const body = { ...formData(e), storeName: s.storeName }; run(async () => setUser(await api('/seller/store', { method: 'PATCH', body })), 'Store saved'); }}><h2>{s.storeName}</h2><Field label="City" name="city" defaultValue={s.city} required /><Field label="Description"><textarea name="description" rows="4" maxLength="400" defaultValue={s.description} /></Field><Field label="Awning colour" name="color" type="color" defaultValue={s.color} /><p className="muted">Commission: {Math.round(s.commissionRate * 100)}% of every delivered package.</p><button className="btn" disabled={busy}>Save store</button></form><PasswordForm /></div></>;
}
