# ShopLedger workshop submission

ShopLedger runs a wholesale and retail counter with GST billing, physical stock, wholesale reservations, and customer credit accounts. This submission addresses all three workshop tickets.

## Run locally

Use Node.js 22 or newer. Run `npm install`, then `npm start`, and open http://localhost:3000. Placing orders and recording payments in this instance update the tracked shop database.

## Demo the counter

1. Open **New order** and search for `DRY-001`. The seed has one sellable jar. Set quantity to two to see the shortage, then use **Current bill** to reduce it to one.
2. Clear the bill, then open **Order History**. View the printable invoice for **#1002** and confirm ₹963.90 total and ₹45.90 GST.
3. Open **Inventory & GST Audit**. All eight seeded invoices reconcile. The catalog and audit distinguish physical, reserved, and sellable units.

This demo can be completed without writing to the seed. For a full sale, cancellation, and Khata settlement with disposable data, run the browser workflow below.

The total updates before checkout becomes available. When another sale consumes stock, the cashier can refresh availability and repair the current bill. **Retry checkout** recovers an interrupted sale using the original checkout ID, including after a tab reload. The server records the checkout ID with the order and replaces the JSON database in one save.

![ShopLedger showing a stock shortage in the current bill](docs/checkout-preview.png)

## Review the fixes

| Ticket | What to inspect | Expected result |
| --- | --- | --- |
| Invoice reconciliation | Open Inventory & GST Audit, then view the invoice for order #1002 in Order History. | All eight seeded orders reconcile. Invoice #1002 totals ₹963.90, including ₹45.90 GST. The invoice uses checkout’s line-level pricing calculation. |
| Stock and cancellation | Run the last-unit, oversell, and cancellation tests. | A product with four physical units and three reserved can sell one unit. Cancelling restores physical stock once. |
| History and Khata | Run the date-range and settlement tests. | History sorts across year boundaries and includes both date endpoints. A ₹500 payment against ₹1,232.01 leaves ₹732.01. |

The interface groups revenue with order history, credit balances with customer accounts, and stock counts with inventory. A mobile shortcut connects the product register to the current bill. Checkout also rejects non-positive and fractional quantities.

## Verify

Run `npm test` for the unit and HTTP integration suite. The tests use in-memory inputs or a temporary app copy with a synthetic database. The HTTP suite exercises checkout, cancellation, settlement, invoices, reporting, and rejection paths.

The optional browser workflow uses Microsoft Edge and Playwright Core. With Edge installed, run these commands from the repository in PowerShell:

```powershell
$qaTools = Join-Path ([System.IO.Path]::GetTempPath()) 'shopledger-browser-tools'
npm install --prefix $qaTools playwright-core@1.65.1
$env:NODE_PATH = Join-Path $qaTools 'node_modules'
node qa/browser.cjs
```

The browser suite completes a discounted credit sale, checks its invoice, cancels it, and records a settlement in a disposable shop at 1440px and 390px widths. It also simulates a lost pricing response, a lost checkout response, and a competing sale.

With the same Playwright setup, run `node qa/responsive.cjs` for the screen and navigation checks at 320–1440px. It uses locally installed Edge and Chrome by default. Set `SHOPLEDGER_BROWSERS` to a comma-separated list to include installed Playwright browsers such as `firefox` and `webkit`.

The workshop app runs on the local machine with one Node.js process and a JSON database.

![ShopLedger architecture and order flow](docs/architecture.svg)
