# 🤝 Vel Agencies — Developer Handover & Operations Guide

This document is the developer handover guide for the **Vel Agencies** Diwali Crackers & Fireworks E-Commerce Web Platform.

For production deployment steps, see the dedicated guides:
- [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md) — Current Hostinger frontend, backend, DNS, SSL, and verification instructions
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)
- [NETLIFY_SETUP.md](NETLIFY_SETUP.md)
- [HOSTINGER_BACKEND_SETUP.md](HOSTINGER_BACKEND_SETUP.md)
- [DOMAIN_DNS_SETUP.md](DOMAIN_DNS_SETUP.md)
- [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md)
- [PRODUCTION_TESTING.md](PRODUCTION_TESTING.md)
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md)

---

## 1. Project Overview & URLs

### Production URLs
- **Public Storefront:** `https://velagencies.in` (`https://www.velagencies.in`)
- **Admin Dashboard:** `https://velagencies.in/admin/`
- **Backend API:** `https://api.velagencies.in` (`GET /api/health`)
- **GitHub Repository:** `https://github.com/gkcreations-2024/velagencies.git` (Branch: `main`)

### Local Development URLs
- **Local Storefront:** `http://localhost:3456/`
- **Local Admin Dashboard:** `http://localhost:3456/admin/`

---

## 2. Business Profile & Service Integrations

### A. Business Profile & Contact
- **Brand Name:** M/s. VEL AGENCIES
- **Shop Address:** `No.41, Parameswara Building, Bagalur Road, HOSUR - 635 109.`
- **Google Maps Coordinates:** `12°44'14.5"N 77°49'49.1"E` (`12.737351, 77.830307`)
- **Primary Mobile / WhatsApp:** `+91 9443430634` (`https://wa.me/919443430634`)
- **Email:** `hsr.velagencies@gmail.com`

### B. MongoDB Atlas (Primary Data Store)
- **Database Name:** `firecrackers_ecommerce`
- **Collections:** `orders`, `compliance_products`, `product_audit_logs`, `categories`, `cracker_types`, `settings`, `compliance_documents`, `media_uploads`, `enquiries`, `newsletter`, `admin_users`
- **Configuration:** Set `MONGODB_URI` in local `.env` or Hostinger hPanel Environment Variables (never commit secrets or expose them in frontend JS).

### C. Cloudinary (Image Hosting — Optional Server-Signed Uploads)
- **Cloud Name:** `tci2igsn` (public thumbnail configuration in `frontend/js/cloudinary-config.js` & `frontend/admin/js/cloudinary-config.js`)
- **API Key & Secret:** Configured strictly on the backend (`CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in `.env` / Hostinger Environment Variables). When unset, admin image uploads automatically store securely in MongoDB `media_uploads` and serve via `/api/media/:id`.

### D. Firebase Authentication (Admin Login Only)
- **Project ID:** `velagencies-ffdf4`
- **Auth Domain:** `velagencies-ffdf4.firebaseapp.com`
- **Web Config File:** `frontend/admin/js/firebase-config.js` (public client config; admin authorization enforced server-side via JWT verification + optional `ADMIN_EMAILS`).
- **Authorized Domains:** Ensure `velagencies.in`, `www.velagencies.in`, and `localhost` are enabled under **Firebase Console → Authentication → Settings → Authorized domains**.

---

## 3. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend UI** | HTML5, CSS3, Vanilla JS | Storefront SPA (`frontend/`), cart drawer, checkout, compliance pages |
| **PDF Generation** | jsPDF (`2.5.1`) + AutoTable (`3.8.2`) | ISO A4 customer invoices in Admin Panel |
| **Backend** | Node.js + Express.js (`express`, `cors`) | REST API, validation, compliance checks, security headers, CORS |
| **Database** | MongoDB Atlas (`mongodb` driver) | All persistent storefront and admin data |
| **Admin Auth** | Firebase Authentication | Admin login + server-side Bearer ID token verification |
| **Frontend Host** | Hostinger static website | Publish the contents of `frontend/` into `public_html/` |
| **Backend Host** | Hostinger Node.js Web App | Persistent Express API on `api.velagencies.in` |

---

## 4. Running Locally

```bash
git clone https://github.com/gkcreations-2024/velagencies.git
cd velagencies
npm install
cp .env.example .env
# Edit .env with your MONGODB_URI and local settings
npm start
```

Verify with the built-in test suite:
```bash
npm test
```

---

## 5. Admin Panel Workflows (`https://velagencies.in/admin/`)

1. **Orders:** View MongoDB Atlas orders, update status (`Pending` → `Confirmed` → `Dispatched` → `Delivered` → `Cancelled`), update payment status, generate/download A4 PDF invoices, and share via WhatsApp.
2. **Product Compliance & Products:** Add/edit crackers, upload images (Cloudinary or MongoDB fallback), manage pack sizes, manufacturer details, safety instructions, usage warnings, approve/reject products, and inspect the compliance audit trail.
3. **Licence & Policies:** Upload and verify the PESO licence document and edit storewide compliance notices, privacy, terms, safety guide, and refund sections (with automatic policy version increments).
4. **Delivery & Tax:** Configure permitted/restricted states, districts, and pincodes, shipping rates, free-shipping thresholds, and tax configuration.
5. **Categories, Cracker Types & Offers:** Manage categories, packing types, and the storewide festive discount banner/percentage.
6. **Enquiries & Newsletter:** View and manage product enquiries, contact form submissions, cart order summaries, and newsletter subscribers stored in MongoDB Atlas.

---

## 6. Deployment Workflow

1. Edit files directly inside `frontend/` and `server.js` (Hostinger publishes the contents of `frontend/` into `public_html/` and runs `server.js` as the API app).
2. Run `npm test` locally before committing.
3. Commit and push to GitHub `main` (`https://github.com/gkcreations-2024/velagencies.git`):
   - Hostinger deploys frontend contents to `public_html/`.
   - Hostinger installs backend dependencies and restarts the Node.js app.
