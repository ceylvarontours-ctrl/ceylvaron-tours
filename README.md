# CEYLVARON TOURS — booking enquiry MVP

A runnable first version with:
- Responsive public tourism website
- Tour enquiry form (saves enquiries to SQLite)
- Password-protected admin dashboard
- Enquiry status updates (New / Contacted / Quoted / Confirmed / Closed)
- No fabricated package prices; customers request a quotation
- Accommodation clearly excluded from the tour service

## Run locally
1. Install Node.js 20 or newer.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set a long random `SESSION_SECRET`, and change `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
5. Run `npm start`.
6. Open `http://localhost:3000`.
7. Admin: `http://localhost:3000/admin`

## Before public launch
- Replace the placeholder contact email and all sample copy/photos.
- Confirm legal entity, Sri Lanka tourism licensing/registration, taxes, insurance, supplier contracts and consumer terms with qualified local professionals.
- Confirm what business activity is allowed under the owner's Japanese residence status before operating from Japan.
- Set a production-grade session secret, HTTPS, backups and hosting.
- Configure transactional email (not included in this MVP); until then, admin must check the dashboard.
- Payments are intentionally not enabled. First confirm supplier costs and booking/refund terms, then add a compliant payment provider.
- This app accepts enquiries, not instant reservations. A booking is confirmed only after manual supplier availability and quote confirmation.

## Deployment
Deploy to a Node.js host that supports persistent disk storage. SQLite needs a persistent volume for `data/ceylvaron.db`; do not use an ephemeral filesystem. Set environment variables from `.env.example`. Use HTTPS.
