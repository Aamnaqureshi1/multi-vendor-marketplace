import { useEffect } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Boxes, ChartColumn, ClipboardList, Database, Heart, LogOut, Package, Receipt, Search, Settings, ShoppingCart, Star, Store, Tags, Truck, UserRound, Users } from 'lucide-react';
import { authPath, useSession } from './session.jsx';
import { formData } from './ui.jsx';
import { Browse, Home, PhotoCredits, ProductPage, StorePage } from './pages/shop.jsx';
import { Login, Register } from './pages/account.jsx';
import { Account, CartPage, Checkout, GuestCart, MyReviews, OrderPage, Orders, Overview, PayPage, Payments, Wishlist } from './pages/customer.jsx';
import { ReviewsPage } from './pages/reviews.jsx';
import * as S from './pages/seller.jsx';
import * as A from './pages/admin.jsx';

export const Logo = () => <Link to="/" className="logo"><img src="/icon.svg" alt="" width="34" height="34" />MultiMart</Link>;
export const homeOf = (user) => ({ admin: '/admin', seller: '/seller', customer: '/dashboard' }[user?.role] || '/');

function ShopLayout() {
  const { user, cartCount, leave } = useSession();
  const go = useNavigate(), { search } = useLocation();
  const q = new URLSearchParams(search).get('q') || '';
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top"><div className="wrap">
        <Logo />
        <form role="search" key={q} onSubmit={(e) => go(`/products?q=${encodeURIComponent(formData(e).q.trim())}`)}><Search size={18} aria-hidden /><input name="q" type="search" defaultValue={q} placeholder="Search for products" aria-label="Search for products" /></form>
        <nav aria-label="Main">
          <NavLink to="/products" end>Products</NavLink><Link to="/products?deals=1&sort=discount">Offers</Link>
          {(!user || user.role === 'customer') && user !== undefined && <NavLink to="/cart" className="cart-link"><ShoppingCart size={20} aria-hidden />Cart{cartCount > 0 && <b>{cartCount}</b>}</NavLink>}
          {!user && user !== undefined && <><NavLink to="/login" className="nav-login">Log in</NavLink><Link to="/register" className="btn">Sign up</Link></>}
          {user && <NavLink to={homeOf(user)} className="nav-account"><UserRound size={20} aria-hidden />{user.role === 'customer' ? 'My account' : 'Dashboard'}</NavLink>}
          {user && <button className="icon-btn" onClick={() => { leave(); go('/'); }} aria-label="Log out" title="Log out"><LogOut size={20} /></button>}
        </nav>
      </div></header>
      <main id="main"><Outlet /></main>
      <footer className="foot">
        <div className="wrap foot-grid">
          <div><Logo /><p>A marketplace where many independent sellers run their own stores, and customers buy from all of them in one cart.</p></div>
          <nav aria-label="Shop"><h2>Shop</h2><Link to="/products">All products</Link><Link to="/products?deals=1&sort=discount">Offers</Link><Link to="/cart">Cart</Link></nav>
          <nav aria-label="Sell"><h2>Sell</h2><Link to="/register?role=seller">Open a store</Link><Link to="/login">Seller log in</Link></nav>
          <nav aria-label="About"><h2>About</h2><Link to="/photo-credits">Photo credits</Link></nav>
        </div>
        <div className="wrap foot-note">Semester project, Advanced Database Systems, COMSATS University Islamabad. Shops and people are sample data; no real money is taken.</div>
      </footer>
    </>
  );
}

// Visitors can fill a cart before they have an account. Sellers and admins do not shop.
function CartRoute() {
  const { user } = useSession();
  if (user === undefined) return <div className="loading" role="status">Loading</div>;
  if (!user) return <GuestCart />;
  if (user.role !== 'customer') return <Navigate to={homeOf(user)} replace />;
  return <CartPage />;
}

const MINE = [['/dashboard', 'Overview', ChartColumn], ['/orders', 'My orders', ClipboardList], ['/payments', 'Payments', Receipt], ['/wishlist', 'Wishlist', Heart], ['/my-reviews', 'My reviews', Star], ['/account', 'Account', Settings]];
function CustomerLayout() {
  const { user } = useSession();
  return <div className="wrap mine"><aside><p className="who"><span className="avatar" aria-hidden>{user.name.charAt(0)}</span><span>{user.name}<small>Customer</small></span></p><nav aria-label="My dashboard">{MINE.map(([to, label, Icon]) => <NavLink key={to} to={to}><Icon size={18} aria-hidden />{label}</NavLink>)}</nav></aside><div className="mine-main"><Outlet /></div></div>;
}

const MENUS = {
  seller: [['', 'Overview', ChartColumn], ['orders', 'Orders', ClipboardList], ['products', 'Products', Package], ['reviews', 'Reviews', Star], ['transactions', 'Transactions', Receipt], ['store', 'Store profile', Store]],
  admin: [['', 'Overview', ChartColumn], ['users', 'Users', Users], ['orders', 'Orders', ClipboardList], ['riders', 'Riders', Truck], ['transactions', 'Transactions', Receipt], ['products', 'Products', Boxes], ['categories', 'Categories', Tags], ['reviews', 'Reviews', Star], ['database', 'Database', Database]],
};
function Dashboard({ role }) {
  const { user, leave } = useSession();
  const waiting = role === 'seller' && user.store.status !== 'approved';
  return (
    <div className="dash">
      <aside><Logo /><p className="who"><span className="avatar" aria-hidden>{(role === 'seller' ? user.store.storeName : user.name).charAt(0)}</span><span>{role === 'seller' ? user.store.storeName : user.name}<small>{role === 'seller' ? 'Seller' : 'Admin'}</small></span></p>
        <nav aria-label="Dashboard">{MENUS[role].map(([to, label, Icon]) => <NavLink key={to} end={!to} to={`/${role}${to && `/${to}`}`}><Icon size={18} aria-hidden />{label}</NavLink>)}
          <button onClick={leave}><LogOut size={18} aria-hidden />Log out</button></nav></aside>
      <main id="main">{waiting ? <S.Waiting /> : <Outlet />}</main>
    </div>
  );
}

function Only({ role, children }) {
  const { user } = useSession();
  const { pathname, search } = useLocation();
  if (user === undefined) return <div className="loading" role="status">Loading</div>;
  // A shopper is sent to sign up (or to log in, if this browser has had an account); staff always log in.
  if (!user) return <Navigate to={role === 'customer' ? authPath(pathname + search) : `/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (user.role !== role) return <WrongAccount user={user} role={role} />;
  return children;
}

// Someone logged in with another kind of account opened this page: say so instead of silently moving them.
const KIND = { admin: 'an admin', seller: 'a seller', customer: 'a customer' };
function WrongAccount({ user, role }) {
  const { leave } = useSession();
  return (
    <div className="auth"><div className="auth-card"><Logo />
      <h1>This page is for {KIND[role]} account</h1>
      <p className="muted">This tab is logged in as <b>{user.name}</b> ({user.role}). You can log in here with {KIND[role]} account; your other tabs stay logged in as they are.</p>
      <button className="btn big" onClick={leave}>Log in with {KIND[role]} account</button>
      <p className="auth-switch"><Link to={homeOf(user)}>Go back to my account</Link></p>
    </div></div>
  );
}

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const mine = (el) => <Only role="customer">{el}</Only>;
  return (
    <Routes>
      <Route element={<ShopLayout />}>
        <Route index element={<Home />} />
        <Route path="products" element={<Browse />} />
        <Route path="products/:id" element={<ProductPage />} />
        <Route path="stores/:slug" element={<StorePage />} />
        <Route path="photo-credits" element={<PhotoCredits />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="cart" element={<CartRoute />} />
        <Route path="checkout" element={mine(<Checkout />)} />
        <Route element={mine(<CustomerLayout />)}>
          <Route path="dashboard" element={<Overview />} />
          <Route path="orders" element={<Orders />} />
          <Route path="orders/:id" element={<OrderPage />} />
          <Route path="payments" element={<Payments />} />
          <Route path="wishlist" element={<Wishlist />} />
          <Route path="my-reviews" element={<MyReviews />} />
          <Route path="account" element={<Account />} />
        </Route>
        <Route path="*" element={<div className="wrap page empty"><h1>Page not found</h1><p>The link may be old or mistyped.</p><Link className="btn" to="/">Go to the shops</Link></div>} />
      </Route>
      <Route path="pay/:id" element={mine(<PayPage />)} />
      <Route path="seller" element={<Only role="seller"><Dashboard role="seller" /></Only>}>
        <Route index element={<S.Overview />} /><Route path="orders" element={<S.Orders />} /><Route path="products" element={<S.Products />} /><Route path="transactions" element={<S.Transactions />} /><Route path="store" element={<S.StoreProfile />} /><Route path="reviews" element={<ReviewsPage base="/seller" />} />
      </Route>
      <Route path="admin" element={<Only role="admin"><Dashboard role="admin" /></Only>}>
        <Route index element={<A.Overview />} /><Route path="users" element={<A.UsersPage />} /><Route path="orders" element={<A.OrdersPage />} /><Route path="riders" element={<A.Riders />} /><Route path="transactions" element={<A.Transactions />} /><Route path="products" element={<A.Products />} /><Route path="categories" element={<A.Categories />} /><Route path="database" element={<A.DatabasePage />} /><Route path="reviews" element={<ReviewsPage base="/admin" />} />
      </Route>
    </Routes>
  );
}
