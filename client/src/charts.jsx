import { useState } from 'react';
import { BarElement, CategoryScale, Chart, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { Download } from 'lucide-react';
import { count, download, Empty, plural, rs, Table, words } from './ui.jsx';

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);
Chart.defaults.font.family = "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif";
Chart.defaults.font.size = 13;
Chart.defaults.color = '#64748B';
const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : n);

// One measure, one colour. The same numbers are always available as a table.
function BarChart({ title, labels, values, money = true, sideways = false, column }) {
  const [table, setTable] = useState(false);
  const show = money ? rs : count;
  const value = { beginAtZero: true, border: { display: false }, grid: { color: '#EEF2F7' }, ticks: { callback: short, maxTicksLimit: 5, precision: 0 } };
  const name = { grid: { display: false }, border: { color: '#CBD5E1' }, ticks: { autoSkip: false, maxRotation: 0 } };
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2>{labels.length > 0 && <button className="link" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button>}</div>
      {!labels.length ? <Empty>No delivered orders yet.</Empty> : table
        ? <Table head={[column, money ? '#Revenue' : '#Count']}>{labels.map((l, i) => <tr key={l}><td>{l}</td><td className="num">{show(values[i])}</td></tr>)}</Table>
        : <div className="chart" style={{ height: sideways ? Math.max(130, labels.length * 38 + 34) : 260 }}>
          <Bar role="img" aria-label={`${title}. ${labels.map((l, i) => `${l}: ${show(values[i])}`).join(', ')}`}
            data={{ labels, datasets: [{ data: values, backgroundColor: '#2563EB', hoverBackgroundColor: '#1D4ED8', borderRadius: 4, maxBarThickness: 26 }] }}
            options={{ maintainAspectRatio: false, animation: false, indexAxis: sideways ? 'y' : 'x', scales: sideways ? { x: value, y: name } : { x: name, y: value },
              interaction: { mode: 'index', intersect: false, axis: sideways ? 'y' : 'x' },
              plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => show(c.raw) } } } }} />
        </div>}
    </section>
  );
}

const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
export function Reports({ data, fileName }) {
  const save = () => download(`${fileName}.csv`, [
    ['Month', 'Revenue (PKR)', 'Delivered packages'], ...data.monthly.map((m) => [m.period, m.revenue, m.orders]), [],
    ['Year', 'Revenue (PKR)', 'Delivered packages'], ...data.yearly.map((m) => [m.period, m.revenue, m.orders]), [],
    ['Product', 'Store', 'Units sold', 'Revenue (PKR)'], ...data.bestSellers.map((p) => [p.name, p.store, p.units, p.revenue]), [],
    ['Category', 'Units sold', 'Revenue (PKR)'], ...data.byCategory.map((c) => [c.category, c.units, c.revenue]),
    ...(data.sellers.length ? [[], ['Seller', 'Orders', 'Units', 'Revenue (PKR)', 'Commission (PKR)', 'Rating'], ...data.sellers.map((s) => [s.storeName, s.orders, s.units, s.revenue, s.commission, s.rating])] : []),
  ]);
  return (
    <>
      <div className="section-head"><h2>Sales reports</h2><button className="btn quiet" onClick={save}><Download size={16} aria-hidden />Download CSV</button></div>
      <p className="muted">Revenue is the item value of delivered packages. By year: {data.yearly.map((y) => `${y.period}: ${rs(y.revenue)} from ${plural(y.orders, 'package')}`).join('; ') || 'nothing yet'}.</p>
      <div className="grid-2">
        <BarChart title="Revenue by month" column="Month" labels={data.monthly.map((m) => monthName(m.period))} values={data.monthly.map((m) => m.revenue)} />
        <BarChart title="Revenue by category" column="Category" sideways labels={data.byCategory.map((c) => c.category)} values={data.byCategory.map((c) => c.revenue)} />
        <section className="panel"><div className="panel-head"><h2>Best-selling products</h2></div>
          <Table head={['Product', '#Sold', '#Revenue']} empty="No delivered orders yet.">{data.bestSellers.map((p) => <tr key={p._id}><td>{p.name}<small>{p.store}</small></td><td className="num">{p.units}</td><td className="num">{rs(p.revenue)}</td></tr>)}</Table></section>
        <BarChart title="Orders by status" column="Status" money={false} sideways labels={data.byStatus.toSorted((a, b) => b.count - a.count).map((s) => words(s.status))} values={data.byStatus.toSorted((a, b) => b.count - a.count).map((s) => s.count)} />
      </div>
      {data.sellers.length > 0 && <section className="panel"><div className="panel-head"><h2>Seller comparison</h2></div>
        <Table head={['Store', '#Orders', '#Units', '#Revenue', '#Commission', '#Rating']}>{data.sellers.map((s) => <tr key={s._id}><td>{s.storeName}<small>{s.city}</small></td><td className="num">{s.orders}</td><td className="num">{s.units}</td><td className="num">{rs(s.revenue)}</td><td className="num">{rs(s.commission)}</td><td className="num">{s.rating || 'None'}</td></tr>)}</Table></section>}
    </>
  );
}
export const Stat = ({ label, value, note }) => <div className="stat"><span>{label}</span><b>{value}</b>{note && <small>{note}</small>}</div>;
