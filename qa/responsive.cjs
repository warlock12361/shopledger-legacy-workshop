const assert = require('node:assert/strict');
const {chromium, firefox, webkit} = require('playwright-core');
const {start} = require('./fixture');

const browsers = {
  edge: () => chromium.launch({channel:'msedge'}),
  chrome: () => chromium.launch({channel:'chrome'}),
  chromium: () => chromium.launch(),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch()
};
const widths = [320, 360, 390, 768, 900, 1440];

async function assertNoPageOverflow(page, label) {
  const {content, viewport} = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth
  }));
  assert.ok(content <= viewport + 1, `${label} is ${content - viewport}px wider than the screen`);
}

async function assertInsideViewport(element, label) {
  await element.scrollIntoViewIfNeeded();
  const contained = await element.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1;
  });
  assert.ok(contained, `${label} extends outside the screen`);
}

async function assertFullOrderId(link, orderId) {
  await link.scrollIntoViewIfNeeded();
  const result = await link.evaluate((node, text) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const fragment = walker.currentNode;
      const start = fragment.textContent.indexOf(text);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(fragment, start);
      range.setEnd(fragment, start + text.length);
      const rects = Array.from(range.getClientRects());
      if (rects.length !== 1 || rects[0].width === 0) return 'wraps or is hidden';

      let left = 0;
      let right = document.documentElement.clientWidth;
      for (let parent = node; parent; parent = parent.parentElement) {
        if (!['auto', 'hidden', 'scroll', 'clip'].includes(getComputedStyle(parent).overflowX)) continue;
        const boundary = parent.getBoundingClientRect();
        left = Math.max(left, boundary.left + parent.clientLeft);
        right = Math.min(right, boundary.left + parent.clientLeft + parent.clientWidth);
      }
      return rects[0].left >= left - 1 && rects[0].right <= right + 1 ? 'readable' : 'clipped';
    }
    return 'missing';
  }, '#' + orderId);
  assert.equal(result, 'readable', `Reconciliation order #${orderId} ${result}`);
}

async function verifyScrollableTables(view) {
  let checked = 0;
  for (const wrapper of await view.locator('.table-wrap').all()) {
    const overflows = await wrapper.evaluate(node => node.scrollWidth > node.clientWidth + 1);
    if (!overflows) continue;
    checked += 1;
    const name = await wrapper.getAttribute('aria-label') || await wrapper.getAttribute('aria-labelledby');
    assert.ok(name, 'An overflowing table needs a named scroll region');
    const region = await wrapper.elementHandle();
    await wrapper.page().waitForFunction(node => node.tabIndex === 0, region, {timeout:3000});
    await wrapper.focus();
    await wrapper.evaluate(node => { node.scrollLeft = 0; });
    await wrapper.press('ArrowRight');
    await wrapper.page().waitForFunction(node => node.scrollLeft > 0, region, {timeout:3000});
    await wrapper.evaluate(node => { node.scrollLeft = 0; });
  }
  return checked;
}

async function verifyViewport(browser, url, width, orderId) {
  const touch = width < 500;
  const context = await browser.newContext({viewport:{width, height:900}, hasTouch:touch});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const activate = locator => touch ? locator.tap() : locator.click();
  try {
    await page.goto(url);
    const quantity = page.locator('#qty-1');
    await quantity.waitFor();
    await assertNoPageOverflow(page, 'Product register');
    if (touch) await assertInsideViewport(quantity, 'Catalog quantity control');
    await activate(page.getByRole('button', {name:'Increase QA Rice'}));
    assert.equal(await quantity.inputValue(), '1');
    if (touch) await activate(page.getByRole('link', {name:/go to bill/i}));
    const place = page.getByRole('button', {name:'Place order'});
    await assertInsideViewport(place, 'Checkout button');
    assert.equal(await page.getByRole('spinbutton', {name:'Bill quantity for QA Rice'}).inputValue(), '1');
    if (touch) await activate(page.getByRole('link', {name:'Back to products'}));
    let scrollable = await verifyScrollableTables(page.locator('#view-new'));

    await activate(page.locator('#tab-orders'));
    const order = page.locator('#orders tbody tr').filter({hasText:'#' + orderId});
    await order.waitFor();
    await assertNoPageOverflow(page, 'Order history');
    if (touch) await assertInsideViewport(order.locator('a[href$="/invoice"]'), 'Order history invoice');
    await assertInsideViewport(page.locator('#btn-filter-orders'), 'Order filters');
    scrollable += await verifyScrollableTables(page.locator('#view-orders'));

    await activate(page.locator('#tab-khata'));
    await page.locator('#customers-table tbody tr').filter({hasText:'QA Customer'}).waitFor();
    await assertNoPageOverflow(page, 'Khata');
    await assertInsideViewport(page.locator('#btn-record-settlement'), 'Record payment button');
    if (touch) await assertInsideViewport(page.locator('#customers-table tbody button').first(), 'Customer settlement action');
    scrollable += await verifyScrollableTables(page.locator('#view-khata'));

    await activate(page.locator('#tab-audit'));
    const invoiceLink = page.locator('#recon-table tbody a[href="/orders/' + orderId + '/invoice"]');
    await invoiceLink.waitFor();
    await page.locator('#inventory-audit-table tbody tr').filter({hasText:'QA Rice'}).waitFor();
    await assertNoPageOverflow(page, 'Invoice reconciliation and inventory audit');
    await assertFullOrderId(invoiceLink, orderId);
    const disclosure = invoiceLink.locator('xpath=ancestor::tr').locator('details').first();
    await activate(disclosure.locator('summary'));
    assert.ok(await disclosure.evaluate(node => node.open), 'Reconciliation line figures must be expandable');
    scrollable += await verifyScrollableTables(page.locator('#view-audit'));

    if (width === 900) {
      // A narrow host column exercises the keyboard fallback even when fixture content fits.
      const narrowColumn = await page.addStyleTag({content:'#view-audit .table-wrap { max-width: 12rem; }'});
      const checked = await verifyScrollableTables(page.locator('#view-audit'));
      assert.ok(checked > 0, 'The narrow-column fixture should exercise overflowing tables');
      scrollable += checked;
      await narrowColumn.evaluate(style => style.remove());
    }

    const [invoice] = await Promise.all([page.waitForEvent('popup'), activate(invoiceLink)]);
    await invoice.getByRole('button', {name:'Print Invoice'}).waitFor();
    assert.match(await invoice.title(), new RegExp('Invoice #' + orderId));
    await assertNoPageOverflow(invoice, 'Printable invoice');
    await assertInsideViewport(invoice.getByRole('button', {name:'Print Invoice'}), 'Print invoice button');
    assert.deepEqual(errors, []);
    return scrollable;
  } finally {
    await context.close();
  }
}

async function run() {
  const requested = process.env.SHOPLEDGER_BROWSERS || 'edge,chrome';
  const names = requested.split(',').map(name => name.trim()).filter(Boolean);
  assert.ok(names.length > 0 && names.every(name => Object.hasOwn(browsers, name)), 'Use SHOPLEDGER_BROWSERS=edge,chrome,chromium,firefox,webkit');
  const shop = await start();
  try {
    const response = await fetch(shop.url + '/api/orders', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({items:[{id:1,qty:1}], customerId:1})
    });
    assert.equal(response.status, 201);
    const {id} = await response.json();
    for (const name of names) {
      const browser = await browsers[name]();
      try {
        for (const width of widths) {
          const scrollable = await verifyViewport(browser, shop.url, width, id).catch(error => {
            if (process.env.GITHUB_ACTIONS === 'true') {
              const message = error.message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
              console.error('::error::' + name + ' ' + width + 'px: ' + message);
            }
            throw error;
          });
          console.log(`${name} ${width}px: POS, history, Khata, reconciliation, inventory and invoice passed (${scrollable} keyboard-scrollable tables)`);
        }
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
