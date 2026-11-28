var allProducts = [];
var cartQuantities = {}; // productId -> qty
var activeCategory = 'all';
var customersList = [];

function get(url, cb) {
  var x = new XMLHttpRequest();
  x.open('GET', url);
  x.timeout = 10000;
  x.onload = function () {
    var parsed = null;
    try {
      parsed = JSON.parse(x.responseText);
    } catch (e) { /* A non-JSON response is handled as unavailable. */ }
    cb(x.status === 200 ? parsed : null, x.status);
  };
  x.onerror = x.ontimeout = function () { cb(null, 0); };
  x.send();
}

function post(url, data, cb) {
  var x = new XMLHttpRequest();
  x.open('POST', url);
  x.timeout = 10000;
  x.setRequestHeader('Content-Type', 'application/json');
  x.onload = function () {
    var parsed = {};
    try {
      parsed = JSON.parse(x.responseText);
    } catch (e) {
      parsed = { error: x.responseText || 'Request failed' };
    }
    cb(x.status, parsed);
  };
  x.onerror = x.ontimeout = function () { cb(0, {error: 'Connection lost. Check the result before retrying.'}); };
  x.send(JSON.stringify(data));
}

function fmtMoney(n) {
  var val = Number(n || 0);
  return '₹' + val.toFixed(2);
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
    return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char];
  });
}

function tableCell(content, label, classes) {
  return '<td role="cell"' + (classes ? ' class="' + classes + '"' : '') + '>' +
    (label ? '<span class="cell-label" aria-hidden="true">' + label + '</span>' : '') +
    '<div class="cell-content">' + content + '</div></td>';
}

function recordDetails(title, figures, intro) {
  var entries = figures.map(function (figure) {
    return '<dt>' + figure[0] + '</dt><dd>' + figure[1] + '</dd>';
  }).join('');
  return '<details class="record-details"><summary>' + title + '</summary>' +
    '<div class="record-details-body">' + (intro || '') + '<dl>' + entries + '</dl></div></details>';
}

function orderReference(id, date) {
  return '<a class="btn-link order-reference" href="/orders/' + encodeURIComponent(id) +
    '/invoice" target="_blank" rel="noopener" aria-label="Open invoice for order #' + escapeHtml(id) + '">' +
    '#' + escapeHtml(id) + ' <span aria-hidden="true">&nearr;</span></a>' +
    '<div class="prod-cat">' + escapeHtml(date) + '</div>';
}

function updateTableScrollRegions() {
  document.querySelectorAll('[data-table-scroll]').forEach(function (region) {
    var scrollable = region.clientWidth > 0 && region.scrollWidth > region.clientWidth + 1;
    region.classList.toggle('can-scroll', scrollable);
    region.previousElementSibling.hidden = !scrollable;
    if (scrollable) region.tabIndex = 0;
    else region.removeAttribute('tabindex');
  });
}

function loadDashboardSummary() {
  get('/api/reports/dashboard', function (data) {
    if (!data || !data.summary) return;
    var s = data.summary;

    document.getElementById('kpi-revenue').textContent = fmtMoney(s.grossRevenue);
    document.getElementById('kpi-tax').textContent =
      'GST Collected: ' + fmtMoney(s.totalTaxCollected) + ' · Discounts: ' + fmtMoney(s.totalDiscountGiven);

    document.getElementById('kpi-orders').textContent = s.totalOrders + ' Orders';
    document.getElementById('kpi-orders-sub').textContent =
      s.activeOrdersCount + ' active · ' + s.pendingCount + ' pending · ' + s.cancelledCount + ' cancelled';

    document.getElementById('kpi-khata').textContent = fmtMoney(s.totalKhataReceivable);

    var inv = s.inventory || {};
    document.getElementById('kpi-stock').textContent = (inv.totalSkus || 0) + ' SKUs';
    document.getElementById('kpi-stock-sub').textContent =
      (inv.outOfStockCount || 0) + ' out of stock · ' + (inv.lowStockCount || 0) + ' low stock';

    document.getElementById('badge-orders').textContent = s.totalOrders;

    var alertBtn = document.getElementById('recon-alert-btn');
    var alertText = document.getElementById('recon-alert-text');
    var badgeAudit = document.getElementById('badge-audit');

    if (s.reconciliationMismatchCount > 0) {
      alertBtn.className = 'alert-chip';
      alertText.textContent = s.reconciliationMismatchCount + ' Invoice GST Mismatches (Δ ' + fmtMoney(s.reconciliationTotalDelta) + ')';
      badgeAudit.className = 'tab-badge warn';
      badgeAudit.textContent = s.reconciliationMismatchCount;
    } else {
      alertBtn.className = 'alert-chip ok';
      alertText.textContent = 'Invoices & Ledger Balanced';
      badgeAudit.className = 'tab-badge ok';
      badgeAudit.textContent = 'OK';
    }
  });
}

function renderCatalogTable() {
  var search = (document.getElementById('pos-search').value || '').toLowerCase().trim();
  var html = '';

  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    if (activeCategory !== 'all' && p.category !== activeCategory) continue;
    if (search) {
      var match = p.name.toLowerCase().indexOf(search) !== -1 ||
        p.sku.toLowerCase().indexOf(search) !== -1 ||
        String(p.hsn).indexOf(search) !== -1;
      if (!match) continue;
    }

    var sellable = p.sellable != null ? p.sellable : p.stock;
    var stockBadge = '';
    if (sellable <= 0) {
      stockBadge = '<span class="stock-pill out">Out of Stock (0)</span>';
    } else if (sellable <= 2) {
      stockBadge = '<span class="stock-pill low">' + sellable + ' Left (Low)</span>';
    } else {
      stockBadge = '<span class="stock-pill in">' + sellable + ' Available</span>';
    }

    var reservedNote = p.reserved ? '<div class="prod-cat">Physical: ' + p.stock + ' · Reserved: ' + p.reserved + '</div>' : '';
    var curQty = cartQuantities[p.id] || 0;

    var name = escapeHtml(p.name);
    var quantity = '<div class="qty-stepper">' +
      '<button type="button" class="qty-btn" aria-label="Decrease ' + name + '" onclick="stepQty(' + p.id + ', -1)">−</button>' +
      '<input type="number" min="0" aria-label="Catalog quantity for ' + name + '" aria-describedby="remaining-' + p.id + '" value="' + curQty + '" id="qty-' + p.id + '" onchange="onQtyInput(' + p.id + ', this.value)">' +
      '<button type="button" class="qty-btn" aria-label="Increase ' + name + '" onclick="stepQty(' + p.id + ', 1)">+</button>' +
      '</div><small id="remaining-' + p.id + '"></small>';

    html += '<tr role="row">' +
      tableCell('<strong class="prod-name">' + name + '</strong>' +
        '<div class="prod-cat">' + escapeHtml(p.sku) + ' · ' + escapeHtml(p.category) +
        ' · per ' + escapeHtml(p.unit || 'unit') + '</div>', '', 'record-heading') +
      tableCell('<span class="hsn-badge">HSN ' + escapeHtml(p.hsn) + '</span> ' +
        '<span class="gst-badge">' + p.gstPercent + '% GST</span>', 'Tax') +
      tableCell('<strong>' + fmtMoney(p.price) + '</strong>', 'Price', 'r') +
      tableCell(stockBadge + reservedNote, 'Sellable stock', 'r') +
      tableCell(quantity, 'Quantity', 'c quantity-cell') + '</tr>';
  }

  if (!html) {
    html = '<tr role="row" class="record-empty"><td role="cell" colspan="5">No products match the current filter.</td></tr>';
  }

  document.querySelector('#products tbody').innerHTML = html;
  syncStock();
}

window.stepQty = function (productId, delta) {
  var current = parseInt(cartQuantities[productId] || 0, 10);
  var next = Math.max(0, current + delta);
  cartQuantities[productId] = next;
  var input = document.getElementById('qty-' + productId);
  if (input) input.value = next;
  updateCartPreview();
};

window.onQtyInput = function (productId, rawVal) {
  var val = Number(rawVal);
  if (!Number.isSafeInteger(val) || val < 0) val = cartQuantities[productId] || 0;
  cartQuantities[productId] = val;
  var input = document.getElementById('qty-' + productId);
  if (input) input.value = val;
  updateCartPreview();
};

function getSelectedCartItems() {
  var items = [];
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var q = parseInt(cartQuantities[p.id] || 0, 10);
    if (q > 0) {
      items.push({
        id: p.id,
        name: p.name,
        sellable: p.sellable,
        price: p.price,
        qty: q
      });
    }
  }
  return items;
}

var submitting = false;
var checkoutAttempt = null;
var stockVersion = 0;
var stockReady = false;
var previewVersion = 0;
var pricingReady = false;
var checkoutSessionKey = 'shopledger.pendingCheckout';

function saveCheckoutAttempt(attempt) {
  checkoutAttempt = attempt;
  try {
    if (attempt) sessionStorage.setItem(checkoutSessionKey, JSON.stringify(attempt));
    else sessionStorage.removeItem(checkoutSessionKey);
  } catch (e) { /* The active page can still retry when browser storage is disabled. */ }
}

function syncStock() {
  var shortage = false;
  allProducts.forEach(function (p) {
    var qty = cartQuantities[p.id] || 0;
    var remaining = p.sellable - qty;
    var note = document.getElementById('remaining-' + p.id);
    if (note) note.textContent = qty ? (remaining < 0 ? 'Short by ' + -remaining : remaining + ' left after sale') : '';
    if (remaining < 0) shortage = true;
  });
  var locked = Boolean(checkoutAttempt);
  var cartHasItems = getSelectedCartItems().length > 0;
  document.querySelectorAll(
    '#products .qty-stepper button, #products .qty-stepper input, ' +
    '#current-bill input, #current-bill select, .bill-line button, #promo-chips button, #clear-cart'
  ).forEach(function (control) { control.disabled = locked; });
  var place = document.getElementById('place');
  place.disabled = submitting || (!locked && (!stockReady || shortage || (cartHasItems && !pricingReady)));
  place.textContent = submitting ? 'Confirming order…' : locked ? 'Retry checkout' : 'Place order';
}

function createBillLine(item) {
  var row = document.createElement('div');
  row.className = 'cart-mini-item bill-line';
  row.dataset.productId = item.id;
  var name = document.createElement('strong');
  name.textContent = item.name;
  var total = document.createElement('span');
  total.textContent = fmtMoney(item.price * item.qty);
  var label = document.createElement('label');
  label.textContent = 'Qty ';
  var input = document.createElement('input');
  input.type = 'number';
  input.min = 0;
  input.setAttribute('aria-label', 'Bill quantity for ' + item.name);
  input.onchange = function () { window.onQtyInput(item.id, input.value); };
  input.onkeydown = function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      window.onQtyInput(item.id, input.value);
    }
  };
  label.appendChild(input);
  var remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove';
  remove.setAttribute('aria-label', 'Remove ' + item.name);
  remove.onclick = function () { window.onQtyInput(item.id, 0); };
  var warning = document.createElement('small');
  row.append(name, total, label, remove, warning);
  return row;
}

function renderBillItems(list, items) {
  var activeRow = document.activeElement && document.activeElement.closest('.bill-line');
  var rows = new Map(Array.from(list.children, function (row) {
    return [row.dataset.productId, row];
  }));
  list.className = items.length ? '' : 'cart-items-empty';
  if (rows.size === 0) list.textContent = '';
  items.forEach(function (item) {
    var key = String(item.id);
    var row = rows.get(key);
    if (!row) {
      row = createBillLine(item);
      list.appendChild(row);
    }
    rows.delete(key);
    row.querySelector('strong').textContent = item.name;
    row.querySelector('span').textContent = fmtMoney(item.price * item.qty);
    var quantity = row.querySelector('input');
    if (quantity.value !== String(item.qty)) quantity.value = item.qty;
    row.querySelector('small').textContent = item.qty > item.sellable
      ? 'Only ' + item.sellable + ' available. Reduce the quantity to check out.'
      : '';
  });
  rows.forEach(function (row) { row.remove(); });
  if (!items.length) list.textContent = 'Choose a quantity in the product register to start a bill.';
  if (activeRow && !activeRow.isConnected) {
    var next = list.querySelector('input') || document.getElementById('pos-search');
    next.focus();
  }
}

function setTotals(totals, placeholder) {
  ['subtotal', 'discount', 'tax', 'total'].forEach(function (key) {
    document.getElementById('preview-' + key).textContent = totals
      ? (key === 'discount' ? '-' : '') + fmtMoney(totals[key]) : placeholder;
  });
}

function updateCartPreview() {
  var version = ++previewVersion;
  pricingReady = false;
  var items = getSelectedCartItems();
  var countEl = document.getElementById('cart-count');
  var listEl = document.getElementById('cart-items-list');
  var feedbackEl = document.getElementById('coupon-feedback');
  var pricingStatus = document.getElementById('pricing-status');
  var refresh = document.getElementById('refresh-pricing');
  var couponCode = document.getElementById('coupon').value;

  var totalUnits = 0;
  for (var i = 0; i < items.length; i++) {
    totalUnits += items[i].qty;
  }
  countEl.textContent = totalUnits + (totalUnits === 1 ? ' unit' : ' units');
  renderBillItems(listEl, items);
  syncStock();
  feedbackEl.textContent = '';
  pricingStatus.textContent = '';
  refresh.hidden = true;

  if (!items.length) {
    setTotals(null, '₹0.00');
    return;
  }

  setTotals(null, '—');
  pricingStatus.textContent = 'Calculating total…';
  post('/api/pricing/preview', { items: saleItems(items), coupon: couponCode }, function (status, res) {
    if (version !== previewVersion) return;
    if (status !== 200 || !res || !res.totals || !res.couponStatus) {
      pricingStatus.textContent = 'Could not calculate the total. Refresh to try again.';
      refresh.hidden = false;
      return;
    }
    var t = res.totals;
    pricingReady = res.couponStatus.valid;
    pricingStatus.textContent = '';
    if (pricingReady) setTotals(t);
    syncStock();

    if (couponCode && res.couponStatus) {
      if (res.couponStatus.valid) {
        feedbackEl.className = 'field-hint ok';
        feedbackEl.textContent = 'Promo applied: saved ' + fmtMoney(t.discount);
      } else {
        feedbackEl.className = 'field-hint err';
        feedbackEl.textContent = res.couponStatus.error;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });
}

function loadProducts() {
  var version = ++stockVersion;
  var status = document.getElementById('stock-status');
  var refresh = document.getElementById('refresh-stock');
  stockReady = false;
  refresh.disabled = true;
  status.textContent = 'Checking stock…';
  syncStock();
  get('/api/products', function (data) {
    if (version !== stockVersion) return;
    refresh.disabled = false;
    if (!Array.isArray(data)) {
      status.textContent = 'Stock unavailable. Refresh stock before checking out.';
      return;
    }
    stockReady = true;
    status.textContent = '';
    allProducts = data;
    renderCatalogTable();
    renderInventoryAuditTable();
    updateCartPreview();
  });
}

function loadCustomersDropdown() {
  get('/api/customers', function (data) {
    if (!data || !data.customers) return;
    customersList = data.customers;

    var posSelect = document.getElementById('customer-select');
    var settleSelect = document.getElementById('settle-customer');

    var posOpts = '<option value="">-- Walk-in / Custom Name --</option>';
    var settleOpts = '';

    for (var i = 0; i < customersList.length; i++) {
      var c = customersList[i];
      posOpts += '<option value="' + c.id + '">' + c.name + ' (' + c.type + ' · Due: ' + fmtMoney(c.balance) + ')</option>';
      settleOpts += '<option value="' + c.id + '">' + c.name + ' (Due: ' + fmtMoney(c.balance) + ')</option>';
    }

    var posValue = checkoutAttempt ? String(checkoutAttempt.customerId || '') : posSelect.value;
    var settleValue = settleSelect.value;
    posSelect.innerHTML = posOpts;
    settleSelect.innerHTML = settleOpts;
    if (customersList.some(function (c) { return String(c.id) === posValue; })) posSelect.value = posValue;
    if (customersList.some(function (c) { return String(c.id) === settleValue; })) settleSelect.value = settleValue;
    posSelect.onchange();

    renderKhataTable(data.customers, data.settlements || []);
  });
}

function loadOrders() {
  var search = document.getElementById('orders-search').value || '';
  var status = document.getElementById('orders-status').value || 'all';
  var from = document.getElementById('orders-from').value || '';
  var to = document.getElementById('orders-to').value || '';

  var qs = '?status=' + encodeURIComponent(status) +
    '&search=' + encodeURIComponent(search) +
    '&from=' + encodeURIComponent(from) +
    '&to=' + encodeURIComponent(to);

  get('/api/orders' + qs, function (data) {
    if (!data) return;
    var html = '';
    for (var i = 0; i < data.length; i++) {
      var o = data[i];
      var itemSummary = (o.items || []).map(function (it) {
        return escapeHtml(it.name) + ' × ' + escapeHtml(it.qty);
      }).join(', ');
      var st = escapeHtml(o.status || 'completed');
      var actions = st === 'cancelled' ? '—' :
        '<button type="button" class="btn btn-danger-outline" onclick="cancelOrder(' + o.id + ')">Cancel order</button>';
      var details = recordDetails('View items &amp; totals', [
        ['Subtotal', fmtMoney(o.subtotal)], ['Discount', fmtMoney(o.discount)], ['GST', fmtMoney(o.tax)]
      ], '<div>' + itemSummary + '</div>' + (o.coupon ? '<div>Coupon ' + escapeHtml(o.coupon) + '</div>' : ''));

      html += '<tr role="row">' +
        tableCell(orderReference(o.id, o.date), '', 'record-order') +
        tableCell('<strong>' + escapeHtml(o.customer || 'Walk-in') + '</strong>', 'Customer', 'record-customer') +
        tableCell('<span class="sku-code">' + escapeHtml(String(o.paymentMode || 'cash').toUpperCase()) + '</span>', 'Payment') +
        tableCell('<strong>' + fmtMoney(o.total) + '</strong>', 'Total', 'r') +
        tableCell('<span class="status-pill ' + st + '">' + st + '</span>', 'Status', 'record-status') +
        tableCell(details, '', 'record-disclosure') +
        tableCell(actions, '', 'r record-actions') + '</tr>';
    }

    if (!html) {
      html = '<tr role="row" class="record-empty"><td role="cell" colspan="7">No orders match the selected criteria.</td></tr>';
    }

    document.querySelector('#orders tbody').innerHTML = html;
  });
}

window.cancelOrder = function (orderId) {
  if (!window.confirm('Cancel order #' + orderId + ' and return its items to stock?')) return;
  var msgEl = document.getElementById('orders-action-msg');
  post('/api/orders/' + orderId + '/cancel', { reason: 'Cancelled from Order Register' }, function (status, res) {
    if (status === 200) {
      msgEl.className = 'ok';
      msgEl.textContent = 'Order #' + orderId + ' cancelled. Items returned to stock.';
      loadOrders();
      loadProducts();
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Failed to cancel order';
    }
  });
};

function renderKhataTable(customers, settlements) {
  var html = '';
  for (var i = 0; i < customers.length; i++) {
    var c = customers[i];
    var balanceClass = c.balance > 0 ? 'balance-due' : 'balance-clear';
    var accountMeta = [c.type, c.phone, c.gstin].filter(Boolean).map(escapeHtml).join(' · ');
    var details = recordDetails('View balance breakdown', [
      ['Opening balance', fmtMoney(c.openingBalance)], ['Billed', fmtMoney(c.totalBilled)],
      ['Settled', fmtMoney(c.totalSettled)]
    ]);
    html += '<tr role="row">' +
      tableCell('<strong>' + escapeHtml(c.name) + '</strong><div class="prod-cat">' + accountMeta + '</div>', '', 'record-heading') +
      tableCell(fmtMoney(c.creditLimit), 'Credit limit', 'r') +
      tableCell('<strong class="' + balanceClass + '">' + fmtMoney(c.balance) + '</strong>', 'Balance due', 'r') +
      tableCell(details, '', 'record-disclosure') +
      tableCell('<button type="button" class="btn btn-ghost btn-sm" onclick="prefillSettlement(' + c.id + ')">Settle</button>',
        '', 'r record-actions') + '</tr>';
  }
  document.querySelector('#customers-table tbody').innerHTML = html;

  var feedHtml = '';
  for (var j = 0; j < settlements.length; j++) {
    var s = settlements[j];
    feedHtml += '<div class="settlement-card">' +
      '<div class="settlement-card-top"><span>' + s.customerName + '</span><span style="color:#15803d">+' + fmtMoney(s.amount) + '</span></div>' +
      '<div class="settlement-card-sub">' + s.date + ' · ' + escapeHtml(String(s.mode).toUpperCase()) + ' · ' + escapeHtml(s.note) + '</div>' +
      '</div>';
  }
  document.getElementById('settlements-list').innerHTML = feedHtml || '<div class="prod-cat">No settlements logged yet.</div>';
}

window.prefillSettlement = function (customerId) {
  document.getElementById('settle-customer').value = String(customerId);
  document.getElementById('settle-amount').focus();
};

function renderInventoryAuditTable() {
  var html = '';
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var sellable = p.sellable != null ? p.sellable : p.stock;
    var health = '<span class="stock-pill in">Healthy</span>';
    if (sellable === 0) {
      health = '<span class="stock-pill out">Depleted</span>';
    } else if (sellable <= 2) {
      health = '<span class="stock-pill low">Critical (1-2 Left)</span>';
    } else if (sellable <= p.reorderLevel) {
      health = '<span class="stock-pill low">Below Reorder (' + p.reorderLevel + ')</span>';
    }

    var product = '<strong>' + escapeHtml(p.name) + '</strong>' +
      '<div class="prod-cat">' + escapeHtml(p.sku) + ' · ' + escapeHtml(p.category) + '</div>' +
      '<div class="prod-cat">HSN ' + escapeHtml(p.hsn) + ' · ' + p.gstPercent + '% GST · ' + fmtMoney(p.price) + '</div>';
    html += '<tr role="row">' +
      tableCell(product, '', 'record-heading') +
      tableCell(escapeHtml(p.stock), 'Physical', 'r') +
      tableCell(escapeHtml(p.reserved || 0), 'Reserved', 'r') +
      tableCell('<strong>' + sellable + '</strong>', 'Sellable', 'r') +
      tableCell(health, 'Stock status') + '</tr>';
  }
  document.querySelector('#inventory-audit-table tbody').innerHTML = html;
}

var reconciliationVersion = 0;

function loadGstReconciliation() {
  var version = ++reconciliationVersion;
  get('/api/reports/gst-reconciliation', function (data) {
    if (version !== reconciliationVersion || !data || !data.rows) return;
    var pill = document.getElementById('recon-summary-pill');
    if (data.mismatchCount > 0) {
      pill.className = 'status-pill cancelled';
      pill.textContent = data.mismatchCount + ' of ' + data.totalChecked + ' Orders Mismatched (Δ ' + fmtMoney(data.totalDelta) + ')';
    } else {
      pill.className = 'status-pill completed';
      pill.textContent = 'All ' + data.totalChecked + ' Active Invoices Balanced';
    }

    var html = '';
    for (var i = 0; i < data.rows.length; i++) {
      var r = data.rows[i];
      var badge = r.matched
        ? '<span class="status-pill completed">Matched</span>'
        : '<span class="status-pill cancelled">Mismatch</span>';

      var difference = (r.delta > 0 ? '+' : '') + fmtMoney(r.delta);
      var details = recordDetails('View tax breakdown', [
        ['Subtotal', fmtMoney(r.ledgerSubtotal)],
        ['Ledger discount', fmtMoney(r.ledgerDiscount)], ['Invoice discount', fmtMoney(r.invoiceDiscount)],
        ['Ledger GST', fmtMoney(r.ledgerTax)], ['Invoice GST', fmtMoney(r.invoiceTax)]
      ], r.coupon ? '<div>Coupon ' + escapeHtml(r.coupon) + '</div>' : '');

      html += '<tr role="row">' +
        tableCell(orderReference(r.orderId, r.date), '', 'record-order') +
        tableCell('<strong>' + escapeHtml(r.customer) + '</strong>', 'Customer', 'record-customer') +
        tableCell('<strong>' + fmtMoney(r.ledgerTotal) + '</strong>', 'Ledger total', 'r') +
        tableCell('<strong>' + fmtMoney(r.invoiceTotal) + '</strong>', 'Invoice total', 'r') +
        tableCell('<span class="' + (r.matched ? 'balance-clear' : 'balance-due') + '">' + difference + '</span>', 'Difference', 'r') +
        tableCell(badge, 'Result', 'record-status') +
        tableCell(details, '', 'record-disclosure') + '</tr>';
    }
    if (!html) html = '<tr role="row" class="record-empty"><td role="cell" colspan="7">No active invoices to reconcile.</td></tr>';
    document.querySelector('#recon-table tbody').innerHTML = html;
  });
}

function showTab(which) {
  var tabs = ['new', 'orders', 'khata', 'audit'];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    document.getElementById('view-' + t).style.display = (t === which) ? '' : 'none';
    var link = document.getElementById('tab-' + t);
    link.className = (t === which) ? 'tab-link active' : 'tab-link';
    if (t === which) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (which === 'orders') loadOrders();
  if (which === 'khata') loadCustomersDropdown();
  if (which === 'audit') {
    loadGstReconciliation();
    renderInventoryAuditTable();
  }
}

// Event bindings
document.getElementById('tab-new').onclick = function () { showTab('new'); return false; };
document.getElementById('tab-orders').onclick = function () { showTab('orders'); return false; };
document.getElementById('tab-khata').onclick = function () { showTab('khata'); return false; };
document.getElementById('tab-audit').onclick = function () { showTab('audit'); return false; };
document.getElementById('recon-alert-btn').onclick = function () { showTab('audit'); };

document.getElementById('pos-search').oninput = function () {
  renderCatalogTable();
};

var catButtons = document.querySelectorAll('#pos-categories .cat-pill');
for (var cIdx = 0; cIdx < catButtons.length; cIdx++) {
  catButtons[cIdx].onclick = function () {
    activeCategory = this.getAttribute('data-cat');
    for (var j = 0; j < catButtons.length; j++) {
      catButtons[j].className = 'cat-pill';
    }
    this.className = 'cat-pill active';
    renderCatalogTable();
  };
}

var promoChips = document.querySelectorAll('#promo-chips .promo-chip');
for (var pIdx = 0; pIdx < promoChips.length; pIdx++) {
  promoChips[pIdx].onclick = function () {
    document.getElementById('coupon').value = this.getAttribute('data-code');
    updateCartPreview();
  };
}

document.getElementById('coupon').oninput = function () {
  updateCartPreview();
};

document.getElementById('customer-select').onchange = function () {
  var val = this.value;
  var walkinGroup = document.getElementById('walkin-name-group');
  if (val) {
    walkinGroup.style.display = 'none';
  } else {
    walkinGroup.style.display = '';
  }
};

function clearBill() {
  cartQuantities = {};
  document.getElementById('coupon').value = '';
  document.getElementById('customer').value = '';
  document.getElementById('customer-select').value = '';
  document.getElementById('payment-mode').value = 'cash';
  document.getElementById('order-status').value = 'completed';
  document.getElementById('walkin-name-group').style.display = '';
  renderCatalogTable();
  updateCartPreview();
}

document.getElementById('clear-cart').onclick = function () {
  if (checkoutAttempt) return;
  document.getElementById('msg').className = '';
  document.getElementById('msg').textContent = '';
  clearBill();
};

document.getElementById('refresh-pricing').onclick = updateCartPreview;
document.getElementById('refresh-stock').onclick = loadProducts;

function saleItems(items) {
  return items.map(function (item) { return {id: item.id, qty: item.qty}; });
}

function showUnconfirmedOrder() {
  var msg = document.getElementById('msg');
  msg.className = 'err';
  msg.textContent = 'Order result is unconfirmed. Retry to finish the sale or recover the existing order.';
}

function newCheckoutId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  var bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  var hex = Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function checkoutPayload(items) {
  var selectedCustId = document.getElementById('customer-select').value;
  return {
    checkoutId: newCheckoutId(),
    items: saleItems(items),
    customerId: selectedCustId ? Number(selectedCustId) : null,
    customer: document.getElementById('customer').value,
    paymentMode: document.getElementById('payment-mode').value,
    status: document.getElementById('order-status').value,
    coupon: document.getElementById('coupon').value
  };
}

document.getElementById('place').onclick = function () {
  if (this.disabled || submitting) return;
  var msg = document.getElementById('msg');
  if (!checkoutAttempt) {
    var items = getSelectedCartItems();
    if (!items.length) {
      msg.className = 'err';
      msg.textContent = 'Pick at least one item from the catalog';
      return;
    }
    saveCheckoutAttempt(checkoutPayload(items));
  }
  submitting = true;
  msg.className = '';
  msg.textContent = '';
  syncStock();
  post('/api/orders', checkoutAttempt, function (status, res) {
    submitting = false;
    var confirmed = status === 201 && res && Number.isSafeInteger(res.id);
    if (confirmed) {
      saveCheckoutAttempt(null);
      clearBill();
      msg.className = 'ok';
      var outcome = res.status === 'cancelled' ? ' is already cancelled.' : ' placed!';
      msg.innerHTML = '<strong>Order #' + res.id + outcome + '</strong> Ledger Total: ' + fmtMoney(res.total) +
        ' &middot; <a href="/orders/' + res.id + '/invoice" target="_blank">Open GST Invoice &nearr;</a>';
      loadProducts();
      loadDashboardSummary();
      loadCustomersDropdown();
      return;
    }
    if (status === 400 || status === 409) {
      saveCheckoutAttempt(null);
      msg.className = 'err';
      msg.textContent = (res && res.error) ? res.error : 'Order failed';
      if (status === 409) loadProducts();
    } else {
      showUnconfirmedOrder();
    }
    syncStock();
  });
};

document.getElementById('btn-filter-orders').onclick = function () {
  loadOrders();
};

document.getElementById('btn-reset-orders').onclick = function () {
  document.getElementById('orders-search').value = '';
  document.getElementById('orders-status').value = 'all';
  document.getElementById('orders-from').value = '';
  document.getElementById('orders-to').value = '';
  loadOrders();
};

document.getElementById('btn-record-settlement').onclick = function () {
  var custId = document.getElementById('settle-customer').value;
  var amount = document.getElementById('settle-amount').value; // string from input
  var mode = document.getElementById('settle-mode').value;
  var note = document.getElementById('settle-note').value;
  var khataMsg = document.getElementById('khata-msg');

  post('/api/customers/' + custId + '/settle', {
    amount: amount,
    mode: mode,
    note: note
  }, function (status, res) {
    if (status === 201) {
      khataMsg.className = 'ok';
      khataMsg.textContent = 'Recorded settlement for ' + res.customer.name + '. Updated balance: ' + fmtMoney(res.customer.balance);
      document.getElementById('settle-amount').value = '';
      document.getElementById('settle-note').value = '';
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      khataMsg.className = 'err';
      khataMsg.textContent = (res && res.error) ? res.error : 'Failed to record settlement';
    }
  });
};

function restoreCheckoutAttempt() {
  var stored;
  try {
    stored = JSON.parse(sessionStorage.getItem(checkoutSessionKey));
  } catch (e) { return; }
  if (!stored || !Array.isArray(stored.items) || typeof stored.checkoutId !== 'string') return;
  checkoutAttempt = stored;
  stored.items.forEach(function (item) { cartQuantities[item.id] = item.qty; });
  document.getElementById('customer').value = stored.customer;
  document.getElementById('payment-mode').value = stored.paymentMode;
  document.getElementById('order-status').value = stored.status;
  document.getElementById('coupon').value = stored.coupon;
  showUnconfirmedOrder();
  syncStock();
}

// Initial boot
restoreCheckoutAttempt();
if (typeof ResizeObserver === 'function') {
  var scrollObserver = new ResizeObserver(updateTableScrollRegions);
  document.querySelectorAll('[data-table-scroll]').forEach(function (region) {
    scrollObserver.observe(region);
    scrollObserver.observe(region.querySelector('table'));
  });
}
loadProducts();
loadCustomersDropdown();
loadDashboardSummary();
