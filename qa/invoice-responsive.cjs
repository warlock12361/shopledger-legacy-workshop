const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { start } = require('./fixture');

async function verifyInvoice(browser, invoiceUrl, orderId, width) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    isMobile: width < 600,
    hasTouch: width < 600
  });
  try {
    await page.goto(invoiceUrl);
    assert.equal(await page.locator('h2').innerText(), 'INV-' + orderId);
    assert.equal(await page.locator('.grand .r').innerText(), '₹1417.50');
    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      page: document.documentElement.scrollWidth,
      lineItems: document.querySelector('table').getBoundingClientRect().right,
      totals: document.querySelector('.totals-table').getBoundingClientRect().right
    }));
    assert.equal(layout.viewport, width, 'Invoice uses the device viewport');
    assert.ok(layout.page <= width + 1, 'Invoice fits the viewport');
    assert.ok(layout.lineItems <= width && layout.totals <= width, 'Items and totals are fully visible');
    assert.equal(await page.locator('.invoice-items tbody tr').count(), 2);
    assert.equal(await page.locator('.invoice-items thead').evaluate(header => getComputedStyle(header).position),
      width < 600 ? 'absolute' : 'static');
    if (width < 600) {
      assert.ok(await page.locator('.cell-label').filter({hasText:'Line gross'}).first().isVisible(),
        'Line items keep their labels on small screens');
    }
    await page.emulateMedia({ media: 'print' });
    assert.ok(await page.getByRole('button', {name:'Print invoice'}).isHidden());
    assert.equal(await page.locator('.invoice-items thead').evaluate(header => getComputedStyle(header).position), 'static');
  } finally {
    await page.close();
  }
}

async function run() {
  const shop = await start();
  try {
    const response = await fetch(shop.url + '/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ id: 1, qty: 2 }, { id: 1, qty: 1 }],
        customer: 'QA Mobile Invoice Customer with a Longer Trading Name',
        coupon: 'SAVE10'
      })
    });
    assert.equal(response.status, 201);
    const order = await response.json();
    const invoiceUrl = shop.url + '/orders/' + order.id + '/invoice';

    const channels = process.argv.slice(2);
    for (const channel of channels.length ? channels : ['msedge']) {
      const browser = await chromium.launch({ channel });
      try {
        for (const width of [320, 390, 768, 1440]) {
          await verifyInvoice(browser, invoiceUrl, order.id, width);
        }
        console.log(channel + ': invoice fits 320, 390, 768 and 1440 px with print layout preserved');
      } finally {
        await browser.close();
      }
    }
  } finally {
    await shop.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
