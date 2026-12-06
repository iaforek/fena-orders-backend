# Fena Orders API (local backend)

A local Express API for the Orders module in the Fena full-stack assessment. It uses Sequelize models over SQLite and loads sample customers and products whenever the server starts.

## Architecture

```mermaid
flowchart TD
    Client["Local client / curl"] -->|"HTTP JSON"| API["Express Orders API"]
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

The API listens at `http://localhost:3001`. On each startup it creates a fresh in-memory SQLite database, synchronises the Sequelize models, and loads `data/customers.json` and `data/products.json`. Restarting the process resets the database and all local orders.

For a compiled run:

```bash
npm run build
npm start
```

Optional: copy `.env.example` to `.env` and adjust the port, expiry window, or VAT rates.

## Sample customers

| Email               | Country and currency | Coupons                    |
| ------------------- | -------------------- | -------------------------- |
| `ana@example.test`  | GB / GBP             | `WELCOME10`, `FURNITURE15` |
| `liam@example.test` | IE / EUR             | `TECH5`                    |
| `mia@example.test`  | GB / GBP             | none                       |

The fixture data is illustrative because the assessment PDF did not include separate customer/product data files. Edit the JSON files to change it.

## API

All routes return JSON. Errors have the form `{ "error": { "code": "...", "message": "..." } }`.

| Method and route                         | Description                                                     |
| ---------------------------------------- | --------------------------------------------------------------- |
| `GET /api/health`                        | Server and database status                                      |
| `GET /api/products`                      | Products, currency price lists, and available stock             |
| `GET /api/demo/customers`                | Seeded customer choices for a local demo UI                     |
| `POST /api/orders`                       | Create an order                                                 |
| `GET /api/orders?email=ana@example.test` | List orders, optionally filtered by customer email              |
| `GET /api/orders/:id`                    | Order detail, payment attempts, refund, and notification status |
| `POST /api/orders/:id/payment-attempts`  | Simulate a payment attempt                                      |
| `POST /api/orders/:id/refunds`           | Request a full refund for a paid order                          |
| `POST /api/simulator/email-failures`     | Make the next N email attempts fail temporarily                 |

Create an order:

```bash
curl -X POST http://localhost:3001/api/orders \
  -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.test","items":[{"productId":"prod-chair-001","quantity":2}],"couponCode":"FURNITURE15"}'
```

The response contains the generated order `id`. Use it for the payment simulation:

```bash
curl -X POST http://localhost:3001/api/orders/ORDER_ID/payment-attempts \
  -H 'Content-Type: application/json' \
  -d '{"outcome":"succeeded"}'
```

Set one simulated email failure before completing payment to see outbox retry behavior:

```bash
curl -X POST http://localhost:3001/api/simulator/email-failures \
  -H 'Content-Type: application/json' \
  -d '{"count":1}'
```

Then inspect the order detail. The notification will first show as retrying and later as delivered. To simulate an unsuccessful payment, pass `{"outcome":"failed"}`; the order stays unpaid and can be retried before expiry.

## Decisions and assumptions

- Money is stored as integer minor units. Product prices exclude VAT; order lines snapshot the product name, unit price, discount, tax, and total at creation time.
- The customer record determines delivery country and currency. The configured VAT rates default to 20% for GB and 23% for IE; they can be overridden with environment variables.
- One customer-owned, non-expired coupon may be applied. Category coupons discount matching order lines only. A coupon that matches no line is rejected.
- Available stock is reserved when possible. Reservations are consumed on successful payment and released when an order expires. A product explicitly allowing out-of-stock sales can be ordered without a reservation.
- Failed payment attempts do not change the order's pending status. An order can be retried until the 10-minute deadline.
- Expiry and email delivery are background pollers. Payment success writes an email outbox record in the same SQL transaction, so the simulated delivery does not block the payment response. Email failures are retried with backoff and retained in the outbox after the retry limit.
- A refund is simulated immediately and covers the full paid amount. The product stock is not automatically restored on refund.
- There is no authentication in this local assessment API. Do not expose it to an untrusted network.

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
```
