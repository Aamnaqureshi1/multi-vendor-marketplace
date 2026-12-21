// Sample data: 3 roles, 9 stores, 35 products, 11 riders and 12 months of orders. All people are invented.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { config } from './config.js';
import { hashPassword } from './auth.js';
import { slugify } from './lib.js';
import { ALL_MODELS, Cart, Category, discountOf, Order, Product, Review, Rider, Seller, Transaction, User } from './models.js';
import { reconcile } from './services/analytics.js';
import { orderStatus } from './services/orders.js';
import { newTransaction } from './services/payments.js';

const DEMO_PASSWORD = 'Demo@1234';
const DAY = 86400000;

const CATEGORIES = {
  Clothing: 'Suits, kurtas, shawls and caps', 'Home decor': 'Pottery, quilts and lighting', Footwear: 'Chappals and khussas',
  'Bags and accessories': 'Wallets, belts, bags and bangles', Electronics: 'Audio, charging and desk gear', 'Books and stationery': 'Notebooks, pens and pencils',
  'Toys and games': 'Games for the whole family', Food: 'Dry fruit, honey and biscuits', Sports: 'Cricket and football',
};
const STORES = [
  ['Noor Textiles', 'Imran Sheikh', 'Faisalabad', '#C2185B', 'Stitched and unstitched clothing straight from Faisalabad.', [
    ['Embroidered suit, 3 piece', 'Clothing', 5450, 38, 'suit', 'Shirt, trouser and dupatta in soft georgette with hand-embroidered flowers. Available in pink, orange and teal.'],
    ['Cotton kurta for men', 'Clothing', 2200, 24, 'kurta', 'Off-white cotton-silk kurta with gold embroidery on the front and a band collar.'],
    ['Embroidered wool shawl', 'Clothing', 6800, 4, 'shawl', 'Black wool shawl with multicolour floral embroidery, 2 metres long.']]],
  ['Sindh Crafts', 'Shazia Soomro', 'Hyderabad', '#8E2A2A', 'Ajrak, ralli and bangles from the craftspeople of Sindh.', [
    ['Ajrak chadar', 'Clothing', 2600, 27, 'ajrak', 'Block-printed cotton ajrak in deep red and black, 2.5 metres long.'],
    ['Ralli quilt', 'Home decor', 7900, 8, 'ralli', 'Handmade patchwork ralli in red, black and white. Fits a single bed.'],
    ['Sindhi cap', 'Clothing', 1200, 35, 'sindhi-cap', 'Traditional Sindhi topi with thread embroidery and the classic front cut.'],
    ['Colourful bangles, set of 12', 'Bags and accessories', 450, 80, 'bangles', 'Thread-wrapped bangles in bright colours. Sizes 2.4 to 2.8.']]],
  ['Multan Blue Pottery', 'Saima Ansari', 'Multan', '#1F4E9E', 'Hand-painted pottery for the table and the shelf.', [
    ['Blue pottery vase', 'Home decor', 4850, 17, 'vase', 'Large hand-painted vase with a floral pattern and a garden scene. 45 cm tall.'],
    ['Painted pottery gift set', 'Home decor', 6400, 9, 'pottery-set', 'Two vases, a covered jar and a decorative bowl, painted in blue and white.'],
    ['Painted teapot', 'Home decor', 2300, 3, 'teapot', 'Glazed teapot with gold edges. Holds one litre.'],
    ['Bedside table lamp', 'Home decor', 3900, 12, 'lamp', 'Metal and wood base with a cotton shade. Takes a standard E27 bulb.']]],
  ['Chamra House', 'Yousaf Afridi', 'Peshawar', '#8A4B12', 'Full-grain leather goods and chappals, stitched in Peshawar.', [
    ['Peshawari chappal', 'Footwear', 3200, 26, 'chappal', 'Charsadda-style black leather chappal with a double-stitched sole. Sizes 7 to 11.'],
    ['Embroidered khussa', 'Footwear', 2100, 19, 'khussa', 'Leather khussa with bright thread embroidery and pompoms. Padded inner sole.'],
    ['Leather wallet', 'Bags and accessories', 1250, 44, 'wallet', 'Two-tone bifold wallet with six card slots and a coin pocket.'],
    ['Leather laptop bag', 'Bags and accessories', 9600, 6, 'laptop-bag', 'Fits a 15-inch laptop. Brass zips and an adjustable shoulder strap.'],
    ['Leather belt', 'Bags and accessories', 1450, 31, 'belt', 'Textured black leather belt with a steel buckle, 35 mm wide.']]],
  ['Gadget Gali', 'Hamza Memon', 'Karachi', '#4A3A9E', 'Everyday electronics, checked before they leave the shop.', [
    ['Wireless earbuds', 'Electronics', 4500, 33, 'earbuds', 'Bluetooth earbuds with a charging case and 24 hours of battery in total.'],
    ['Power bank 20,000 mAh', 'Electronics', 5200, 21, 'powerbank', 'Four ports: two USB-A and two USB-C. LEDs show the remaining charge.'],
    ['Gaming keyboard', 'Electronics', 11900, 0, 'keyboard', 'Full-size wired keyboard with backlit keys and a number pad.'],
    ['Wireless mouse', 'Electronics', 1650, 52, 'mouse', 'Comfortable wireless mouse with a USB receiver and side buttons.'],
    ['Bluetooth speaker', 'Electronics', 3800, 18, 'speaker', 'Portable speaker with a light show and 10 hours of battery.'],
    ['Brass table fan', 'Electronics', 14500, 2, 'fan', 'Restored vintage table fan with six brass blades. Tested and rewired.']]],
  ['Kitab Ghar', 'Rabia Siddiqui', 'Lahore', '#2E6B34', 'Paper, pens and family games from a small Lahore shop.', [
    ['Notebook set of 3', 'Books and stationery', 900, 60, 'notebook', 'Three pocket notebooks with patterned covers, 120 pages each.'],
    ['Fountain pen', 'Books and stationery', 1750, 22, 'pen', 'Gold-tone medium nib with a refillable converter. Works with any bottled ink.'],
    ['Colour pencils, set of 12', 'Books and stationery', 650, 75, 'pencils', 'Twelve bright pencils with soft leads that do not break easily.'],
    ['Wooden chess set', 'Toys and games', 8500, 7, 'chess', 'Folding walnut and maple board with carved wooden pieces.']]],
  ['Hunza Dry Fruits', 'Karim Baig', 'Gilgit', '#B84A0C', 'Apricots, nuts and honey from the orchards of Hunza.', [
    ['Dried apricots, 500 g', 'Food', 950, 90, 'apricots', 'Sun-dried Hunza apricots with no added sugar.'],
    ['Almonds in shell, 1 kg', 'Food', 1900, 48, 'almonds', 'Paper-shell almonds from this year\'s harvest.'],
    ['Walnuts, 1 kg', 'Food', 1400, 55, 'walnuts', 'Whole walnuts with light, sweet kernels.'],
    ['Mixed raisins, 500 g', 'Food', 780, 64, 'raisins', 'Golden and black raisins, washed and ready to eat.'],
    ['Mountain honey, 1 kg', 'Food', 3200, 5, 'honey', 'Raw wildflower honey in a glass jar.'],
    ['Sesame biscuits, 500 g', 'Food', 620, 40, 'biscuits', 'Crisp home-style biscuits with sesame seeds.']]],
  ['Sialkot Sports', 'Adnan Butt', 'Sialkot', '#0B6E6E', 'Sports goods from the city that makes them for the world.', [
    ['Cricket bat', 'Sports', 12500, 14, 'cricket-bat', 'Full-size willow bat with a rubber grip. Knocked in and ready to play.'],
    ['Leather cricket ball', 'Sports', 850, 70, 'cricket-ball', 'Hand-stitched red leather ball, 156 g.'],
    ['Football, size 5', 'Sports', 2700, 36, 'football', 'Hand-stitched match football with a butyl bladder.']]],
];
const CUSTOMERS = [['Ayesha Malik', 'Lahore', 'House 14, Block C, Gulberg III'], ['Bilal Raza', 'Islamabad', 'Flat 6, Street 21, G-11/2'], ['Fatima Noor', 'Karachi', 'A-52, Block 13, Gulshan-e-Iqbal'], ['Usman Tariq', 'Rawalpindi', 'House 8, Lane 4, Chaklala Scheme 3'], ['Zainab Hussain', 'Multan', '27 Officers Colony, Bosan Road'], ['Hassan Javed', 'Faisalabad', 'House 90, D Ground, Peoples Colony'], ['Maryam Iqbal', 'Peshawar', 'Street 5, Phase 3, Hayatabad'], ['Danish Qazi', 'Hyderabad', 'Bungalow 11, Latifabad Unit 7'], ['Sana Yousaf', 'Sialkot', '45 Model Town, Kashmir Road'], ['Omer Farooq', 'Lahore', 'House 212, Block F, Johar Town'], ['Hina Shah', 'Karachi', 'Flat 304, Clifton Block 5'], ['Talha Saeed', 'Islamabad', 'House 17, Street 40, F-10/4'], ['Noor Fatima', 'Quetta', 'House 6, Samungli Road'], ['Ahmed Kamal', 'Karachi', 'House 73, PECHS Block 2'], ['Iqra Aslam', 'Lahore', '19 Askari 10, Cantt']];
const RIDERS = [['Kashif Mehmood', 'Lahore', 'bike', 'LEB-4521'], ['Naveed Akhtar', 'Islamabad', 'bike', 'RIL-7834'], ['Junaid Khan', 'Karachi', 'van', 'CX-2290'], ['Shahid Iqbal', 'Multan', 'car', 'MNA-1187'], ['Waqas Ali', 'Rawalpindi', 'bike', 'RIP-3365'], ['Asif Nawaz', 'Faisalabad', 'bike', 'FDK-6612'], ['Gul Zaman', 'Peshawar', 'car', 'PES-9043'], ['Rashid Solangi', 'Hyderabad', 'bike', 'HYD-2718'], ['Faisal Butt', 'Sialkot', 'bike', 'STK-5106'], ['Abdul Samad', 'Quetta', 'van', 'QTA-3349'], ['Imtiaz Hussain', 'Karachi', 'bike', 'KHI-8820']];
// Old prices of the products that are on offer.
const OFFERS = { suit: 7200, shawl: 8500, ralli: 9900, bangles: 700, vase: 5900, lamp: 4900, chappal: 3900, wallet: 1800, 'laptop-bag': 12500, earbuds: 6900, powerbank: 6500, mouse: 2400, speaker: 5200, pencils: 850, chess: 9900, almonds: 2300, raisins: 950, 'cricket-bat': 15000, football: 3300 };
const COMMENTS = { 5: ['Exactly as shown, very happy with it.', 'Excellent quality for the price.', 'Packed well and arrived quickly.'], 4: ['Good quality. Delivery took a day longer than expected.', 'Nice product, the colour is a little darker than the picture.', 'Works well so far.'], 3: ['It is fine for the price, nothing special.', 'Average. The packaging was damaged.'] };

// Small seeded random generator, so everyone gets the same sample data.
let state = 20260101;
const rnd = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)];

export async function seed() {
  console.log('Adding sample data...');
  const now = Date.now();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  let n = 0;
  const user = (name, email, role, addresses = []) => ({ name, email, role, passwordHash, phone: `0300000${String(++n).padStart(4, '0')}`, addresses, createdAt: new Date(now - 380 * DAY) });

  await User.create(user('Marketplace Admin', 'admin@galli.test', 'admin'));
  const customers = await User.create(CUSTOMERS.map(([name, city, line], i) => user(name, i ? `${slugify(name.split(' ')[0])}@galli.test` : 'customer@galli.test', 'customer', [{ label: 'Home', line, city, phone: `0300000${String(100 + i).padStart(4, '0')}` }, ...(i % 3 ? [] : [{ label: 'Office', line: `Office ${i + 3}, Main Market`, city, phone: `0300000${String(100 + i).padStart(4, '0')}` }])])));
  const categories = new Map((await Category.create(Object.entries(CATEGORIES).map(([name, description]) => ({ name, description, slug: slugify(name) })))).map((c) => [c.name, c._id]));
  const riders = await Rider.create(RIDERS.map(([name, city, vehicleType, vehicleNumber], i) => ({ name, city, vehicleType, vehicleNumber, phone: `0300000${String(200 + i).padStart(4, '0')}` })));

  const shops = [];
  for (const [i, [storeName, owner, city, color, description, items]] of STORES.entries()) {
    const u = await User.create(user(owner, i ? `${slugify(storeName)}@galli.test` : 'seller@galli.test', 'seller'));
    const seller = await Seller.create({ user: u._id, storeName, slug: slugify(storeName), city, color, description, status: 'approved', commissionRate: config.commissionRate, createdAt: new Date(now - 370 * DAY) });
    const products = await Product.create(items.map(([name, category, price, stock, image, text], k) => ({ seller: seller._id, category: categories.get(category), name, price, ...(OFFERS[image] && { oldPrice: OFFERS[image], discountPercent: discountOf(price, OFFERS[image]) }), stock, description: text, image: `/products/${image}.jpg`, createdAt: new Date(now - (365 - k * 15 - i * 3) * DAY) })));
    shops.push({ seller, products });
  }
  const waiting = await User.create(user('Sher Alam', 'swat-woollens@galli.test', 'seller'));
  await Seller.create({ user: waiting._id, storeName: 'Swat Woollens', slug: 'swat-woollens', city: 'Mingora', color: '#6B3FA0', description: 'Handwoven shawls and caps from Swat.', status: 'pending', commissionRate: config.commissionRate });

  // ---------- 12 months of orders ----------
  const orders = [], transactions = [], reviews = new Map();
  const total = 320, open = 20; // the newest 20 orders are still on their way
  for (let i = 0; i < total; i++) {
    const finished = i < total - open;
    const age = finished ? 352 * (1 - Math.pow(i / (total - open), 0.8)) + 6 : (total - i) * 0.2; // more orders in recent months
    const placed = new Date(now - age * DAY - rnd() * 6 * 3600000);
    const customer = pick(customers), addr = customer.addresses[0];
    const chosen = shops.toSorted(() => rnd() - 0.5).slice(0, rnd() < 0.3 ? 2 : 1);
    const method = rnd() < 0.55 ? 'sandbox' : 'cod';
    const packages = chosen.map(({ seller, products }) => {
      const items = products.toSorted(() => rnd() - 0.5).slice(0, rnd() < 0.35 ? 2 : 1).map((p) => ({ product: p._id, name: p.name, image: p.image, price: p.price, quantity: rnd() < 0.25 ? 2 : 1 }));
      const subtotal = items.reduce((t, x) => t + x.price * x.quantity, 0);
      const status = finished ? (rnd() < 0.07 ? 'cancelled' : 'delivered') : ['pending', 'confirmed', 'packed', 'out_for_delivery'][i % 4];
      const steps = status === 'cancelled' ? ['pending', 'cancelled'] : ['pending', 'confirmed', 'packed', 'out_for_delivery', 'delivered'].slice(0, ['pending', 'confirmed', 'packed', 'out_for_delivery', 'delivered'].indexOf(status) + 1);
      const span = finished ? 14 * 3600000 : (now - placed.getTime()) / (steps.length + 1);
      const timeline = steps.map((s, k) => ({ status: s, at: new Date(placed.getTime() + k * span), by: k ? seller.storeName : customer.name, note: k ? (s === 'cancelled' ? 'Out of stock' : '') : 'Order placed' }));
      const r = riders.find((x) => x.city === addr.city) || pick(riders);
      const at = (s) => timeline.find((t) => t.status === s)?.at;
      return {
        _id: new mongoose.Types.ObjectId(), seller: seller._id, storeName: seller.storeName, items, subtotal, deliveryFee: config.deliveryFee, total: subtotal + config.deliveryFee, commissionRate: seller.commissionRate, status, timeline,
        ...(at('out_for_delivery') && { rider: { rider: r._id, name: r.name, phone: r.phone, vehicleType: r.vehicleType, vehicleNumber: r.vehicleNumber, assignedAt: at('out_for_delivery') } }),
        ...(at('delivered') && { deliveredAt: at('delivered') }),
      };
    });
    const itemsTotal = packages.reduce((t, p) => t + p.subtotal, 0), deliveryTotal = packages.length * config.deliveryFee;
    const cancelled = packages.filter((p) => p.status === 'cancelled');
    const order = {
      _id: new mongoose.Types.ObjectId(), orderNumber: `GL-${String(1001 + i)}`, customer: customer._id, customerName: customer.name, shippingAddress: { label: addr.label, line: addr.line, city: addr.city, phone: addr.phone },
      packages, itemsTotal, deliveryTotal, total: itemsTotal + deliveryTotal, paymentMethod: method, paymentStatus: 'paid', createdAt: placed, updatedAt: placed,
    };
    order.status = orderStatus(order);
    if (method === 'cod') order.paymentStatus = { delivered: 'paid', cancelled: 'cancelled' }[order.status] || 'pending';
    else if (cancelled.length) order.paymentStatus = cancelled.length === packages.length ? 'refunded' : 'partially_refunded';
    orders.push(order);

    const add = (at, f) => { const t = { _id: new mongoose.Types.ObjectId(), ...newTransaction(order, { status: 'succeeded', ...f }), completedAt: at, createdAt: at, updatedAt: at }; transactions.push(t); return t; };
    if (method === 'sandbox' && i % 12 === 5) add(new Date(placed.getTime() - 60000), { type: 'payment', status: 'failed', gateway: 'sandbox', amount: order.total, cardLast4: '0002', failureReason: 'The card was declined by the bank.', gatewaySession: `sbx_seed_failed_${i}` });
    const payment = method === 'sandbox' && add(placed, { type: 'payment', gateway: 'sandbox', amount: order.total, cardLast4: '4242', gatewaySession: `sbx_seed_${i}`, gatewayPaymentId: `sbx_pay_seed_${i}` });
    for (const p of packages) {
      const base = { packageId: p._id };
      if (p.status === 'cancelled' && payment) add(p.timeline.at(-1).at, { ...base, type: 'refund', gateway: 'sandbox', amount: p.total, parent: payment._id });
      if (p.status !== 'delivered') continue;
      const commission = Math.round(p.subtotal * p.commissionRate);
      if (!payment) add(p.deliveredAt, { ...base, seller: p.seller, type: 'payment', gateway: 'cod', amount: p.total });
      add(p.deliveredAt, { ...base, seller: p.seller, type: 'commission', gateway: 'internal', amount: commission });
      add(p.deliveredAt, { ...base, seller: p.seller, type: 'payout', gateway: 'internal', amount: p.subtotal - commission });
      for (const item of p.items) {
        const key = `${customer._id}${item.product}`;
        if (rnd() < 0.6 && !reviews.has(key)) {
          const rating = pick([5, 5, 5, 4, 4, 3]), at = new Date(Math.min(now, p.deliveredAt.getTime() + (1 + rnd() * 3) * DAY));
          reviews.set(key, { _id: new mongoose.Types.ObjectId(), product: item.product, seller: p.seller, customer: customer._id, customerName: customer.name, rating, comment: pick(COMMENTS[rating]), createdAt: at, updatedAt: at });
        }
      }
    }
  }
  await Order.insertMany(orders, { timestamps: false });
  await Transaction.insertMany(transactions, { timestamps: false });
  await Review.insertMany([...reviews.values()], { timestamps: false });
  for (const { products } of shops) for (const p of products) {
    const recentReviews = await Review.find({ product: p._id }).sort({ createdAt: -1 }).limit(5).select('customerName rating comment createdAt').lean();
    await Product.updateOne({ _id: p._id }, { recentReviews });
  }
  await User.updateOne({ _id: customers[0]._id }, { wishlist: [shops[1].products[1]._id, shops[4].products[4]._id, shops[5].products[3]._id] });
  // Two customers have something waiting in the cart.
  await Cart.create([[1, 3, 0], [2, 6, 4]].map(([c, a, b]) => ({ user: customers[c]._id, items: [{ product: shops[a].products[0]._id, quantity: 1 }, { product: shops[b].products[1]._id, quantity: 2 }] })));
  await reconcile(); // computes every stored statistic from the orders above
  console.log(`Sample data ready: ${orders.length} orders, ${transactions.length} transactions, ${reviews.size} reviews.`);
}

// "npm run seed" clears the database and starts again.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { connect, disconnect } = await import('./db.js');
  try {
    await connect();
    if (await User.exists({ email: { $not: /@galli\.test$/ } }) && !process.argv.includes('--force')) {
      throw new Error('This database has accounts that are not sample data. To delete everything anyway: npm run seed -- --force');
    }
    for (const m of ALL_MODELS) await m.deleteMany({});
    await seed();
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  await disconnect();
}
