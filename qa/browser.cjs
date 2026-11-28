const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const {start} = require('./fixture');

async function verifyInterruptedCheckout(browser, shop) {
  shop.reset();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const pricingUrl = '**/api/pricing/preview';
    await page.route(pricingUrl, route => route.abort(), {times:1});
    await page.goto(shop.url);
    await page.getByRole('button', {name:'Increase QA Rice'}).click();
    const place = page.locator('#place');
    await page.getByRole('button', {name:'Refresh total'}).waitFor();
    assert.ok(await place.isDisabled());
    assert.equal(await page.locator('#preview-total').innerText(), '—');
    await page.getByRole('button', {name:'Refresh total'}).click();
    await page.waitForFunction(() => !document.getElementById('place').disabled);
    assert.ok(await page.getByRole('button', {name:'Refresh total'}).isHidden());

    // The server records the first sale, but the browser never receives its response.
    await page.route('**/api/orders', async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      await route.abort();
    }, {times:1});
    await place.click();
    await page.getByRole('button', {name:'Retry checkout'}).waitFor();
    assert.equal(shop.snapshot().orders.length, 1);
    assert.ok(await page.locator('#qty-1').isDisabled());
    await page.reload();
    await page.getByRole('button', {name:'Retry checkout'}).click();
    await page.locator('#msg.ok a').waitFor();
    assert.equal(shop.snapshot().orders.length, 1);
    assert.equal(shop.snapshot().products[0].stock, 9);

    // A second terminal consumes the rest of the sellable stock before checkout.
    await page.waitForFunction(() => document.querySelector('#products .stock-pill')?.textContent.includes('7 Available'));
    await page.getByRole('button', {name:'Increase QA Rice'}).click();
    const competingSale = await context.request.post(shop.url + '/api/orders', {
      data:{items:[{id:1,qty:7}]}
    });
    assert.equal(competingSale.status(), 201);
    await page.route('**/api/products', route => route.abort(), {times:1});
    await place.click();
    await page.getByText('Stock unavailable. Refresh stock before checking out.').waitFor();
    assert.ok(await place.isDisabled());
    await page.getByRole('button', {name:'Refresh stock'}).click();
    await page.locator('#cart-items-list small').getByText(/Only 0 available/).waitFor();
    assert.equal(await page.locator('#qty-1').inputValue(), '1');
    assert.ok(await place.isDisabled());
    assert.equal(shop.snapshot().orders.length, 2);
    console.log('Preview recovery, checkout recovery after reload, and competing stock changes passed');
  } finally {
    await context.close();
  }
}

async function run() {
  const shop = await start();
  let browser;
  try {
    browser = await chromium.launch({channel:'msedge'});
    for (const width of [1440,390]) {
      shop.reset();
      const context = await browser.newContext({viewport:{width,height:900}});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('dialog',dialog=>dialog.accept());
      await page.goto(shop.url);
      await page.locator('#qty-1').waitFor();
      await page.locator('#place').click();
      await page.locator('#msg.err').waitFor();
      await page.locator('#pos-search').fill('absent');
      assert.match(await page.locator('#products tbody').innerText(),/No products/);
      await page.locator('#pos-search').fill('QA-001');
      await page.locator('[data-cat="Dairy & Ghee"]').click();
      assert.match(await page.locator('#products tbody').innerText(),/No products/);
      await page.locator('[data-cat="all"]').click();
      await page.locator('#products .qty-btn').last().click();
      const billQty = page.getByRole('spinbutton', {name:'Bill quantity for QA Rice'});
      await billQty.fill('9');
      await billQty.press('Enter');
      assert.ok(await page.locator('#place').isDisabled());
      assert.match(await page.locator('#cart-items-list').innerText(), /Only 8 available/);
      await billQty.fill('8');
      await billQty.press('Enter');
      await page.waitForFunction(() => !document.getElementById('place').disabled);
      assert.ok(await page.locator('#place').isEnabled());
      assert.equal(await page.locator('#qty-1').inputValue(),'8');
      await page.getByRole('button', {name:'Remove QA Rice'}).click();
      assert.equal(await page.locator('#qty-1').inputValue(),'0');
      await page.locator('#products .qty-btn').last().click();
      await page.locator('#clear-cart').click();
      assert.equal(await page.locator('#qty-1').inputValue(),'0');
      await page.locator('#products .qty-btn').last().click();
      if(width===390) {
        await page.locator('.bill-shortcut').click();
        await page.getByRole('link', {name:'Back to products'}).click();
        assert.equal(await page.evaluate(() => document.activeElement.id), 'product-register');
        await page.locator('.bill-shortcut').click();
      }
      await page.locator('[data-code="SAVE10"]').click();
      await page.waitForFunction(()=>document.querySelector('#preview-total').textContent.includes('472.50'));
      await page.locator('#customer-select').selectOption('1');
      await page.locator('#payment-mode').selectOption('khata');
      await page.locator('#order-status').selectOption('pending');
      await page.locator('#place').click();
      await page.locator('#msg.ok a').waitFor();
      const invoice = await page.context().newPage();
      await invoice.goto(new URL(await page.locator('#msg.ok a').getAttribute('href'),shop.url).href);
      assert.match(await invoice.locator('body').innerText(),/472\.50/);
      await invoice.close();
      await page.locator('#tab-orders').click();
      await page.locator('#orders-search').fill('absent');
      await page.locator('#btn-filter-orders').click();
      await page.waitForFunction(()=>!document.querySelector('#orders tbody').textContent.includes('1001'));
      await page.locator('#btn-reset-orders').click();
      await page.locator('#orders button').first().click();
      await page.waitForFunction(()=>document.querySelector('#orders tbody').textContent.toLowerCase().includes('cancelled'));
      await page.locator('#tab-khata').click();
      await page.locator('#settle-customer').selectOption('1');
      await page.locator('#settle-amount').fill('25.50');
      await page.locator('#btn-record-settlement').click();
      await page.locator('#khata-msg.ok').waitFor();
      assert.match(await page.locator('#khata-msg').innerText(),/74\.50/);
      await page.locator('#recon-alert-btn').click();
      await page.locator('#inventory-audit-table tbody tr').first().waitFor();
      assert.equal(shop.snapshot().products[0].stock,10);
      assert.equal(shop.snapshot().orders.length,1);
      assert.deepEqual(errors,[]);
      console.log(width+'px: catalog, empty cart, clear, coupon, checkout, invoice, history, cancellation, settlement and audit passed');
      await context.close();
    }
    await verifyInterruptedCheckout(browser, shop);
  } finally { if(browser) await browser.close(); await shop.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
