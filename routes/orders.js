var express = require('express');
var createHash = require('node:crypto').createHash;
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');
var orders = require('../lib/orders');
var ledger = require('../lib/ledger');

var router = express.Router();
var checkoutIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/orders', function (req, res) {
  var db = store.read();
  var filters = {
    status: req.query.status || 'all',
    search: req.query.search || '',
    from: req.query.from || '',
    to: req.query.to || ''
  };
  res.json(orders.list(db, filters));
});

router.get('/orders/:id', function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  res.json(o);
});

router.post('/orders', function (req, res) {
  var db = store.read();
  var body = req.body || {};
  var checkoutId = body.checkoutId;

  if (checkoutId !== undefined) {
    if (typeof checkoutId !== 'string' || !checkoutIdPattern.test(checkoutId)) {
      return res.status(400).json({ error: 'Checkout ID must be a UUID' });
    }
    checkoutId = checkoutId.toLowerCase();
  }

  if (!Array.isArray(body.items) || !body.items.length) {
    return res.status(400).json({ error: 'Pick at least one item to place an order' });
  }

  var requestedItems = [];
  for (var i = 0; i < body.items.length; i++) {
    var item = body.items[i];
    if (!item || !['number', 'string'].includes(typeof item.qty) ||
        !Number.isSafeInteger(Number(item.qty)) || Number(item.qty) < 1) {
      return res.status(400).json({ error: 'Each order quantity must be a positive whole number' });
    }
    if (!['number', 'string'].includes(typeof item.id)) {
      return res.status(400).json({ error: 'Each order line must identify a product' });
    }
    requestedItems.push({ id: String(item.id), qty: Number(item.qty) });
  }

  if (typeof (body.paymentMode || '') !== 'string' || typeof (body.customer || '') !== 'string' ||
      typeof (body.coupon || '') !== 'string') {
    return res.status(400).json({ error: 'Payment mode, customer name and coupon must be text' });
  }
  var rawCoupon = coupons.normalizeCode(body.coupon);
  var paymentMode = (body.paymentMode || 'cash').toLowerCase();
  var customerName = (body.customer || '').trim() || 'Walk-in';
  var customerId = body.customerId ? Number(body.customerId) : null;
  if (body.customerId && (!['number', 'string'].includes(typeof body.customerId) ||
      !Number.isSafeInteger(customerId) || customerId < 1)) {
    return res.status(400).json({ error: 'Customer ID must be a positive whole number' });
  }
  var status = body.status || 'completed';
  if (status !== 'completed' && status !== 'pending') {
    return res.status(400).json({ error: 'Order status must be completed or pending' });
  }

  var signature;
  if (checkoutId) {
    signature = createHash('sha256').update(JSON.stringify({
      items: requestedItems,
      coupon: rawCoupon,
      paymentMode: paymentMode,
      customer: customerName,
      customerId: customerId,
      status: status
    })).digest('hex');
    var previous = db.checkouts && db.checkouts[checkoutId];
    if (previous) {
      if (previous.signature !== signature) {
        return res.status(409).json({ error: 'Checkout ID already belongs to a different order' });
      }
      return res.status(201).json(orders.get(db, previous.orderId));
    }
  }

  var items = [];
  for (var requestedItem of requestedItems) {
    var p = inventory.find(db.products, requestedItem.id);
    if (!p) {
      return res.status(400).json({ error: 'Unknown product ID ' + requestedItem.id });
    }

    // Note: hsn is stored on line items; tax slab is resolved via lib/tax.js
    items.push({
      id: p.id,
      sku: p.sku,
      name: p.name,
      hsn: p.hsn,
      price: p.price,
      qty: requestedItem.qty
    });
  }

  var stock = inventory.check(db.products, items);
  if (!stock.ok) {
    return res.status(409).json({ error: stock.msg });
  }

  var sub = pricing.subtotal(items);
  if (rawCoupon) {
    var checkCoupon = coupons.validate(rawCoupon, sub);
    if (!checkCoupon.valid) {
      return res.status(400).json({ error: checkCoupon.error });
    }
  }

  var totals = pricing.computeTotals(items, rawCoupon);

  if (customerId) {
    var custObj = ledger.findCustomer(db, customerId);
    if (custObj) {
      customerName = custObj.name;
    }
  }

  if (paymentMode === 'khata') {
    if (!customerId) {
      return res.status(400).json({ error: 'Select a registered Khata customer account for credit billing' });
    }
    var khataRes = ledger.chargeOrderToKhata(db, customerId, totals.total);
    if (!khataRes.ok) {
      return res.status(409).json({ error: khataRes.error });
    }
  }

  inventory.reserve(db.products, items);

  var order = orders.add(db, {
    customer: customerName,
    customerId: customerId,
    paymentMode: paymentMode,
    status: status,
    items: items,
    coupon: rawCoupon,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });

  if (checkoutId) {
    if (!db.checkouts) db.checkouts = {};
    db.checkouts[checkoutId] = { orderId: order.id, signature: signature };
  }
  store.appendAudit(db, 'ORDER_CREATED', 'Order #' + order.id + ' (' + customerName + ') ₹' + order.total.toFixed(2));
  store.write(db);

  res.status(201).json(order);
});

router.post('/orders/:id/cancel', function (req, res) {
  var db = store.read();
  var reason = (req.body && req.body.reason) ? req.body.reason : 'Cancelled from order desk';
  var result = orders.cancel(db, req.params.id, reason);

  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }

  store.appendAudit(db, 'ORDER_CANCELLED', 'Order #' + result.order.id + ' cancelled');
  store.write(db);

  res.json(result.order);
});

module.exports = router;
