# Fena Orders

A local React and Express application for the Orders module in the Fena full-stack assessment. The API uses Sequelize models over SQLite and loads sample customers and products whenever the server starts.

## Architecture

```mermaid
flowchart TD
    Client["React web app / curl"] -->|"HTTP JSON"| API["Express Orders API"]
    API -->|"Sequelize"| DB[("SQLite in memory")]
    Workers["Expiry and email workers"] -->|"Poll and update"| DB
    API -->|"Payment transaction + outbox row"| DB
```

The production shape would replace the in-memory database with shared persistent SQL storage and run expiry and email processing in independent worker processes. The outbox would remain durable, with a queue or worker polling it and a real email provider behind the email worker.

## Requirements

- Node.js 20 or later
- npm

## Start the server

From this directory:

```bash
npm install
npm run dev
```

Open the web app at `http://localhost:5173`. Vite serves React and proxies `/api` requests to the Express API at `http://localhost:3001`. On each startup the API creates a fresh in-memory SQLite database, synchronises the Sequelize models, and loads `data/customers.json`, `data/admin.json`, and `data/products.json`. Restarting the process resets the database and all local orders.

The dev server binds to `0.0.0.0` so you can also open it on a phone connected to the same Wi-Fi: use the laptop's local network IP with port `5173` (for example, `http://192.168.1.20:5173`). The laptop firewall must allow local network connections to that port. The phone's API requests use the same Vite proxy, so port `3001` does not need to be exposed separately.

The customer UI starts with a sign-in screen. After login it includes the product catalogue, basket and coupon entry, order history and detail, payment success/failure simulation, full refund action, expiry countdown, and email retry simulator. Stock is deducted only when a payment succeeds; unpaid orders and failed payment attempts leave stock unchanged. The shop refreshes stock after successful payment. Use **Sign out** to return to login and switch customers. On phones, the basket opens as a bottom sheet and Shop/Orders navigation stays at the bottom of the screen.

The separate administrator UI is at `http://localhost:5173/admin` (or `/admin/login`). It displays all customers and orders, opens order details when an order is selected, and shows product stock at `/admin/products`.

To compile the API and frontend assets:

```bash
npm run build
```

## Run the tests

The tests use Node's built-in test runner. The API integration suite sends HTTP requests directly to the exported Express app with Supertest, and uses the real in-memory SQLite database. It reinitialises and reseeds the database before each integration case, so you do not need to start the development server separately.

From the project root, run all backend tests:

```bash
npm test
```

Run only the small unit suite or only the API integration suite:

```bash
npm run test:unit
npm run test:integration
```

Each command compiles the TypeScript API first. The unit tests check that customer and admin response mappers exclude passwords. The integration tests cover authentication boundaries, customer/admin access, order validation and totals, failed and successful payment stock behaviour, insufficient stock at payment time, and expiry. These are backend tests; the React UI does not yet have a separate component or browser test suite.

`npm start` starts only the compiled Express API; use `npm run dev` for the full interactive local app.

Optional: copy `.env.example` to `.env` and adjust the port, expiry window, or VAT rates.

## Sample customers

| Email | Country and currency | Coupons |
|---|---|---|
| `ana@example.test` / `testpassword1` | GB / GBP | `WELCOME10`, `FURNITURE15` |
| `liam@example.test` / `testpassword2` | IE / EUR | `TECH5` |
| `mia@example.test` / `testpassword3` | GB / GBP | none |

The fixture data is illustrative because the assessment PDF did not include separate customer/product data files. Edit the JSON files to change it.

## API

All routes return JSON. Errors have the form `{ "error": { "code": "...", "message": "..." } }`.

| Method and route | Description |
|---|---|
| `GET /api/health` | Server and database status |
| `GET /api/products` | Products, currency price lists, and available stock |
| `POST /api/auth/login` | Log in with a seeded customer email and password; returns a demo bearer token |
| `GET /api/auth/me` | Return the currently authenticated customer |
| `POST /api/auth/logout` | Invalidate the current demo token |
| `POST /api/orders` | Create an order for the logged-in customer |
| `GET /api/orders` | List only the logged-in customer's orders |
| `GET /api/orders/:id` | View an owned order, payment attempts, refund, and notification status |
| `POST /api/orders/:id/payment-attempts` | Simulate a payment attempt on an owned order |
| `POST /api/orders/:id/refunds` | Request a full refund for an owned, paid order |
| `POST /api/simulator/email-failures` | Make the next N email attempts fail temporarily (authenticated) |
| `POST /api/admin/login` | Log in using the separate account in `data/admin.json` |
| `GET /api/admin/me` | Return the current administrator |
| `POST /api/admin/logout` | Invalidate the administrator's demo token |
| `GET /api/admin/customers` | List all customers (passwords are excluded) |
| `GET /api/admin/orders` | List all orders |
| `GET /api/admin/orders/:id` | View an order and its details |
| `GET /api/admin/products` | List all products and current in-stock counts |

Order endpoints require `Authorization: Bearer <token>`. Get a token by signing in:

```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.test","password":"testpassword1"}'
```

Create an order:

```bash
curl -X POST http://localhost:3001/api/orders \
  -H 'Content-Type: application/json' -H 'Authorization: Bearer TOKEN_FROM_LOGIN' \
  -d '{"email":"ana@example.test","items":[{"productId":"prod-chair-001","quantity":2}],"couponCode":"FURNITURE15"}'
```

The response contains the generated order `id`. Use it for the payment simulation:

```bash
curl -X POST http://localhost:3001/api/orders/ORDER_ID/payment-attempts \
  -H 'Content-Type: application/json' -H 'Authorization: Bearer TOKEN_FROM_LOGIN' \
  -d '{"outcome":"succeeded"}'
```

Set one simulated email failure before completing payment to see outbox retry behavior:

```bash
curl -X POST http://localhost:3001/api/simulator/email-failures \
  -H 'Content-Type: application/json' -H 'Authorization: Bearer TOKEN_FROM_LOGIN' \
  -d '{"count":1}'
```

Then inspect the order detail. The notification will first show as retrying and later as delivered. To simulate an unsuccessful payment, pass `{"outcome":"failed"}`; the order stays unpaid and can be retried before expiry.

## Decisions and assumptions

- Money is stored as integer minor units. Product prices exclude VAT; order lines snapshot the product name, unit price, discount, tax, and total at creation time.
- The customer record determines delivery country and currency. The configured VAT rates default to 20% for GB and 23% for IE; they can be overridden with environment variables.
- One customer-owned, non-expired coupon may be applied. Category coupons discount matching order lines only. A coupon that matches no line is rejected.
- Orders are checked against current stock when created and again when payment succeeds. Stock is decremented only after successful payment; failed or unpaid orders do not change stock. A product explicitly allowing out-of-stock sales can be ordered without available stock.
- Failed payment attempts do not change the order's pending status. An order can be retried until the 10-minute deadline.
- Expiry and email delivery are background pollers. Payment success writes an email outbox record in the same SQL transaction, so the simulated delivery does not block the payment response. Email failures are retried with backoff and retained in the outbox after the retry limit.
- A refund is simulated immediately and covers the full paid amount. The product stock is not automatically restored on refund.
- For this local assessment demo, sample passwords are intentionally stored as plain text in `data/customers.json` and `data/admin.json`, as requested. The demo administrator is `admin@example.test` with password `adminpassword1`. Never use real or reused passwords here. Customer and administrator records and login sessions are separate. Login tokens are held in server memory and are cleared when the API restarts; this is not production authentication. Do not expose the app to an untrusted network.

## Local versus production

This project intentionally runs as one local process. Its `:memory:` database and workers reset when it stops. A production deployment would need shared persistent storage, such as PostgreSQL, separate worker processes or a durable queue/scheduler, authenticated access, operational monitoring, and a real payment and email provider. The API process must remain running for the local expiry timer to execute, but the browser can be closed.

## Project layout

```text
data/          JSON seed fixtures
src/app.ts     Express routes and error handling
src/models.ts  Sequelize models and associations
src/orderService.ts  order, payment, stock, refund, and expiry rules
src/workers.ts background expiry and email-outbox workers
src/server.ts startup and graceful shutdown
client/        React app, sign-in screen, responsive styles, and Vite configuration
```
