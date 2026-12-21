// AGGREGATION PIPELINES. "Revenue" always means the item value of delivered packages.
import { config } from '../config.js';
import { Order, Product, Review, Rider, Seller } from '../models.js';

const matchPackage = (seller, extra = {}) => ({ $match: { ...(seller && { 'packages.seller': seller }), ...extra } });
const delivered = (seller) => [
  matchPackage(seller, { 'packages.status': 'delivered' }), // uses the index on packages.seller + packages.status
  { $unwind: '$packages' },
  matchPackage(seller, { 'packages.status': 'delivered' }),
];
const units = { $sum: '$packages.items.quantity' };
// $round rounds halves to even; this matches JavaScript's Math.round used at delivery time.
const commission = { $floor: { $add: [{ $multiply: ['$packages.subtotal', '$packages.commissionRate'] }, 0.5] } };

export const pipelines = {
  revenueByPeriod: (seller, format) => [
    ...delivered(seller),
    { $group: { _id: { $dateToString: { date: '$packages.deliveredAt', format, timezone: config.timezone } }, revenue: { $sum: '$packages.subtotal' }, orders: { $sum: 1 } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, period: '$_id', revenue: 1, orders: 1 } },
  ],
  bestSellers: (seller, limit = 8) => [
    ...delivered(seller),
    { $unwind: '$packages.items' },
    { $group: { _id: '$packages.items.product', name: { $last: '$packages.items.name' }, store: { $first: '$packages.storeName' }, units: { $sum: '$packages.items.quantity' }, revenue: { $sum: { $multiply: ['$packages.items.price', '$packages.items.quantity'] } } } },
    { $sort: { units: -1, revenue: -1, _id: 1 } },
    { $limit: limit },
  ],
  salesByCategory: (seller) => [
    ...delivered(seller),
    { $unwind: '$packages.items' },
    { $lookup: { from: 'products', localField: 'packages.items.product', foreignField: '_id', as: 'product' } },
    { $unwind: '$product' },
    { $lookup: { from: 'categories', localField: 'product.category', foreignField: '_id', as: 'category' } },
    { $unwind: '$category' },
    { $group: { _id: '$category.name', units: { $sum: '$packages.items.quantity' }, revenue: { $sum: { $multiply: ['$packages.items.price', '$packages.items.quantity'] } } } },
    { $sort: { revenue: -1 } },
    { $project: { _id: 0, category: '$_id', units: 1, revenue: 1 } },
  ],
  ordersByStatus: (seller) => seller
    ? [matchPackage(seller), { $unwind: '$packages' }, matchPackage(seller), { $group: { _id: '$packages.status', count: { $sum: 1 } } }, { $project: { _id: 0, status: '$_id', count: 1 } }]
    : [{ $group: { _id: '$status', count: { $sum: 1 } } }, { $project: { _id: 0, status: '$_id', count: 1 } }],
  sellerComparison: () => [
    ...delivered(),
    { $group: { _id: '$packages.seller', orders: { $sum: 1 }, units: { $sum: units }, revenue: { $sum: '$packages.subtotal' }, commission: { $sum: commission } } },
    { $lookup: { from: 'sellers', localField: '_id', foreignField: '_id', as: 'seller' } },
    { $unwind: '$seller' },
    { $project: { storeName: '$seller.storeName', city: '$seller.city', rating: '$seller.stats.averageRating', orders: 1, units: 1, revenue: 1, commission: 1 } },
    { $sort: { revenue: -1 } },
  ],
};

export async function report(seller) {
  const run = (p) => Order.aggregate(p);
  const [monthly, yearly, bestSellers, byCategory, byStatus, sellers] = await Promise.all([
    run(pipelines.revenueByPeriod(seller, '%Y-%m')), run(pipelines.revenueByPeriod(seller, '%Y')),
    run(pipelines.bestSellers(seller)), run(pipelines.salesByCategory(seller)), run(pipelines.ordersByStatus(seller)),
    seller ? [] : run(pipelines.sellerComparison()),
  ]);
  return { monthly: fillMonths(monthly), yearly, bestSellers, byCategory, byStatus, sellers };
}

// Months without a sale must appear as zero, otherwise the chart hides them.
function fillMonths(rows) {
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
  const byPeriod = new Map(rows.map((r) => [r.period, r]));
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now[0], now[1] - 12 + i, 1)).toISOString().slice(0, 7);
    return byPeriod.get(d) || { period: d, revenue: 0, orders: 0 };
  });
}

// RECONCILIATION: recompute every stored statistic from the orders and reviews, list what differed, then fix it.
export async function reconcile() {
  const ratingStages = (key) => [{ $group: { _id: `$${key}`, sum: { $sum: '$rating' }, count: { $sum: 1 } } }];
  const toMap = (rows) => new Map(rows.map((r) => [String(r._id), r]));
  const [sales, sellerRatings, productSales, productRatings, riderLoads] = (await Promise.all([
    Order.aggregate([...delivered(), { $group: { _id: '$packages.seller', orders: { $sum: 1 }, units: { $sum: units }, revenue: { $sum: '$packages.subtotal' }, commission: { $sum: commission } } }]),
    Review.aggregate(ratingStages('seller')),
    Order.aggregate([...delivered(), { $unwind: '$packages.items' }, { $group: { _id: '$packages.items.product', units: { $sum: '$packages.items.quantity' } } }]),
    Review.aggregate(ratingStages('product')),
    Order.aggregate([{ $unwind: '$packages' }, { $match: { 'packages.status': { $in: ['out_for_delivery', 'delivered'] } } },
      { $group: { _id: '$packages.rider.rider', active: { $sum: { $cond: [{ $eq: ['$packages.status', 'out_for_delivery'] }, 1, 0] } }, done: { $sum: { $cond: [{ $eq: ['$packages.status', 'delivered'] }, 1, 0] } } } }]),
  ])).map(toMap);
  const avg = (r) => (r ? Math.round((r.sum / r.count) * 100) / 100 : 0);
  const fixes = [];
  const check = async (Model, doc, label, expected) => {
    const changed = {};
    for (const [path, value] of Object.entries(expected)) {
      const stored = path.split('.').reduce((o, k) => o?.[k], doc) ?? 0;
      if (Math.abs(stored - value) > 0.011) { changed[path] = value; fixes.push({ record: label, field: path, stored, correct: value }); }
    }
    if (Object.keys(changed).length) await Model.updateOne({ _id: doc._id }, { $set: changed });
  };
  for (const s of await Seller.find().lean()) {
    const a = sales.get(String(s._id)), r = sellerRatings.get(String(s._id));
    await check(Seller, s, s.storeName, {
      'stats.completedOrders': a?.orders || 0, 'stats.productsSold': a?.units || 0, 'stats.totalRevenue': a?.revenue || 0, 'stats.netEarnings': a ? a.revenue - a.commission : 0,
      'stats.ratingSum': r?.sum || 0, 'stats.ratingCount': r?.count || 0, 'stats.averageRating': avg(r),
    });
  }
  for (const p of await Product.find().lean()) {
    const r = productRatings.get(String(p._id));
    await check(Product, p, p.name, { soldCount: productSales.get(String(p._id))?.units || 0, ratingSum: r?.sum || 0, ratingCount: r?.count || 0, averageRating: avg(r) });
  }
  for (const r of await Rider.find().lean()) {
    const l = riderLoads.get(String(r._id));
    await check(Rider, r, r.name, { 'stats.activeDeliveries': l?.active || 0, 'stats.completedDeliveries': l?.done || 0 });
  }
  return fixes;
}
