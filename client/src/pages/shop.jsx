import { useState } from 'react';
import credits from '../photo-credits.json';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Heart, MapPin, Minus, Plus, Trash2 } from 'lucide-react';
import { api, useAction, useLoad, useSession } from '../session.jsx';
import { day, Empty, Field, formData, Load, Pages, Picture, plural, rs, Stars, useFilters } from '../ui.jsx';

export function HeartButton({ id, name, onChange, text }) {
  const { user, setUser } = useSession();
  const [run, busy] = useAction();
  const go = useNavigate();
  if (user && user.role !== 'customer') return null;
  const saved = Boolean(user?.wishlist?.includes(id));
  const toggle = () => (user ? run(async () => { const wishlist = await api(`/wishlist/${id}`, { method: 'PUT', body: { saved: !saved } }); setUser((u) => ({ ...u, wishlist })); onChange?.(); }, saved ? 'Removed from wishlist' : 'Added to wishlist') : go(`/login?next=/products/${id}`));
  return <button type="button" className={text ? 'btn quiet big' : 'heart'} aria-pressed={saved} aria-label={`Wishlist: ${name}`} disabled={busy} onClick={toggle}><Heart size={20} fill={saved ? '#C2185B' : 'none'} color={saved ? '#C2185B' : 'currentColor'} aria-hidden />{text && (saved ? 'In wishlist' : 'Wishlist')}</button>;
}

export function ProductCard({ p, onChange }) {
  return (
    <article className="card">
      <Link to={`/products/${p._id}`} className="product">
        <Picture src={p.image} alt="" />
        <h3>{p.name}</h3>
        <span className="by"><i style={{ background: p.seller.color }} />{p.seller.storeName}</span>
        <div className="price-line"><b>{rs(p.price)}</b>{p.discountPercent > 0 && <><s>{rs(p.oldPrice)}</s><em>-{p.discountPercent}%</em></>}</div>
        <div className="product-foot">{p.stock === 0 ? <span className="sold-out">Sold out</span> : <Stars value={p.averageRating} total={p.ratingCount} />}{p.soldCount > 0 && <small>{p.soldCount} sold</small>}</div>
      </Link>
      <HeartButton id={p._id} name={p.name} onChange={onChange} />
    </article>
  );
}

function Shopfront({ s }) {
  return (
    <Link to={`/stores/${s.slug}`} className="front" style={{ '--c': s.color }}>
      <span className="sign">{s.storeName}</span>
      <span className="awning" aria-hidden />
      <span className="window">{s.products.map((p) => <Picture key={p._id} src={p.image} alt="" />)}</span>
      <span className="step"><span><MapPin size={14} aria-hidden />{s.city}</span><span>{plural(s.productCount, 'product')}</span></span>
    </Link>
  );
}

export function Home() {
  const stores = useLoad('/stores'), categories = useLoad('/categories'), popular = useLoad('/products?sort=popular'), deals = useLoad('/products?deals=1&sort=discount'), fresh = useLoad('/products?sort=newest');
  return (
    <>
      <section className="street">
        <div className="wrap"><h1>Many shops, one cart. Every door is a different seller.</h1><p>Ajrak from Hyderabad, pottery from Multan, chappals from Peshawar. Fill one cart and each shop sends its own package.</p></div>
        <Load of={stores}>{(list) => <div className="lane" tabIndex={0} role="group" aria-label="Shops">{list.map((s) => <Shopfront key={s._id} s={s} />)}</div>}</Load>
      </section>
      <div className="wrap page">
        <div className="section-head"><h2>Shop by category</h2></div>
        <Load of={categories}>{(list) => <nav className="cats" aria-label="Categories">{list.filter((c) => c.productCount).map((c) => <Link key={c._id} to={`/products?category=${c.slug}`}><Picture src={c.image} /><b>{c.name}</b><small>{plural(c.productCount, 'product')}</small></Link>)}</nav>}</Load>
        <section className="deals"><div className="section-head"><h2>Biggest discounts</h2><Link to="/products?deals=1&sort=discount">See all offers</Link></div>
          <Load of={deals}>{(d) => <div className="products">{d.items.slice(0, 5).map((p) => <ProductCard key={p._id} p={p} />)}</div>}</Load></section>
        <div className="section-head"><h2>Selling well this year</h2><Link to="/products">See all products</Link></div>
        <Load of={popular}>{(d) => <div className="products">{d.items.slice(0, 10).map((p) => <ProductCard key={p._id} p={p} />)}</div>}</Load>
        <div className="section-head later"><h2>New in the shops</h2><Link to="/products?sort=newest">See newest</Link></div>
        <Load of={fresh}>{(d) => <div className="products">{d.items.slice(0, 5).map((p) => <ProductCard key={p._id} p={p} />)}</div>}</Load>
      </div>
    </>
  );
}

const SORTS = [['', 'Most popular'], ['discount', 'Biggest discount'], ['newest', 'Newest'], ['price_low', 'Price: low to high'], ['price_high', 'Price: high to low'], ['rating', 'Best rated']];
export function Browse() {
  const [params, set] = useFilters();
  const list = useLoad(`/products?${params}`), categories = useLoad('/categories'), stores = useLoad('/stores');
  const [wide] = useState(() => window.matchMedia('(min-width: 861px)').matches);
  const v = (k) => params.get(k) || '';
  return (
    <div className="wrap page browse">
      <details className="filters" open={wide}><summary>Filters</summary><form key={params.toString()} onSubmit={(e) => { const f = formData(e); set({ min: f.min, max: f.max }); }}>
        <Field label="Category"><select value={v('category')} onChange={(e) => set({ category: e.target.value })}><option value="">All categories</option>{categories.data?.map((c) => <option key={c._id} value={c.slug}>{c.name}</option>)}</select></Field>
        <Field label="Shop"><select value={v('store')} onChange={(e) => set({ store: e.target.value })}><option value="">All shops</option>{stores.data?.map((s) => <option key={s._id} value={s.slug}>{s.storeName}</option>)}</select></Field>
        <fieldset><legend>Price in rupees</legend><div className="range"><input name="min" type="number" min="0" placeholder="From" aria-label="Lowest price" defaultValue={v('min')} /><input name="max" type="number" min="0" placeholder="To" aria-label="Highest price" defaultValue={v('max')} /><button className="btn quiet">Apply</button></div></fieldset>
        <label className="check"><input type="checkbox" checked={v('inStock') === '1'} onChange={(e) => set({ inStock: e.target.checked ? '1' : '' })} />Only products in stock</label>
        <label className="check"><input type="checkbox" checked={v('deals') === '1'} onChange={(e) => set({ deals: e.target.checked ? '1' : '' })} />Only offers</label>
        {params.size > 0 && <Link to="/products">Clear filters</Link>}
      </form></details>
      <section>
        <div className="section-head"><h1>{v('q') ? `Results for "${v('q')}"` : categories.data?.find((c) => c.slug === v('category'))?.name || (v('deals') ? 'Offers' : 'All products')}</h1><Field label="Sort by"><select value={v('sort')} onChange={(e) => set({ sort: e.target.value })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
        <Load of={list}>{(d) => d.items.length ? <><p className="muted">{plural(d.total, 'product')}</p><div className="products">{d.items.map((p) => <ProductCard key={p._id} p={p} />)}</div><Pages data={d} /></> : <Empty to="/products" action="Show all products">No product matches. Try a shorter word or fewer filters.</Empty>}</Load>
      </section>
    </div>
  );
}

export function StorePage() {
  const { slug } = useParams();
  const [params] = useFilters();
  const store = useLoad(`/stores/${slug}`), list = useLoad(`/products?store=${slug}&page=${params.get('page') || 1}`);
  return (
    <Load of={store}>{(s) => <>
      <section className="store-head" style={{ '--c': s.color }}><span className="awning" aria-hidden /><div className="wrap"><h1>{s.storeName}</h1><p>{s.description}</p><p className="facts"><span><MapPin size={16} aria-hidden />{s.city}</span><Stars value={s.stats.averageRating} total={s.stats.ratingCount} /><span>{plural(s.stats.completedOrders, 'order')} delivered</span></p></div></section>
      <div className="wrap page"><Load of={list}>{(d) => d.items.length ? <><div className="products">{d.items.map((p) => <ProductCard key={p._id} p={p} />)}</div><Pages data={d} /></> : <Empty>This shop has no products yet.</Empty>}</Load></div>
    </>}</Load>
  );
}

export function Quantity({ value, max, onChange, busy }) {
  return <div className="qty" role="group" aria-label="Quantity"><button type="button" onClick={() => onChange(value - 1)} disabled={busy || value <= 1} aria-label="One less"><Minus size={16} /></button><output>{value}</output><button type="button" onClick={() => onChange(value + 1)} disabled={busy || value >= max} aria-label="One more"><Plus size={16} /></button></div>;
}

const ReviewItem = ({ r, onDelete }) => <li><div><b>{r.customerName}</b><Stars value={r.rating} /><small>{day(r.createdAt)}</small>{onDelete && <button className="icon-btn" onClick={onDelete} aria-label="Delete review"><Trash2 size={16} /></button>}</div>{r.comment && <p>{r.comment}</p>}</li>;

function AllReviews({ id, onChange }) {
  const [page, setPage] = useState(1);
  const list = useLoad(`/products/${id}/reviews?page=${page}`);
  const { user } = useSession();
  const [run] = useAction();
  return <Load of={list}>{(d) => <><ul className="reviews">{d.items.map((r) => <ReviewItem key={r._id} r={r} onDelete={user?.role === 'admin' || (user && user._id === r.customer) ? () => window.confirm('Delete this review?') && run(async () => { await api(`/reviews/${r._id}`, { method: 'DELETE' }); list.reload(); onChange(); }, 'Review deleted') : null} />)}</ul>
    {d.pages > 1 && <div className="pages"><button className="btn quiet" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button><span>Page {page} of {d.pages}</span><button className="btn quiet" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Older</button></div>}</>}</Load>;
}

export function ProductPage() {
  const { id } = useParams();
  return <ProductView key={id} id={id} />;
}
function ProductView({ id }) {
  const product = useLoad(`/products/${id}`);
  const { user, setCartCount } = useSession();
  const [quantity, setQuantity] = useState(1);
  const [all, setAll] = useState(false);
  const [run, busy] = useAction();
  const go = useNavigate();
  const add = (then) => {
    if (!user) return go(`/login?next=/products/${id}`);
    return run(async () => {
      const cart = await api('/cart');
      const had = cart.items.find((i) => i.product._id === id)?.quantity || 0;
      setCartCount((await api(`/cart/${id}`, { method: 'PUT', body: { quantity: Math.min(then ? Math.max(had, quantity) : had + quantity, 99) } })).count);
      if (then) go(then);
    }, then ? '' : 'Added to cart');
  };
  return (
    <Load of={product}>{(p) => (
      <div className="wrap page">
        <div className="detail">
          <Picture src={p.image} alt={p.name} />
          <div>
            <Link to={`/products?category=${p.category.slug}`}>{p.category.name}</Link>
            <h1>{p.name}</h1>
            <Stars value={p.averageRating} total={p.ratingCount} />
            <p className="price">{rs(p.price)}{p.discountPercent > 0 && <><s>{rs(p.oldPrice)}</s><em>-{p.discountPercent}%</em></>}</p>
            <p>{p.description}</p>
            <p className={p.stock === 0 ? 'sold-out' : p.stock <= 5 ? 'low' : 'muted'}>{p.stock === 0 ? 'Sold out. Check again soon.' : p.stock <= 5 ? `Only ${p.stock} left` : `${p.stock} in stock`}</p>
            {(!user || user.role === 'customer') && p.stock > 0 && <div className="buy"><Quantity value={quantity} max={Math.min(p.stock, 99)} onChange={setQuantity} /><button className="btn big" onClick={() => add()} disabled={busy}>Add to cart</button><button className="btn big buy-now" onClick={() => add('/checkout')} disabled={busy}>Buy now</button></div>}
            <HeartButton id={p._id} name={p.name} text />
            <Link to={`/stores/${p.seller.slug}`} className="sold-by" style={{ '--c': p.seller.color }}><span className="awning" aria-hidden /><span><b>{p.seller.storeName}</b><small>{p.seller.city}</small></span><Stars value={p.seller.stats.averageRating} total={p.seller.stats.ratingCount} /></Link>
          </div>
        </div>
        <section className="review-area" id="reviews">
          <h2>Reviews</h2>
          {p.canReview && <form className="panel form" onSubmit={(e) => { const f = formData(e); run(async () => { await api(`/products/${id}/reviews`, { method: 'POST', body: { rating: Number(f.rating), comment: f.comment } }); product.reload(); }, 'Review published'); }}>
            <h3>You received this product. How is it?</h3>
            <fieldset className="rate"><legend>Rating</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name="rating" value={n} required />{n}</label>)}<small>5 is best</small></fieldset>
            <Field label="Comment (optional)"><textarea name="comment" rows="3" maxLength="600" /></Field>
            <button className="btn" disabled={busy}>Publish review</button></form>}
          {p.ratingCount === 0 ? <p className="muted">No reviews yet. Customers can write one after delivery.</p>
            : all ? <AllReviews id={id} onChange={product.reload} />
              : <><ul className="reviews">{p.recentReviews.map((r) => <ReviewItem key={r._id} r={r} />)}</ul><button className="btn quiet" onClick={() => setAll(true)}>Show all {p.ratingCount > 1 ? `${p.ratingCount} reviews` : 'reviews'}</button></>}
        </section>
        {p.related.length > 0 && <section className="related"><h2>More in {p.category.name}</h2><div className="products">{p.related.map((x) => <ProductCard key={x._id} p={x} />)}</div></section>}
      </div>
    )}</Load>
  );
}

export const PhotoCredits = () => <div className="wrap page"><h1>Photo credits</h1><p className="muted">The product photos come from Wikimedia Commons and were cropped for this site. The shops and prices are invented; the photographers and brands in the pictures have no connection with this project.</p>
  <ul className="credits">{credits.map((c) => <li key={c.image}><Picture src={`/products/${c.image}`} /><span><a href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(c.title.replaceAll(' ', '_'))}`} target="_blank" rel="noreferrer">{c.title.replace(/\.\w+$/, '')}</a><small>{c.artist}, {c.licence}</small></span></li>)}</ul></div>;
