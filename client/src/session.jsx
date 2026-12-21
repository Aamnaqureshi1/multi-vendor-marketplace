import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const read = () => { try { return localStorage.getItem('multimart-token'); } catch { return null; } };
let token = read();
const keep = (t) => { token = t; try { t ? localStorage.setItem('multimart-token', t) : localStorage.removeItem('multimart-token'); } catch { /* private window */ } };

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
  useEffect(() => { if (user?.role === 'customer') api('/cart').then((c) => setCartCount(c.count)).catch(() => {}); else setCartCount(0); }, [user?._id, user?.role]);
  const enter = ({ token: t, user: u }) => { keep(t); setUser(u); };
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
