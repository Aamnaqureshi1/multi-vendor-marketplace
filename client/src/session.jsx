import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const local = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } },
};
const tab = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private window */ } },
};
// Each tab keeps its own login (sessionStorage), so a customer in one tab and an admin in another
// tab of the same browser do not replace each other. A new tab starts with the last login made in
// this browser (localStorage).
let token = tab.get('multimart-token') || local.get('multimart-token');
const keep = (t) => {
  if (!t && local.get('multimart-token') === token) local.set('multimart-token', null); // log out: forget it only if no other tab replaced it
  token = t; tab.set('multimart-token', t || null);
  if (t) local.set('multimart-token', t);
};

// A visitor's cart before they have an account. It moves into their real cart when they sign up or log in.
export const guestCart = {
  items: () => { try { return JSON.parse(local.get('multimart-guest-cart')) || []; } catch { return []; } },
  save: (items) => local.set('multimart-guest-cart', items.length ? JSON.stringify(items) : null),
  count: () => guestCart.items().reduce((t, i) => t + i.quantity, 0),
  add(id, quantity, stock, replace = false) {
    const items = guestCart.items(), had = items.find((i) => i.id === id)?.quantity || 0;
    const q = Math.min(replace ? Math.max(had, quantity) : had + quantity, stock, 99);
    guestCart.save(had ? items.map((i) => (i.id === id ? { id, quantity: q } : i)) : [...items, { id, quantity: q }]);
  },
};

// Where a visitor goes when they must have an account: sign up the first time,
// log in once this browser has been used with an account before.
export const authPath = (next) => `${local.get('multimart-has-account') ? '/login' : '/register'}?next=${encodeURIComponent(next)}`;

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('The server cannot be reached. Check that it is running.'); }
  const data = await res.json().catch(() => ({ error: 'The server sent an answer that could not be read.' }));
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

const Ctx = createContext(null);
export const useSession = () => useContext(Ctx);

export function Session({ children }) {
  const [user, setUser] = useState(undefined); // undefined = not known yet
  const [config, setConfig] = useState(null);
  const [cartCount, setCartCount] = useState(0);
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const say = useCallback((text, bad = false) => { clearTimeout(timer.current); setToast({ text, bad }); timer.current = setTimeout(() => setToast(null), bad ? 6000 : 3500); }, []);
  useEffect(() => {
    api('/config').then(setConfig).catch((e) => say(e.message, true));
    if (!token) setUser(null);
    else api('/auth/me').then(setUser).catch((e) => { if (e.status === 401) keep(null); setUser(null); });
  }, [say]);
  useEffect(() => {
    if (user?.role === 'customer') api('/cart').then((c) => setCartCount(c.count)).catch(() => {});
    else setCartCount(user === null ? guestCart.count() : 0);
  }, [user?._id, user?.role, user === null]); // eslint-disable-line react-hooks/exhaustive-deps
  // Logs the user in and moves anything they put in the cart as a visitor into their account's cart.
  const enter = async ({ token: t, user: u }) => {
    keep(t);
    local.set('multimart-has-account', '1');
    const waiting = guestCart.items();
    if (u.role === 'customer' && waiting.length) {
      const cart = await api('/cart').catch(() => ({ items: [] }));
      let missed = 0;
      for (const i of waiting) {
        const had = cart.items.find((c) => c.product._id === i.id)?.quantity || 0;
        await api(`/cart/${i.id}`, { method: 'PUT', body: { quantity: Math.min(had + i.quantity, 99) } }).catch(() => { missed += 1; });
      }
      guestCart.save([]);
      if (missed) say(`${missed === 1 ? 'One product' : `${missed} products`} from your cart could not be added: sold out or no longer sold.`, true);
    }
    setUser(u);
  };
  const leave = () => { keep(null); setUser(null); };
  return (
    <Ctx.Provider value={{ user, setUser, config, cartCount, setCartCount, say, enter, leave }}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">{toast && <Toast key={toast.text} {...toast} />}</div>
    </Ctx.Provider>
  );
}

// A popover, so that it also shows above an open dialog.
function Toast({ text, bad }) {
  const ref = useRef();
  useEffect(() => { ref.current.showPopover?.(); }, []);
  return <div ref={ref} popover="manual" className={`toast ${bad ? 'bad' : ''}`}>{text}</div>;
}

// Loads data for a page: { data, error, reload }. A late answer for an old address is ignored.
export function useLoad(path) {
  const [state, setState] = useState({});
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    api(path).then((data) => live && setState({ path, data }), (error) => live && setState({ path, error }));
    return () => { live = false; };
  }, [path, turn]);
  const fresh = state.path?.split('?')[0] === path?.split('?')[0]; // keep the old rows visible while a filter loads
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, reload: useCallback(() => setTurn((t) => t + 1), []) };
}

// Runs a button's action once at a time and shows the result.
export function useAction() {
  const { say } = useSession();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (work, done) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true);
    try { await work(); if (done) say(done); return true; }
    catch (e) { say(e.message, true); return false; }
    finally { lock.current = false; setBusy(false); }
  };
  return [run, busy];
}
