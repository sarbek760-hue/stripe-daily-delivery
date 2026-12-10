# Stripe Daily Delivery Service

Automated Node.js + PostgreSQL service for creating Stripe Checkout orders, processing webhook lifecycle events (`payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`), and running scheduled or manual daily deliveries.

## Quick Start

1. Create a PostgreSQL database and apply `schema.sql`.
2. Copy `.env.example` to `.env` and fill in your environment variables.
3. Install dependencies and start the server:

```bash
npm install
npm start
```

4. Open `/dashboard` to create orders, generate Stripe Checkout links, inspect runs, and trigger due deliveries.
