// Review list for the seller (own products) and the admin (all products, with delete).
import { Trash2 } from 'lucide-react';
import { api, useAction, useLoad } from '../session.jsx';
import { day, Load, Pages, Picture, SearchBox, Stars, Table, Tabs, useFilters } from '../ui.jsx';

export function ReviewsPage({ base }) {
  const [params] = useFilters();
  const list = useLoad(`${base}/reviews?${params}`);
  const [run, busy] = useAction();
  const admin = base === '/admin';
  return <><h1>Reviews</h1><div className="tool-row"><Tabs name="rating" options={[['', 'All'], ...[5, 4, 3, 2, 1].map((n) => [String(n), n === 1 ? '1 star' : `${n} stars`])]} />{admin && <SearchBox label="Customer or comment" />}</div>
    <Load of={list}>{(d) => <><Table head={['Product', ...(admin ? ['Store'] : []), 'Rating', 'Comment', 'Customer', ...(admin ? [''] : [])]} empty="No reviews here.">{d.items.map((r) => <tr key={r._id}><td><span className="with-pic"><Picture src={r.product?.image} />{r.product?.name}</span></td>{admin && <td>{r.seller?.storeName}</td>}<td><Stars value={r.rating} /></td><td>{r.comment}</td><td>{r.customerName}<small>{day(r.createdAt)}</small></td>{admin && <td className="row-actions"><button className="icon-btn" disabled={busy} aria-label="Delete review" onClick={() => window.confirm('Delete this review? The rating is recalculated.') && run(async () => { await api(`/reviews/${r._id}`, { method: 'DELETE' }); list.reload(); }, 'Review deleted')}><Trash2 size={18} /></button></td>}</tr>)}</Table><Pages data={d} /></>}</Load></>;
}
