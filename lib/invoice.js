var pricing = require('./pricing');
var config = require('../config');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function itemCell(label, content, alignRight) {
  return '<td role="cell"' + (alignRight ? ' class="r"' : '') + '>' +
    '<span class="cell-label" aria-hidden="true">' + label + '</span>' + content + '</td>';
}

// added for the accountant, 2021-11 (Neha)
exports.computeInvoiceFigures = function (order) {
  var items = order.items || [];
  var totals = pricing.computeTotals(items, order.coupon);
  var rows = totals.lines.map(function (line, index) {
    var item = items[index];
    return {
      name: item.name, sku: item.sku || '-', hsn: item.hsn || '-',
      qty: item.qty, price: Number(item.price), gstPercent: line.gstPercent,
      line: line.gross, lineTax: line.tax
    };
  });
  return {
    subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax,
    cgst: totals.cgst, sgst: totals.sgst, total: totals.total, rows: rows
  };
};

exports.render = function (order) {
  var calc = exports.computeInvoiceFigures(order);
  var invoiceId = esc(order.id);
  var rowsHtml = '';

  calc.rows.forEach(function (r, idx) {
    rowsHtml += '<tr role="row">' +
      '<td class="item-index" role="cell">' + (idx + 1) + '</td>' +
      '<td class="item-name" role="cell"><strong>' + esc(r.name) + '</strong><div class="sku">SKU: ' + esc(r.sku) + '</div></td>' +
      itemCell('HSN', esc(r.hsn)) +
      itemCell('Qty', esc(r.qty), true) +
      itemCell('Rate', '₹' + r.price.toFixed(2), true) +
      itemCell('GST rate', r.gstPercent + '%', true) +
      itemCell('GST amount', '₹' + r.lineTax.toFixed(2), true) +
      itemCell('Line gross', '<strong>₹' + r.line.toFixed(2) + '</strong>', true) +
      '</tr>';
  });

  var ledgerDiff = round2(calc.total - Number(order.total || 0));
  var mismatchBanner = '';
  if (Math.abs(ledgerDiff) >= 0.01) {
    mismatchBanner = '<div class="warn-box">' +
      '<strong>Accountant Reconciliation Notice:</strong> Invoice computed total (₹' + calc.total.toFixed(2) + ') ' +
      'differs from Order Ledger recorded total (₹' + Number(order.total).toFixed(2) + ') by ' +
      (ledgerDiff > 0 ? '+₹' : '-₹') + Math.abs(ledgerDiff).toFixed(2) + '.' +
      '</div>';
  }

  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Tax Invoice #' + invoiceId + ' - ' + esc(config.shop.name) + '</title>' +
    '<style>' +
    'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#f1f5f9;color:#0f172a;margin:0;padding:32px 16px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}' +
    '.sheet{max-width:780px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:32px;box-shadow:0 4px 12px rgba(15,23,42,0.06)}' +
    '.hdr{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #0f172a;padding-bottom:18px;margin-bottom:20px}' +
    '.shop-title{font-size:22px;font-weight:700;margin:0 0 4px 0;color:#0f172a}' +
    '.invoice-ref{text-align:right;flex:none}' +
    '.invoice-ref h2{margin:8px 0 2px;font-size:18px}' +
    '.meta{font-size:13px;color:#475569;line-height:1.5}' +
    '.badge{display:inline-block;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;background:#e2e8f0;color:#1e293b}' +
    '.info-grid{display:flex;justify-content:space-between;gap:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:14px 18px;margin-bottom:20px;font-size:13px}' +
    'table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px}' +
    'th{background:#f1f5f9;color:#334155;font-weight:600;text-transform:uppercase;font-size:11px;letter-spacing:0.03em;padding:10px 8px;border-bottom:2px solid #cbd5e1;text-align:left}' +
    'td{padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}' +
    '.r{text-align:right}' +
    '.sku{font-size:11px;color:#475569}' +
    '.cell-label{display:none}' +
    '.totals-wrap{display:flex;justify-content:flex-end}' +
    '.totals-table{width:320px;max-width:100%;font-size:13px}' +
    '.totals-table td{padding:6px 8px;border-bottom:1px solid #f1f5f9}' +
    '.totals-table .r{white-space:nowrap}' +
    '.totals-table tr.grand td{font-size:16px;font-weight:700;border-top:2px solid #0f172a;border-bottom:none;padding-top:10px}' +
    '.warn-box{margin-top:20px;padding:12px 16px;background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;color:#991b1b;font-size:13px;border-radius:4px}' +
    '.actions{margin-top:24px;padding-top:16px;border-top:1px dashed #cbd5e1;display:flex;gap:12px;justify-content:space-between;align-items:center;font-size:12px;color:#64748b}' +
    '.btn-print{background:#0f172a;color:#fff;border:none;padding:8px 16px;border-radius:5px;cursor:pointer;font-size:13px;font-weight:600}' +
    '@media screen and (max-width:600px){' +
      'body{padding:12px 8px}' +
      '.sheet{padding:14px}' +
      '.hdr{display:grid;gap:12px;padding-bottom:14px;margin-bottom:14px}' +
      '.shop-title{font-size:20px}' +
      '.invoice-ref{text-align:left}' +
      '.info-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:12px}' +
      '.info-grid>div:first-child{grid-column:1/-1}' +
      '.invoice-items,.invoice-items tbody{display:block}' +
      '.invoice-items thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
      '.invoice-items tbody tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:12px;border:1px solid #e2e8f0;border-radius:6px;margin-bottom:8px}' +
      '.invoice-items td{display:block;text-align:left;padding:0;border:0}' +
      '.invoice-items .item-index{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
      '.invoice-items .item-name{grid-column:1/-1;padding-bottom:6px;border-bottom:1px solid #e2e8f0}' +
      '.cell-label{display:block;color:#475569;font-size:11px;font-weight:600;margin-bottom:2px}' +
      '.totals-table{width:100%;margin-bottom:0}' +
      '.actions{display:grid}' +
      '.btn-print{min-height:44px}' +
    '}' +
    '@media print{body{background:#fff;padding:0}.sheet{border:none;box-shadow:none;padding:0}.invoice-items tr,.totals-wrap{break-inside:avoid}.btn-print{display:none}}' +
    '</style></head><body>' +
    '<main class="sheet">' +
    '<div class="hdr">' +
    '<div><h1 class="shop-title">' + esc(config.shop.name) + '</h1>' +
    '<div class="meta">' + esc(config.shop.address) + '<br>Phone: ' + esc(config.shop.phone) + '<br><strong>GSTIN: ' + esc(config.shop.gstin) + '</strong> &middot; State: ' + esc(config.shop.stateCode) + '</div></div>' +
    '<div class="invoice-ref"><span class="badge">Tax Invoice</span>' +
    '<h2>INV-' + invoiceId + '</h2>' +
    '<div class="meta">Date: ' + esc(order.date) + '<br>Status: ' + esc((order.status || 'completed').toUpperCase()) + '</div></div>' +
    '</div>' +
    '<div class="info-grid">' +
    '<div><strong>Billed To:</strong><br>' + esc(order.customer || 'Walk-in Customer') + '</div>' +
    '<div><strong>Payment Mode:</strong><br>' + esc((order.paymentMode || 'cash').toUpperCase()) + '</div>' +
    '<div><strong>Promo Applied:</strong><br>' + (order.coupon ? esc(order.coupon) : 'None') + '</div>' +
    '</div>' +
    '<table class="invoice-items" role="table" aria-label="Invoice line items">' +
    '<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">#</th><th scope="col" role="columnheader">Item Description</th>' +
    '<th scope="col" role="columnheader">HSN</th><th scope="col" role="columnheader" class="r">Qty</th><th scope="col" role="columnheader" class="r">Rate</th>' +
    '<th scope="col" role="columnheader" class="r">GST %</th><th scope="col" role="columnheader" class="r">GST Amt</th><th scope="col" role="columnheader" class="r">Line Gross</th></tr></thead>' +
    '<tbody role="rowgroup">' + rowsHtml + '</tbody></table>' +
    '<div class="totals-wrap"><table class="totals-table">' +
    '<tr><td>Gross Subtotal</td><td class="r">₹' + calc.subtotal.toFixed(2) + '</td></tr>' +
    '<tr><td>CGST + SGST (Total GST)</td><td class="r">₹' + calc.tax.toFixed(2) + '</td></tr>' +
    (calc.discount ? '<tr><td>Coupon Discount (' + esc(order.coupon) + ')</td><td class="r" style="color:#16a34a">-₹' + calc.discount.toFixed(2) + '</td></tr>' : '') +
    '<tr class="grand"><td>Invoice Total</td><td class="r">₹' + calc.total.toFixed(2) + '</td></tr>' +
    '</table></div>' +
    mismatchBanner +
    '<div class="actions">' +
    '<span>Computer generated tax invoice &middot; Subject to Pune Jurisdiction</span>' +
    '<button class="btn-print" type="button" onclick="window.print()">Print Invoice</button>' +
    '</div>' +
    '</main></body></html>';
};
