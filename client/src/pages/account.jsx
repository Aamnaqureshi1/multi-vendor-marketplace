import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { api, useAction, useSession } from '../session.jsx';
import { Field, formData } from '../ui.jsx';
import { homeOf } from '../App.jsx';

// Only addresses inside this site are accepted as the place to return to.
const nextPage = (search, user) => { const n = new URLSearchParams(search).get('next') || ''; return user.role === 'customer' && /^\/(?![/\\])/.test(n) ? n : homeOf(user); };

export function Login() {
  const { user, enter, config } = useSession();
  const [run, busy] = useAction();
  const go = useNavigate(), { search } = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const field = (k) => ({ name: k, value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), required: true });
  if (user) return <Navigate to={nextPage(search, user)} replace />;
  const submit = (e) => { e.preventDefault(); run(async () => { const r = await api('/auth/login', { method: 'POST', body: form }); enter(r); go(nextPage(search, r.user), { replace: true }); }); };
  return (
    <div className="wrap page narrow">
      <form className="panel form" onSubmit={submit}><h1>Log in</h1>
        <Field label="Email" type="email" autoComplete="username" {...field('email')} />
        <Field label="Password" type="password" autoComplete="current-password" {...field('password')} />
        <button className="btn big" disabled={busy}>Log in</button>
        <p>New here? <Link to={`/register${search}`}>Create an account</Link></p></form>
      {config?.demo && <section className="demo"><h2>Sample accounts</h2><p>Choose one to fill in the form. The password for all is Demo@1234.</p><div>{['customer', 'seller', 'admin'].map((r) => <button key={r} className="btn quiet" onClick={() => setForm({ email: `${r}@galli.test`, password: 'Demo@1234' })}>{r.charAt(0).toUpperCase() + r.slice(1)}</button>)}</div></section>}
    </div>
  );
}

export function Register() {
  const { user, enter } = useSession();
  const [params, setParams] = useSearchParams();
  const role = params.get('role') === 'seller' ? 'seller' : 'customer';
  const [run, busy] = useAction();
  const go = useNavigate(), { search } = useLocation();
  if (user) return <Navigate to={nextPage(search, user)} replace />;
  const choose = (r) => { const n = new URLSearchParams(params); n.set('role', r); setParams(n, { replace: true }); };
  const submit = (e) => { const body = { ...formData(e), role }; run(async () => { const r = await api('/auth/register', { method: 'POST', body }); enter(r); go(nextPage(search, r.user), { replace: true }); }, 'Account created'); };
  return (
    <div className="wrap page narrow">
      <form className="panel form" onSubmit={submit}><h1>Create an account</h1>
        <div className="tabs" role="group" aria-label="Account type"><button type="button" aria-pressed={role === 'customer'} onClick={() => choose('customer')}>I want to buy</button><button type="button" aria-pressed={role === 'seller'} onClick={() => choose('seller')}>I want to sell</button></div>
        <Field label="Full name" name="name" autoComplete="name" required minLength={2} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" placeholder="03001234567" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" />
        {role === 'seller' && <><Field label="Store name" name="storeName" required minLength={3} maxLength={40} /><Field label="City" name="city" required /><Field label="What do you sell?"><textarea name="description" rows="3" maxLength="400" /></Field><p className="muted">The admin checks every new store before it opens.</p></>}
        <button className="btn big" disabled={busy}>Create account</button>
        <p>Already have an account? <Link to={`/login${search}`}>Log in</Link></p></form>
    </div>
  );
}
