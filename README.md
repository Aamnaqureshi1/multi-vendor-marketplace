# MultiMart: Multi-Vendor E-Commerce Marketplace

Advanced Database Systems, semester project. MongoDB, Express, React, Node.js.

## Run it

You need [Node.js](https://nodejs.org) 22 LTS or newer (20.19 is the minimum) and an internet connection for the first run.

```
npm install
npm start
```

On Windows you can double-click `START.bat` instead of typing these commands.

Open http://localhost:4000. The first start downloads MongoDB, starts it as a replica set, and adds sample data, so it takes a few minutes. Data is kept in `server/.data`. Stop with Ctrl+C.

| Role | Email | Password |
|---|---|---|
| Customer | customer@mart.test | Demo@1234 |
| Seller | seller@mart.test | Demo@1234 |
| Admin | admin@mart.test | Demo@1234 |

Other commands:

| Command | What it does |
|---|---|
| `npm run seed` | Deletes everything and adds the sample data again |
| `npm run export` | Saves all nine collections as JSON files in `database-export` |
| `npm test` | Runs the automated tests in a separate database |
| `npm run dev` | Development mode on http://localhost:5173 |

**MongoDB Compass:** while the project runs, connect to `mongodb://127.0.0.1:27018/?directConnection=true` and open the `multimart` database.

## Pages

| Role | Pages |
|---|---|
| Everyone | Home, offers, categories, search and filters, product, shop, cart (kept in the browser until the visitor has an account), login, sign up |
| Customer | Dashboard, orders, order tracking with rider, payments, wishlist, reviews, account and addresses, cart, checkout, payment page. A visitor who checks out is sent to sign up, or to log in if the browser has had an account before; the cart moves into the account. |
| Seller | Dashboard with reports, orders, products and discounts, reviews, transactions, store profile |
| Admin | Dashboard with reports, users and store approval, orders, riders, transactions, products, categories, reviews, database |

## Look inside the database

1. **On the site:** log in as Admin and open Database. Choose a collection to read its documents.
2. **MongoDB Compass:** see the address above. Here you can also edit documents.
3. **Files:** `database-export` has every collection as JSON.

## The teacher's four comments

| Comment | Where it is in the project |
|---|---|
| 1. Rider info | `riders` collection. The admin adds riders, a seller gives a packed package to a rider, and the customer sees the rider's name, phone and vehicle while tracking the order. |
| 2. Transactions | `transactions` collection: payment, refund, commission and payout. Also MongoDB ACID transactions, see below. |
| 3. User: customer, seller, admin | One `users` collection with a `role` field. The `sellers` collection holds the store of a user with the seller role. |
| 4. Payment gateway | Practice gateway, Stripe in test mode, and cash on delivery. Declines and refunds work too. |

## Demo for the viva (about 5 minutes)

1. **Customer:** add products from two shops, check out with "Card (practice gateway)". Use the declining test card first, then the working one.
2. **Seller** (Noor Textiles, in a private window): Orders, then Confirm, Mark as packed, Give to rider.
3. **Customer:** open the order. The rider appears.
4. **Seller:** Mark as delivered. The Transactions page now shows the commission and the payout.
5. **Customer:** My dashboard shows current orders, spending and products waiting for a review.
6. **Admin:** Overview for reports, Riders, Transactions, and Database for indexes, query plans, pipelines and validation.

To include one of Noor Textiles' products, choose for example "Cotton kurta for men".

## MongoDB concepts and where to find them

| Concept | File | Used for |
|---|---|---|
| Embedding | `server/src/models.js` | Addresses in users; packages, items, timeline and rider details in orders |
| Referencing, `$lookup` | `models.js`, `services/analytics.js` | Product to seller and category; review to product and customer |
| Subset pattern | `services/reviews.js` | Latest five reviews inside the product, all reviews in `reviews` |
| Computed pattern | `services/orders.js` | Seller, product and rider totals updated with `$inc` |
| Reconciliation | `services/analytics.js` | Recalculates the totals and repairs differences |
| Aggregation | `services/analytics.js` | Monthly and yearly revenue, best sellers, categories, statuses, seller comparison |
| Indexes | `models.js` | Compound, text, unique and partial indexes |
| Schema validation | `validators.js` | `$jsonSchema` rules on all nine collections |
| ACID transactions | `services/orders.js`, `services/payments.js`, `services/reviews.js` | Checkout, payment, cancellation, rider assignment, delivery, reviews |

**Why checkout needs a transaction:** it reduces stock, creates the order, creates the payment record and empties the cart. If one step fails, MongoDB undoes all of them. The stock update has the condition `stock >= quantity`, so two customers cannot both buy the last piece.

### Collections

```
users 1--1 sellers 1--* products *--1 categories
users 1--1 carts           products 1--* reviews *--1 users
users 1--* orders 1--* packages (embedded, one per seller) *--1 riders
orders 1--* transactions
```

## Payment gateway

- **Practice gateway:** built in, needs no account. It has its own payment page, sends a signed (HMAC-SHA256) message, and the server checks the signature. It accepts only test cards, and only the last four digits are stored.
- **Stripe test mode:** put a test key (`sk_test_...`) in `server/.env` as `STRIPE_SECRET_KEY` and restart. Test card: 4242 4242 4242 4242. Stripe does not open merchant accounts for businesses in every country, so check that you can register before planning to show it. A live key is refused.
- Stock is held for 35 minutes for an unpaid card order. After that the order is cancelled, and a late payment is refunded.

## Settings

Copy `server/.env.example` to `server/.env`. To use Atlas, set `MONGODB_URI`.

**Local MongoDB of your own:** it must be a replica set. Add `replication: replSetName: rs0` to its configuration, restart it, run `rs.initiate()` once in mongosh, and set `MONGODB_URI=mongodb://127.0.0.1:27017/multimart?replicaSet=rs0`.

**If the MongoDB download fails** (a college network can block it): use another network once, or use Atlas.

With `DEMO_MODE=false` there is no sample data. Create the first admin, while the project is stopped, with:

```
node server/src/create-admin.js "Full Name" email@example.com 03001234567 "password"
```

## Sample data

25 users (15 customers, 9 sellers, 1 admin), 9 stores, 9 categories, 35 products, 11 riders, 320 orders over 12 months, about 1,100 transactions, reviews and carts. The same data is in `database-export` as JSON. In Compass you can import the files with Add data, Import JSON.

The product photos come from Wikimedia Commons under free licences. The site lists them under "Photo credits"; keep that page.

## Limits

- Riders are records managed by the admin; they do not log in. The seller or the admin marks a package as delivered.
- Commission and payouts are records. No money is sent to a seller.
- There are no emails or SMS, and no password reset.
- It is made for a demonstration on one computer, not for a public server.
