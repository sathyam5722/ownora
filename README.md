# OWNORA — Own smarter. Spend better. Live simpler.

**OWN + ORA** (Ownership · Responsibility · Awareness) — one full-stack platform that combines the functionality of
OneDios (warranty), Servify (service & protection), Cashify (sell / buy refurbished), EcoXchange (digital product passport +
e-waste recycling) and QR Angadi (QR tags / lost-and-found), following the *Ownmigo Product & Technology Blueprint*.

* **Backend:** Node 20+, Express 5, **MongoDB** (Mongoose), JWT access + rotating refresh sessions, Zod validation, RBAC.
* **Frontend:** dependency-free ES-module SPA (hash router) served by the same server; installable **PWA**.
* **Mobile path:** everything is a versioned REST API (`/api/v1`) → React Native / Flutter / Capacitor can reuse it unchanged.

## Run it

```bash
cp .env.example .env            # set JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up -d mongo      # or use any MongoDB 6/7 (Atlas works) and set MONGO_URI
npm install
npm run seed                    # 25 categories · 59 brands · 529 models · refurbished stock · plans · hubs · articles
npm start                       # http://localhost:4000
```
One-command alternative: `docker compose up --build` (starts MongoDB, seeds, serves on :4000).

Admin: sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` → **Admin panel** (sidebar link in the dashboard, or `#/admin`).
**Change the default admin password before deploying.**

## What is built

| Area | Public | Signed-in | Admin |
|---|---|---|---|
| Catalogue (all brands) | Browse, filter, search, brand pages, detail, similar, refurb availability | Add to my products | CRUD, CSV import/export, activate/hide |
| Warranty (OneDios) | Plans, calculator, claim letter | Register products, reminders (30/7/1 day), claims, extended plans | Claims queue, plan CRUD |
| Service (Servify) | Book repair (pickup / walk-in / on-site), centres | Track timeline, approve estimate, cancel | Request queue, estimates, status → notifies customer |
| Sell (Cashify) | Instant explainable quote | Request pickup + UPI payout | Verify, final amount, mark paid; edit pricing rules live |
| Buy refurbished | Store, grades, cart | Checkout (COD / UPI on delivery), orders | Listing CRUD, stock, order status |
| Recycle (EcoXchange) | Info, estimator | Pickups, Eco Credits, certificate | Weigh/process → credits awarded |
| QR passport (QR Angadi) | Scan page (camera / photo / manual ID), minimal public view, finder message | Private vault, tag replace/revoke, lost mode, transfers | — |
| Business | Landing, pricing | Workspace: asset register, CSV, custody, retailer handover, tag batches, team roles | Users, audit log |
| Smart tools | Warranty calc · repair-vs-replace · cost of ownership · claim letter · checklists | | |
| Privacy | Privacy/Terms | Data export, account deletion, session list | Audit log |

Security: bcrypt, 30-min access tokens + rotating refresh tokens (revocable sessions), per-route rate limits, strict CSP, private
document storage (magic-byte checks, authenticated download, never cached), opaque random public IDs, IDOR-safe 404s,
atomic single-winner transfers, atomic stock decrement, honeypot + rate-limited public forms, audit logging.

## Project layout
```
src/            server (app.js, routes/, models/, utils/domain.js = pricing/warranty logic, jobs/, seed/)
public/         SPA (index.html, css/, js/app.js, js/pages/*, sw.js, manifest)
tests/          domain + smoke (offline) · api.integration (needs MongoDB)
```

## Tests
```bash
npm test                         # offline: domain logic + HTTP smoke tests (no DB)
MONGO_URI_TEST=mongodb://127.0.0.1:27017/ownora_test npm run test:integration   # drops that DB!
```

## Turning it into Android / iOS apps
1. **Fastest:** wrap with Capacitor (`capacitor.config.json` included):
   `npm i @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios && npx cap add android && npx cap add ios`.
   Set `window.OWNORA_API = 'https://your-domain'` (e.g. in `public/js/theme-init.js`) so the app calls your server. Add the Capacitor Camera/Push plugins for native scanning and notifications.
2. **Native quality (blueprint plan):** React Native / Expo using the same `/api/v1` endpoints, JWT + refresh tokens, and the same Zod rules.

## Honest notes / not included
* **Payments:** orders are COD / UPI-on-delivery. Plug Razorpay (web) / Play Billing where `POST /orders` and plan purchases are handled.
* **Email/SMS/push delivery:** notifications are in-app; password-reset links are logged server-side (dev mode also returns the token). Add an SMTP/FCM provider in `utils/services.js`.
* **Catalogue prices** are indicative launch MRPs entered as seed data — review/update them in the Admin panel. "Partner service hubs" are sample data.
* **Brand trademarks:** names are used descriptively; no logos are bundled. OWNORA claims no affiliation, certification or patent.
* Legal pages are summaries and must be reviewed by counsel (DPDP Act, consumer, e-commerce, GST) before launch.

## Run on Replit
1. Upload this folder (or the `ownora-replit.zip` built alongside it) via **Create Repl → Import → Upload/Zip**, or push it to GitHub and import the repo.
2. In **Tools → Secrets** add: `MONGO_URI` (Atlas `mongodb+srv://…` string), `JWT_SECRET` (long random string), `PUBLIC_URL` (your `https://<repl>.replit.app` URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
3. MongoDB Atlas → **Network Access**: Replit has no fixed outbound IP, so allow `0.0.0.0/0` (the DB user's strong password still protects it).
4. Press **Run** (dev preview) or **Deploy → Autoscale** for a public URL. The catalogue is already seeded in Atlas; run `npm run seed` in the Replit Shell only if you use a new database.
