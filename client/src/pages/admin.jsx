import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api, useAction, useLoad } from '../session.jsx';
import { count, day, Dialog, Field, formData, ItemLines, Load, METHODS, moment, Pages, Picture, plural, RiderCard, rs, SearchBox, Status, Table, Tabs, Track, useFilters, words } from '../ui.jsx';
import { Reports, Stat } from '../charts.jsx';
import { PackageActions } from './packages.jsx';

export function Overview() {
  const page = useLoad('/admin/overview');
  return <Load of={page}>{({ analytics, users, money, pendingSellers, activeRiders, failedRefunds }) => <><h1>Marketplace overview</h1>
    {pendingSellers > 0 && <p className="notice"><span>{pendingSellers === 1 ? 'One new store is' : `${pendingSellers} new stores are`} waiting for approval.</span><Link className="btn" to="/admin/users?role=seller">Review stores</Link></p>}
    {failedRefunds > 0 && <p className="notice bad"><span>{plural(failedRefunds, 'refund')} failed.</span><Link className="btn" to="/admin/transactions?type=refund&status=failed">Open refunds</Link></p>}
    <div className="stats"><Stat label="Payments received" value={rs(money.payment)} note={`${rs(money.refund)} refunded`} /><Stat label="Commission earned" value={rs(money.commission)} note={`${rs(money.payout)} paid to sellers`} /><Stat label="Customers" value={count(users.customer)} note={`${count(users.seller)} sellers, ${plural(users.admin, 'admin')}`} /><Stat label="Riders on duty" value={count(activeRiders)} /></div>
    <Reports data={analytics} fileName="marketplace-report" /></>}</Load>;
}

function ReasonDialog({ title, onClose, onSave }) {
  return <Dialog title={title} onClose={onClose}><form className="form" onSubmit={(e) => onSave(formData(e).reason)}><Field label="Reason for the seller" name="reason" required maxLength={200} /><button className="btn danger">{title}</button></form></Dialog>;
}
export function UsersPage() {
  const [params] = useFilters();
  const role = params.get('role') || 'customer';
  const list = useLoad(`/admin/users?${params}`);
  const [ask, setAsk] = useState(null);
  const [run, busy] = useAction();
  const store = (id, status, reason) => run(async () => { await api(`/admin/sellers/${id}/status`, { method: 'POST', body: { status, reason } }); setAsk(null); list.reload(); }, `Store ${status}`);
  const block = (u) => (u.isBlocked || window.confirm(`Block ${u.name}? They are logged out at once.`)) && run(async () => { await api(`/admin/users/${u._id}`, { method: 'PATCH', body: { isBlocked: !u.isBlocked } }); list.reload(); }, u.isBlocked ? 'User unblocked' : 'User blocked');
  const seller = role === 'seller';
  return <><h1>Users</h1><div className="tool-row"><Tabs name="role" options={[['', 'Customers'], ['seller', 'Sellers'], ['admin', 'Admins']]} /><SearchBox label="Name or email" /></div>
    <Load of={list}>{(d) => <><Table head={['Name', 'Phone', 'Joined', ...(seller ? ['Store', 'Store status', '#Revenue'] : []), 'Account', '']} empty="No users found.">{d.items.map((u) => <tr key={u._id}><td>{u.name}<small>{u.email}</small></td><td>{u.phone}</td><td>{day(u.createdAt)}</td>
      {seller && <><td>{u.store?.storeName}<small>{u.store?.city}</small></td><td>{u.store && <Status value={u.store.status} />}</td><td className="num">{rs(u.store?.stats?.totalRevenue)}</td></>}
      <td><Status value={u.isBlocked ? 'blocked' : 'active'} /></td>
      <td className="row-actions">{seller && u.store && <>{u.store.status !== 'approved' && <button className="btn" disabled={busy} onClick={() => store(u.store._id, 'approved')}>Approve</button>}{u.store.status === 'pending' && <button className="link danger" onClick={() => setAsk([u.store._id, 'rejected', 'Reject store'])}>Reject</button>}{u.store.status === 'approved' && <button className="link danger" onClick={() => setAsk([u.store._id, 'suspended', 'Suspend store'])}>Suspend</button>}</>}{u.role !== 'admin' && <button className="link" disabled={busy} onClick={() => block(u)}>{u.isBlocked ? 'Unblock' : 'Block'}</button>}</td></tr>)}</Table><Pages data={d} /></>}</Load>
    {ask && <ReasonDialog title={ask[2]} onClose={() => setAsk(null)} onSave={(reason) => store(ask[0], ask[1], reason)} />}</>;
}

const ORDER_STATUSES = ['awaiting_payment', 'placed', 'processing', 'on_the_way', 'delivered', 'cancelled'];
export function OrdersPage() {
  const [params] = useFilters();
  const list = useLoad(`/admin/orders?${params}`);
  const [openId, setOpenId] = useState(null);
  return <><h1>Orders</h1><div className="tool-row"><Tabs name="status" options={[['', 'All'], ...ORDER_STATUSES.map((s) => [s, words(s)])]} /><SearchBox label="Order number or customer" /></div>
    <Load of={list}>{(d) => { const open = d.items.find((o) => o._id === openId); return <><Table head={['Order', 'Customer', 'Stores', 'Rider', 'Payment', '#Total', 'Status', '']} empty="No orders found.">{d.items.map((o) => <tr key={o._id}><td>{o.orderNumber}<small>{moment(o.createdAt)}</small></td><td>{o.customerName}<small>{o.shippingAddress.city}</small></td><td>{o.packages.map((p) => p.storeName).join(', ')}</td><td>{o.packages.filter((p) => p.rider).map((p) => p.rider.name).join(', ') || <span className="muted">Not assigned</span>}</td><td>{METHODS[o.paymentMethod]}<small>{words(o.paymentStatus)}</small></td><td className="num">{rs(o.total)}</td><td><Status value={o.status} /></td><td><button className="link" onClick={() => setOpenId(o._id)}>Open</button></td></tr>)}</Table><Pages data={d} />
      {open && <Dialog title={`Order ${open.orderNumber}`} onClose={() => setOpenId(null)}><p>{open.customerName}, {open.shippingAddress.line}, {open.shippingAddress.city}, {open.shippingAddress.phone}</p>{open.packages.map((p) => <section className="panel" key={p._id}><h3>{p.storeName}</h3><Track pkg={p} />{p.rider && <RiderCard rider={p.rider} />}<ItemLines items={p.items} /><PackageActions base="/admin" orderId={open._id} pkg={p} city={open.shippingAddress.city} unpaid={open.status === 'awaiting_payment'} onDone={list.reload} /></section>)}</Dialog>}</>; }}</Load></>;
}

function RiderForm({ rider, onClose, onDone }) {
  const [run, busy] = useAction();
  return <Dialog title={rider ? 'Edit rider' : 'Add rider'} onClose={onClose}><form className="form" onSubmit={(e) => { const body = formData(e); run(async () => { await api(`/admin/riders${rider ? `/${rider._id}` : ''}`, { method: rider ? 'PUT' : 'POST', body }); onDone(); }, rider ? 'Rider saved' : 'Rider added'); }}>
    <Field label="Full name" name="name" defaultValue={rider?.name} required /><div className="two"><Field label="Mobile number" name="phone" type="tel" placeholder="03001234567" defaultValue={rider?.phone} required /><Field label="City" name="city" defaultValue={rider?.city} required /></div>
    <div className="two"><Field label="Vehicle"><select name="vehicleType" defaultValue={rider?.vehicleType || 'bike'}><option value="bike">Bike</option><option value="car">Car</option><option value="van">Van</option></select></Field><Field label="Vehicle number" name="vehicleNumber" defaultValue={rider?.vehicleNumber} placeholder="LEB-4521" required /></div>
    <button className="btn big" disabled={busy}>{rider ? 'Save rider' : 'Add rider'}</button></form></Dialog>;
}
function Deliveries({ rider, onClose }) {
  const list = useLoad(`/admin/riders/${rider._id}/deliveries`);
  return <Dialog title={`Deliveries by ${rider.name}`} onClose={onClose}><Load of={list}>{(d) => <Table head={['Order', 'From', 'To', 'Given to rider', 'Status']} empty="No deliveries yet.">{d.map((x, i) => <tr key={i}><td>{x.orderNumber}</td><td>{x.storeName}</td><td>{x.city}</td><td>{moment(x.assignedAt)}</td><td><Status value={x.status} /></td></tr>)}</Table>}</Load></Dialog>;
}
export function Riders() {
  const [params] = useFilters();
  const list = useLoad(`/admin/riders?${params}`);
  const [form, setForm] = useState(null), [show, setShow] = useState(null);
  const [run, busy] = useAction();
  return <><div className="section-head"><h1>Riders</h1><button className="btn" onClick={() => setForm('new')}><Plus size={18} aria-hidden />Add rider</button></div><div className="tool-row"><SearchBox label="Name, phone, city or vehicle" /></div>
    <Load of={list}>{(d) => <><Table head={['Rider', 'City', 'Vehicle', '#Carrying now', '#Delivered', 'Duty', '']} empty="No riders found.">{d.items.map((r) => <tr key={r._id}><td>{r.name}<small>{r.phone}</small></td><td>{r.city}</td><td>{words(r.vehicleType)}<small>{r.vehicleNumber}</small></td><td className="num">{r.stats.activeDeliveries}</td><td className="num">{r.stats.completedDeliveries}</td><td><Status value={r.isActive ? 'active' : 'off'} label={r.isActive ? 'On duty' : 'Off duty'} /></td><td className="row-actions"><button className="link" onClick={() => setShow(r)}>Deliveries</button><button className="link" disabled={busy} onClick={() => run(async () => { await api(`/admin/riders/${r._id}`, { method: 'PUT', body: { isActive: !r.isActive } }); list.reload(); }, r.isActive ? 'Rider is off duty' : 'Rider is on duty')}>{r.isActive ? 'Set off duty' : 'Set on duty'}</button><button className="icon-btn" onClick={() => setForm(r)} aria-label={`Edit ${r.name}`}><Pencil size={18} /></button></td></tr>)}</Table><Pages data={d} /></>}</Load>
    {form && <RiderForm rider={form === 'new' ? null : form} onClose={() => setForm(null)} onDone={() => { setForm(null); list.reload(); }} />}{show && <Deliveries rider={show} onClose={() => setShow(null)} />}</>;
}

export function Transactions() {
  const [params, set] = useFilters();
  const list = useLoad(`/admin/transactions?${params}`);
  const [run, busy] = useAction();
  return <><h1>Transactions</h1><div className="tool-row"><Tabs name="type" options={[['', 'All'], ['payment', 'Payments'], ['refund', 'Refunds'], ['commission', 'Commission'], ['payout', 'Payouts']]} /><select aria-label="Status" value={params.get('status') || ''} onChange={(e) => set({ status: e.target.value })}><option value="">Any status</option>{['pending', 'succeeded', 'failed', 'cancelled'].map((s) => <option key={s} value={s}>{words(s)}</option>)}</select><SearchBox label="Reference or order number" /></div>
    <Load of={list}>{(d) => <><Table head={['Reference', 'Order', 'Type', 'From or to', 'Method', '#Amount', 'Status', '']} empty="No transactions found.">{d.items.map((t) => <tr key={t._id}><td>{t.reference}<small>{moment(t.createdAt)}</small></td><td>{t.orderNumber}</td><td>{words(t.type)}</td><td>{['commission', 'payout'].includes(t.type) ? t.seller?.storeName : t.customer?.name}</td><td>{METHODS[t.gateway]}{t.cardLast4 && <small>Card ending {t.cardLast4}</small>}</td><td className="num">{rs(t.amount)}</td><td><Status value={t.status} />{t.failureReason && <small>{t.failureReason}</small>}</td><td>{t.type === 'refund' && t.status === 'failed' && <button className="btn" disabled={busy} onClick={() => run(async () => { await api(`/admin/transactions/${t._id}/retry`, { method: 'POST' }); list.reload(); }, 'Refund sent')}>Try again</button>}</td></tr>)}</Table><Pages data={d} /></>}</Load></>;
}

export function Products() {
  const [params] = useFilters();
  const list = useLoad(`/admin/products?${params}`);
  const [run, busy] = useAction();
  return <><h1>Products</h1><div className="tool-row"><SearchBox label="Product name" /></div><Load of={list}>{(d) => <><Table head={['Product', 'Store', 'Category', '#Price', '#Stock', '#Sold', '']} empty="No products found.">{d.items.map((p) => <tr key={p._id}><td><span className="with-pic"><Picture src={p.image} />{p.name}</span></td><td>{p.seller.storeName}</td><td>{p.category.name}</td><td className="num">{rs(p.price)}</td><td className="num">{p.stock}</td><td className="num">{p.soldCount}</td><td className="row-actions"><button className="icon-btn" disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => window.confirm(`Remove ${p.name} from the marketplace?`) && run(async () => { await api(`/admin/products/${p._id}`, { method: 'DELETE' }); list.reload(); }, 'Product removed')}><Trash2 size={18} /></button></td></tr>)}</Table><Pages data={d} /></>}</Load></>;
}

export function Categories() {
  const list = useLoad('/categories');
  const [form, setForm] = useState(null);
  const [run, busy] = useAction();
  const c = form === 'new' ? null : form;
  return <><div className="section-head"><h1>Categories</h1><button className="btn" onClick={() => setForm('new')}><Plus size={18} aria-hidden />Add category</button></div>
    <Load of={list}>{(d) => <Table head={['Name', 'Description', '#Products', '']} empty="No categories yet.">{d.map((x) => <tr key={x._id}><td>{x.name}</td><td>{x.description}</td><td className="num">{x.productCount}</td><td className="row-actions"><button className="icon-btn" onClick={() => setForm(x)} aria-label={`Edit ${x.name}`}><Pencil size={18} /></button><button className="icon-btn" disabled={busy} onClick={() => window.confirm(`Delete ${x.name}?`) && run(async () => { await api(`/admin/categories/${x._id}`, { method: 'DELETE' }); list.reload(); }, 'Category deleted')} aria-label={`Delete ${x.name}`}><Trash2 size={18} /></button></td></tr>)}</Table>}</Load>
    {form && <Dialog title={c ? 'Edit category' : 'Add category'} onClose={() => setForm(null)}><form className="form" onSubmit={(e) => { const body = formData(e); run(async () => { await api(`/admin/categories${c ? `/${c._id}` : ''}`, { method: c ? 'PUT' : 'POST', body }); setForm(null); list.reload(); }, 'Category saved'); }}><Field label="Name" name="name" defaultValue={c?.name} required /><Field label="Description" name="description" defaultValue={c?.description} /><button className="btn big" disabled={busy}>Save category</button></form></Dialog>}</>;
}

const Plan = ({ p, label }) => <div><h4>{label}</h4>{p ? <dl><div><dt>Documents read</dt><dd>{count(p.documentsRead)}</dd></div><div><dt>Index keys read</dt><dd>{count(p.keysRead)}</dd></div><div><dt>Returned</dt><dd>{count(p.returned)}</dd></div><div className="plan"><dt>Plan</dt><dd>{p.stages.toReversed().join(', then ')}</dd></div></dl> : <p className="muted">Not possible. $text needs a text index.</p>}</div>;
function Documents({ names }) {
  const [name, setName] = useState(names[0]), [page, setPage] = useState(1);
  const docs = useLoad(`/admin/database/documents/${name}?page=${page}`);
  return <section className="panel"><div className="panel-head"><h2>Browse documents</h2><select className="short" aria-label="Collection" value={name} onChange={(e) => { setName(e.target.value); setPage(1); }}>{names.map((n) => <option key={n}>{n}</option>)}</select></div>
    <Load of={docs}>{(d) => <>{d.items.map((x) => <details key={x._id}><summary>{x.orderNumber || x.reference || x.storeName || x.name || x.customerName || x._id}<small>_id: {x._id}</small></summary><pre>{JSON.stringify(x, null, 2)}</pre></details>)}<div className="pages"><button className="btn quiet" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {d.page} of {d.pages}, {plural(d.total, 'document')}</span><button className="btn quiet" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button></div></>}</Load></section>;
}
export function DatabasePage() {
  const info = useLoad('/admin/database'), plans = useLoad('/admin/database/explain'), pipelines = useLoad('/admin/database/pipelines');
  const [fixes, setFixes] = useState(null);
  const [run, busy] = useAction();
  return <><h1>Database</h1><p className="muted">Live information from MongoDB: collections, indexes, validation rules and query plans. In MongoDB Compass, connect to <code>mongodb://127.0.0.1:27018/?directConnection=true</code> while the project runs on its own database.</p>
    {info.data && <Documents names={info.data.map((c) => c.name)} />}
    <section className="panel"><div className="panel-head"><h2>Computed totals</h2><button className="btn" disabled={busy} onClick={() => run(async () => setFixes((await api('/admin/database/reconcile', { method: 'POST' })).fixes))}>Check stored totals</button></div>
      <p>Seller, product and rider totals are stored and updated with every delivery. This recalculates them from the orders and repairs any difference.</p>
      {fixes && (fixes.length ? <Table head={['Record', 'Field', '#Stored', '#Correct']}>{fixes.map((f, i) => <tr key={i}><td>{f.record}</td><td><code>{f.field}</code></td><td className="num">{f.stored}</td><td className="num">{f.correct}</td></tr>)}</Table> : <p><Status value="active" label="All stored totals are correct" /></p>)}</section>
    <section className="panel"><h2>Queries with and without an index</h2><Load of={plans}>{(d) => d.map((q) => <div className="explain" key={q.title}><h3>{q.title}</h3><code>{q.query}</code><div className="grid-2"><Plan label="With index" p={q.withIndex} /><Plan label="Without index" p={q.withoutIndex} /></div></div>)}</Load></section>
    <section className="panel"><h2>Collections</h2><Load of={info}>{(d) => <Table head={['Collection', '#Documents', 'Indexes', 'Validation']}>{d.map((c) => <tr key={c.name}><td><b>{c.name}</b></td><td className="num">{count(c.documents)}</td><td>{c.indexes.map((i) => <code key={i.name} className="chip">{Object.entries(i.key).map(([k, v]) => `${k}: ${v}`).join(', ')}{i.unique && i.name !== '_id_' ? ' (unique)' : ''}{i.partial ? ' (partial)' : ''}</code>)}</td><td>{plural(c.rules, 'field rule')}<small>Required: {c.required.join(', ')}</small></td></tr>)}</Table>}</Load></section>
    <section className="panel"><h2>Aggregation pipelines</h2><Load of={pipelines}>{(d) => Object.entries(d).map(([name, p]) => <details key={name}><summary>{name}<small>{p.map((s) => Object.keys(s)[0]).join(', ')}</small></summary><pre>{JSON.stringify(p, null, 2)}</pre></details>)}</Load></section></>;
}
