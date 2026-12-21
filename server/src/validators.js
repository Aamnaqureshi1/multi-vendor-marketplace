// MongoDB schema validation ($jsonSchema). These rules live inside the database, so they also
// apply to writes made from Compass or mongosh, not only to writes made by this application.
import * as M from './models.js';

const id = { bsonType: 'objectId' };
const text = { bsonType: 'string', minLength: 1 };
const amount = { bsonType: 'number', minimum: 0 };
const list = (values) => ({ enum: values });
const doc = (required, properties) => ({ bsonType: 'object', required, properties });

export const VALIDATORS = {
  users: doc(['name', 'email', 'passwordHash', 'phone', 'role'], {
    name: text, email: { bsonType: 'string', pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' }, passwordHash: text, phone: text,
    role: list(M.ROLES), isBlocked: { bsonType: 'bool' }, addresses: { bsonType: 'array', maxItems: 10 }, wishlist: { bsonType: 'array', maxItems: 100, items: id },
  }),
  sellers: doc(['user', 'storeName', 'slug', 'city', 'status', 'commissionRate'], {
    user: id, storeName: text, slug: text, city: text,
    status: list(['pending', 'approved', 'rejected', 'suspended']), commissionRate: { bsonType: 'number', minimum: 0, maximum: 0.5 },
  }),
  categories: doc(['name', 'slug'], { name: text, slug: text }),
  products: doc(['seller', 'category', 'name', 'description', 'price', 'stock'], {
    seller: id, category: id, name: text, description: text, price: { bsonType: 'number', minimum: 1 }, stock: amount, discountPercent: { bsonType: 'number', minimum: 0, maximum: 99 },
    recentReviews: { bsonType: 'array', maxItems: 5 },
  }),
  carts: doc(['user', 'items'], {
    user: id, items: { bsonType: 'array', maxItems: 50, items: doc(['product', 'quantity'], { product: id, quantity: { bsonType: 'number', minimum: 1 } }) },
  }),
  riders: doc(['name', 'phone', 'city', 'vehicleType', 'vehicleNumber', 'isActive'], {
    name: text, phone: text, city: text, vehicleType: list(M.VEHICLES), vehicleNumber: text, isActive: { bsonType: 'bool' },
    stats: { bsonType: 'object', properties: { activeDeliveries: amount, completedDeliveries: amount } },
  }),
  orders: doc(['orderNumber', 'customer', 'packages', 'total', 'status', 'paymentMethod', 'paymentStatus'], {
    orderNumber: text, customer: id, total: amount, status: list(M.ORDER_STATUSES),
    paymentMethod: list(['cod', 'sandbox', 'stripe']), paymentStatus: list(M.PAYMENT_STATUSES),
    packages: { bsonType: 'array', minItems: 1, items: doc(['seller', 'items', 'subtotal', 'total', 'status'], {
      seller: id, status: list(M.PACKAGE_STATUSES), subtotal: amount, total: amount,
      items: { bsonType: 'array', minItems: 1, items: doc(['product', 'name', 'price', 'quantity'], { product: id, name: text, price: amount, quantity: { bsonType: 'number', minimum: 1 } }) },
    }) },
  }),
  transactions: doc(['reference', 'type', 'status', 'amount', 'gateway', 'order', 'customer'], {
    reference: text, type: list(M.TXN_TYPES), status: list(M.TXN_STATUSES), amount,
    gateway: list(['sandbox', 'stripe', 'cod', 'internal']), order: id, customer: id,
  }),
  reviews: doc(['product', 'seller', 'customer', 'rating'], {
    product: id, seller: id, customer: id, rating: { bsonType: 'number', minimum: 1, maximum: 5 },
  }),
};
