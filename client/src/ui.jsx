import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bike, Car, Check, CircleX, Clock, ImageOff, PackageCheck, Star, Truck, X } from 'lucide-react';

const number = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 });
export const rs = (n) => `Rs ${number.format(n || 0)}`;
export const count = (n) => number.format(n || 0);
export const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
const tz = { timeZone: 'Asia/Karachi' };
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...tz }) : '');
export const moment = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, ...tz }) : '');
export const words = (s) => { const t = String(s || '').replaceAll('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
export const METHODS = { cod: 'Cash on delivery', sandbox: 'Card (practice gateway)', stripe: 'Card (Stripe test mode)', internal: 'Marketplace' };

const TONE = {
  delivered: 'good', paid: 'good', succeeded: 'good', approved: 'good', active: 'good',
  cancelled: 'bad', failed: 'bad', rejected: 'bad', suspended: 'bad', blocked: 'bad',
  out_for_delivery: 'info', on_the_way: 'info', packed: 'info', confirmed: 'info', processing: 'info',
};
const TONE_ICON = { good: Check, bad: CircleX, info: Truck, wait: Clock };
export function Status({ value, label }) {
  const tone = TONE[value] || 'wait', Icon = TONE_ICON[tone];
  return <span className={`status ${tone}`}><Icon size={14} aria-hidden />{label || words(value)}</span>;
}

export function Picture({ src, alt = '', ...rest }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return src && !broken ? <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} {...rest} /> : <span className="no-picture" role="img" aria-label={alt || 'No picture'}><ImageOff size={22} aria-hidden /></span>;
}

export function Stars({ value, total }) {
  if (total === 0) return <span className="stars muted">No reviews yet</span>;
  return <span className="stars" aria-label={`${value} out of 5${total ? `, ${plural(total, 'review')}` : ''}`}><Star size={15} fill="currentColor" aria-hidden /><b>{Number(value).toFixed(total === undefined ? 0 : 1)}</b>{total !== undefined && <span className="muted">({total})</span>}</span>;
}

export function Load({ of, children }) {
  if (of.error) return <div className="empty"><p>{of.error.message}</p><button className="btn quiet" onClick={of.reload}>Try again</button></div>;
  if (!of.data) return <div className="loading" role="status">Loading</div>;
  return children(of.data);
}
export const Empty = ({ children, to, action }) => <div className="empty"><p>{children}</p>{to && <Link className="btn" to={to}>{action}</Link>}</div>;

export function Field({ label, hint, children, ...input }) {
  return <label className="field"><span>{label}</span>{children || <input {...input} />}{hint && <small>{hint}</small>}</label>;
}
export const formData = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)); };

export function Dialog({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <div className="dialog-head"><h2>{title}</h2><button className="icon-btn" onClick={() => ref.current.close()} aria-label="Close"><X size={20} /></button></div>
      {children}
    </dialog>
  );
}

// Filters live in the address bar, so the Back button and shared links keep them.
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const set = (changes) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (!('page' in changes)) next.delete('page');
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    return next;
  });
  return [params, set];
}
export function Pages({ data }) {
  const [, set] = useFilters();
  if (data.pages < 2) return null;
  const go = (p) => { set({ page: p > 1 ? String(p) : '' }); window.scrollTo({ top: 0 }); };
  return <nav className="pages" aria-label="Pages"><button className="btn quiet" disabled={data.page <= 1} onClick={() => go(data.page - 1)}><ArrowLeft size={16} aria-hidden />Previous</button><span>Page {data.page} of {data.pages}</span><button className="btn quiet" disabled={data.page >= data.pages} onClick={() => go(data.page + 1)}>Next<ArrowRight size={16} aria-hidden /></button></nav>;
}
export function SearchBox({ label }) {
  const [params, set] = useFilters();
  return <form className="search-box" role="search" key={params.get('q')} onSubmit={(e) => set({ q: formData(e).q.trim() })}><input name="q" type="search" aria-label={label} placeholder={label} defaultValue={params.get('q') || ''} /><button className="btn quiet">Search</button></form>;
}
export function Tabs({ name, options }) {
  const [params, set] = useFilters();
  const now = params.get(name) || '';
  return <div className="tabs">{options.map(([v, label]) => <button key={v} aria-pressed={now === v} onClick={() => set({ [name]: v })}>{label}</button>)}</div>;
}

export function Table({ head, children, empty }) {
  const rows = Array.isArray(children) ? children : [children];
  if (!rows.length) return <Empty>{empty}</Empty>;
  return <div className="table-wrap"><table><thead><tr>{head.map((h, i) => <th key={i} className={h.startsWith('#') ? 'num' : ''} scope="col">{h.replace('#', '')}</th>)}</tr></thead><tbody>{rows}</tbody></table></div>;
}

export function RiderCard({ rider }) {
  const Icon = { bike: Bike, car: Car, van: Truck }[rider.vehicleType];
  return (
    <div className="rider">
      <span className="rider-icon"><Icon size={24} aria-hidden /></span>
      <div><b>{rider.name}</b><span>{words(rider.vehicleType)} {rider.vehicleNumber}</span></div>
      <a className="btn quiet" href={`tel:${rider.phone}`}>Call {rider.phone}</a>
    </div>
  );
}

const STEPS = [['pending', 'Placed'], ['confirmed', 'Confirmed'], ['packed', 'Packed'], ['out_for_delivery', 'With rider'], ['delivered', 'Delivered']];
export function Track({ pkg }) {
  const at = (s) => pkg.timeline.find((t) => t.status === s)?.at;
  if (pkg.status === 'cancelled') {
    const last = pkg.timeline.at(-1);
    return <p className="notice bad"><CircleX size={18} aria-hidden /><span>Cancelled on {moment(last.at)} by {last.by}{last.note ? `. ${last.note}` : ''}</span></p>;
  }
  const now = STEPS.findIndex(([s]) => s === pkg.status);
  return <ol className="track">{STEPS.map(([s, label], i) => <li key={s} className={i <= now ? 'done' : ''} aria-current={i === now ? 'step' : undefined}><span className="dot">{i <= now && (s === 'delivered' ? <PackageCheck size={14} aria-hidden /> : <Check size={14} aria-hidden />)}</span><b>{label}</b><small>{moment(at(s))}</small></li>)}</ol>;
}

export function ItemLines({ items }) {
  return <ul className="lines">{items.map((i) => <li key={i.product}><Picture src={i.image} /><span>{i.name}<small>{i.quantity} × {rs(i.price)}</small></span><b>{rs(i.price * i.quantity)}</b></li>)}</ul>;
}

export function download(name, rows) {
  const cell = (v) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replaceAll('"', '""')}"`; };
  const url = URL.createObjectURL(new Blob(['\ufeff', rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
