// Buttons that move a package forward. Used by sellers and by the admin.
import { useState } from 'react';
import { api, useAction, useLoad } from '../session.jsx';
import { Dialog, Empty, Field, formData, Load, plural, words } from '../ui.jsx';

const FORWARD = { pending: ['confirmed', 'Confirm'], confirmed: ['packed', 'Mark as packed'], packed: ['out_for_delivery', 'Give to rider'], out_for_delivery: ['delivered', 'Mark as delivered'] };
const DONE = { confirmed: 'Order confirmed', packed: 'Marked as packed', out_for_delivery: 'Given to rider', delivered: 'Marked as delivered', cancelled: 'Package cancelled' };

function RiderDialog({ base, city, onClose, onPick }) {
  const riders = useLoad(base === '/admin' ? '/admin/riders-available' : '/seller/riders');
  return <Dialog title="Give to rider" onClose={onClose}><p>This package goes to {city}.</p><Load of={riders}>{(all) => {
    const list = all.toSorted((a, b) => (b.city === city) - (a.city === city));
    return !list.length ? <Empty>No rider is free. Ask the admin to add one.</Empty> : <form className="form" onSubmit={(e) => onPick(formData(e).riderId)}><div className="choices">{list.map((r, i) => <label key={r._id}><input type="radio" name="riderId" value={r._id} defaultChecked={i === 0} required /><span><b>{r.name}, {r.city}</b>{words(r.vehicleType)} {r.vehicleNumber}<small>Carrying {plural(r.stats.activeDeliveries, 'package')} now</small></span></label>)}</div><button className="btn">Give to rider</button></form>;
  }}</Load></Dialog>;
}

export function PackageActions({ base, orderId, pkg, city, unpaid, onDone }) {
  const [open, setOpen] = useState(null);
  const [run, busy] = useAction();
  if (unpaid) return <span className="muted">Waiting for payment</span>;
  const next = FORWARD[pkg.status];
  if (!next) return null;
  const move = (status, extra) => run(async () => { await api(`${base}/orders/${orderId}/status`, { method: 'POST', body: { packageId: pkg._id, status, ...extra } }); setOpen(null); onDone(); }, DONE[status]);
  return (
    <div className="actions">
      <button className="btn" disabled={busy} onClick={() => (next[0] === 'out_for_delivery' ? setOpen('rider') : move(next[0]))}>{next[1]}</button>
      <button className="link danger" disabled={busy} onClick={() => setOpen('cancel')}>Cancel</button>
      {open === 'rider' && <RiderDialog base={base} city={city} onClose={() => setOpen(null)} onPick={(riderId) => move('out_for_delivery', { riderId })} />}
      {open === 'cancel' && <Dialog title="Cancel package" onClose={() => setOpen(null)}><form className="form" onSubmit={(e) => move('cancelled', formData(e))}><p>The products go back into stock. A card payment is refunded automatically.</p><Field label="Reason for the customer" name="note" required maxLength={200} /><button className="btn danger" disabled={busy}>Cancel package</button></form></Dialog>}
    </div>
  );
}
