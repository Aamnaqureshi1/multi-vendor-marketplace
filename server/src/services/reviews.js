import { Order, Product, Review, Seller } from '../models.js';
import { fail, inTransaction } from '../lib.js';

const average = (field) => ({ $cond: [{ $gt: [`$${field}Count`, 0] }, { $round: [{ $divide: [`$${field}Sum`, `$${field}Count`] }, 2] }, 0] });

// Adds `sum` and `count` to a product and its seller, then recomputes both averages in the same update.
async function applyRating(product, seller, sum, count, session) {
  await Product.updateOne({ _id: product }, [
    { $set: { ratingSum: { $add: ['$ratingSum', sum] }, ratingCount: { $add: ['$ratingCount', count] } } },
    { $set: { averageRating: average('rating') } },
  ], { session, updatePipeline: true });
  await Seller.updateOne({ _id: seller }, [
    { $set: { 'stats.ratingSum': { $add: ['$stats.ratingSum', sum] }, 'stats.ratingCount': { $add: ['$stats.ratingCount', count] } } },
    { $set: { 'stats.averageRating': average('stats.rating') } },
  ], { session, updatePipeline: true });
}

export async function hasReceived(customer, product) {
  return Boolean(await Order.exists({ customer, packages: { $elemMatch: { status: 'delivered', 'items.product': product } } }));
}

export async function addReview(user, productId, rating, comment) {
  const product = await Product.findById(productId).lean();
  if (!product) fail(404, 'Product not found.');
  if (!await hasReceived(user._id, product._id)) fail(403, 'You can review a product after it has been delivered to you.');
  try {
    return await inTransaction(async (session) => {
      const [r] = await Review.create([{ product: product._id, seller: product.seller, customer: user._id, customerName: user.name, rating, comment }], { session });
      // SUBSET PATTERN: put the new review first and keep only five.
      await Product.updateOne({ _id: product._id }, { $push: { recentReviews: {
        $each: [{ _id: r._id, customerName: r.customerName, rating, comment, createdAt: r.createdAt }], $position: 0, $slice: 5,
      } } }, { session });
      await applyRating(product._id, product.seller, rating, 1, session);
      return r;
    });
  } catch (e) {
    if (e.code === 11000) fail(409, 'You have already reviewed this product.');
    throw e;
  }
}

export async function removeReview(id, customerId) {
  await inTransaction(async (session) => {
    const r = await Review.findOneAndDelete({ _id: id, ...(customerId && { customer: customerId }) }, { session });
    if (!r) fail(404, 'Review not found.');
    const recentReviews = await Review.find({ product: r.product }).sort({ createdAt: -1 }).limit(5).select('customerName rating comment createdAt').session(session).lean();
    await Product.updateOne({ _id: r.product }, { recentReviews }, { session });
    await applyRating(r.product, r.seller, -r.rating, -1, session);
  });
}
