import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { ShoppingBag, Store } from 'lucide-react';
import { api, useAction, useSession } from '../session.jsx';
import { Field, formData } from '../ui.jsx';
import { homeOf } from '../App.jsx';

// Only addresses inside this site are accepted as the place to return to.
const nextPage = (search, user) => { const n = new URLSearchParams(search).get('next') || ''; return user.role === 'customer' && /^\/(?![/\\])/.test(n) ? n : homeOf(user); };
const fromCheckout = (search) => (new URLSearchParams(search).get('next') || '').startsWith('/checkout');

function AuthCard({ title, intro, children }) {
  return (
    <div className="auth">
      <div className="auth-card">
        <h1>{title}</h1>
        {intro && <p className="muted">{intro}</p>}
        {children}
      </div>
    </div>
  );
}

export function Login() {
  const { user, enter } = useSession();
  const [run, busy] = useAction();
  const go = useNavigate(), { search } = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const field = (k) => ({ name: k, value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), required: true });
  if (user) return <Navigate to={nextPage(search, user)} replace />;
  const submit = (e) => { e.preventDefault(); run(async () => { const r = await api('/auth/login', { method: 'POST', body: form }); await enter(r); go(nextPage(search, r.user), { replace: true }); }); };
  const checkout = fromCheckout(search);
  return (
    <AuthCard title={checkout ? 'Log in to place your order' : 'Welcome back'} intro={checkout ? 'Your cart is saved. Log in and you go straight to checkout.' : 'Log in to your MultiMart account.'}>
      <form className="form" onSubmit={submit}>
        <Field label="Email" type="email" autoComplete="username" {...field('email')} />
        <Field label="Password" type="password" autoComplete="current-password" {...field('password')} />
        <button className="btn big block" disabled={busy}>Log in</button>
      </form>
      <p className="auth-switch">New to MultiMart? <Link to={`/register${search}`}>Create an account</Link></p>
    </AuthCard>
  );
}

export function Register() {
  const { user, enter } = useSession();
  const [params, setParams] = useSearchParams();
  const { search } = useLocation();
  const checkout = fromCheckout(search);
  const role = !checkout && params.get('role') === 'seller' ? 'seller' : 'customer';
  const [run, busy] = useAction();
  const go = useNavigate();
  if (user) return <Navigate to={nextPage(search, user)} replace />;
  const choose = (r) => { const n = new URLSearchParams(params); n.set('role', r); setParams(n, { replace: true }); };
  const submit = (e) => { const body = { ...formData(e), role }; run(async () => { const r = await api('/auth/register', { method: 'POST', body }); await enter(r); go(nextPage(search, r.user), { replace: true }); }, 'Account created'); };
  return (
    <AuthCard title={checkout ? 'Create an account to place your order' : 'Create your account'} intro={checkout ? 'It takes a minute. Your cart is saved, and you go straight to checkout afterwards.' : 'Buy from many shops, or open your own.'}>
      {!checkout && <div className="role-pick" role="group" aria-label="Account type">
        <button type="button" aria-pressed={role === 'customer'} onClick={() => choose('customer')}><ShoppingBag size={22} aria-hidden /><b>I want to buy</b><small>Customer account</small></button>
        <button type="button" aria-pressed={role === 'seller'} onClick={() => choose('seller')}><Store size={22} aria-hidden /><b>I want to sell</b><small>Open a store</small></button>
      </div>}
      <form className="form" onSubmit={submit}>
        <Field label="Full name" name="name" autoComplete="name" required minLength={2} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" placeholder="03001234567" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" />
        {role === 'seller' && <><Field label="Store name" name="storeName" required minLength={3} maxLength={40} /><Field label="City" name="city" required /><Field label="What do you sell?"><textarea name="description" rows="3" maxLength="400" /></Field><p className="notice"><span>The admin checks every new store before it opens.</span></p></>}
        <button className="btn big block" disabled={busy}>Create account</button>
      </form>
      <p className="auth-switch">Already have an account? <Link to={`/login${search}`}>Log in</Link></p>
    </AuthCard>
  );
}
