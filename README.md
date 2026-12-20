# velagencies

Welcome! This is the official website, Express.js REST API, and Admin Management System for **Vel Agencies**, a licensed firecrackers store in Hosur, Tamil Nadu.

> **Deployment & Handover Docs:**
> - [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md) — Current Hostinger frontend + Node.js backend deployment workflow
> - [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) — Production deployment overview
> - [NETLIFY_SETUP.md](NETLIFY_SETUP.md) — Optional alternative: connecting GitHub `main` to Netlify (`publish = "frontend"`)
> - [HOSTINGER_BACKEND_SETUP.md](HOSTINGER_BACKEND_SETUP.md) — Deploying `server.js` (Express.js) to Hostinger Node.js Web App
> - [DOMAIN_DNS_SETUP.md](DOMAIN_DNS_SETUP.md) — Hostinger DNS records for `velagencies.in`, `www.velagencies.in`, and `api.velagencies.in`
> - [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) — Complete server environment variable reference (no secrets committed)
> - [PRODUCTION_TESTING.md](PRODUCTION_TESTING.md) — Post-deploy verification checklist
> - [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — Common CORS, DNS, MongoDB Atlas, and Firebase fixes
> - [SETUP_GUIDE.md](SETUP_GUIDE.md) — Developer handover & operational guide

---

## Architecture Overview

- **GitHub Repository:** `https://github.com/gkcreations-2024/velagencies.git` (`main` branch)
- **Frontend Hosting (Hostinger):** Publishes the contents of `frontend/` into `public_html/` → `https://velagencies.in` and `https://www.velagencies.in`
- **Backend Hosting (Hostinger Node.js Web App):** Runs `server.js` (Node.js + Express.js) → `https://api.velagencies.in`
- **Database (MongoDB Atlas):** Stores verified products, orders, categories, cracker types, global offer %, PESO licence details/documents, compliance policies, delivery & tax config, enquiries, newsletter subscribers, uploaded media, audit logs, and admin login logs
- **Admin Auth (Firebase Authentication):** Protects `/admin/` and `/api/admin/*` endpoints using verified Firebase ID tokens

```text
GitHub (gkcreations-2024/velagencies, main)
   ├──► Hostinger static website (frontend/ contents → public_html/)
   │       ├── https://velagencies.in
   │       ├── https://www.velagencies.in
   │       └── https://velagencies.in/admin/
   │               │
   │               ▼  HTTPS REST API + CORS
   └──► Hostinger Node.js Web App (server.js / Express.js)
           └── https://api.velagencies.in/api/*
                   │
                   └──► MongoDB Atlas (firecrackers_ecommerce)
```

---

## Prerequisites

- **Node.js `20.19+` or `22.x LTS`** (required by `mongodb@^7.9.0` and `express@^5.3.0`)
- **npm**
- **MongoDB Atlas** cluster URI (or local MongoDB for offline dev)
- **Git**

---

## Local Development Setup

### 1. Clone & Install
```bash
git clone https://github.com/gkcreations-2024/velagencies.git
cd velagencies
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (gitignored — never commit `.env`):
```bash
cp .env.example .env
```
Fill in at minimum:
- `NODE_ENV=development`
- `PORT=3456`
- `MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net`
- `MONGODB_DB=firecrackers_ecommerce`
- `FRONTEND_URL=http://localhost:3456`
- `CORS_ORIGINS=http://localhost:3456,http://127.0.0.1:3456`
- `FIREBASE_PROJECT_ID=velagencies-ffdf4`

See [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) for optional Cloudinary, Razorpay, and `ADMIN_EMAILS` settings.

### 3. Run Locally
```bash
npm start
```
- **Local Storefront:** `http://localhost:3456/`
- **Local Admin Panel:** `http://localhost:3456/admin/`
- **Health Check:** `http://localhost:3456/api/health`

### 4. Run Automated Checks
```bash
npm test
```

---

## Folder Structure

```text
velagencies/
├── frontend/                     # Static source; publish contents to Hostinger public_html/
│   ├── index.html                # Storefront SPA
│   ├── css/style.css
│   ├── js/
│   │   ├── api-client.js         # Routes API calls locally vs https://api.velagencies.in
│   │   ├── cloudinary-config.js  # Public Cloud Name only
│   │   └── main.js
│   ├── images/
│   └── admin/                    # Admin Panel (/admin/)
│       ├── index.html
│       ├── css/admin.css
│       └── js/
│           ├── admin.js          # Admin dashboard, compliance, PDF invoices, WhatsApp share
│           ├── cloudinary-config.js
│           └── firebase-config.js # Public Firebase web config for Admin login
├── backend/                      # Legacy Firebase reference / optional one-time seed scripts
├── server.js                     # Express.js API server (+ local static file server)
├── netlify.toml                  # Optional Netlify alternative; Hostinger uses frontend/.htaccess
├── package.json
├── package-lock.json
├── .env.example                  # Template (never commit real secrets)
├── .gitignore
└── test-project.js               # Project structure & compliance test suite
```

---

## Production Deployment Summary

1. **Hostinger Frontend:** Deploy the *contents* of `frontend/` to `public_html/`; confirm `public_html/index.html` exists. See [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md).
2. **Hostinger Backend (`api.velagencies.in`):** Run root `server.js` with `npm start` in a Node.js Web App, configure production environment variables, and verify `/api/health` reports `status:"healthy"` and `dbConnected:true`. See [HOSTINGER_BACKEND_SETUP.md](HOSTINGER_BACKEND_SETUP.md).
3. **DNS & SSL:** Point `@`, `www`, and `api` to the exact targets shown in Hostinger hPanel. Preserve email records and enable SSL after DNS resolves. See [DOMAIN_DNS_SETUP.md](DOMAIN_DNS_SETUP.md).
4. **Optional Netlify frontend:** If using Netlify instead of Hostinger, follow [NETLIFY_SETUP.md](NETLIFY_SETUP.md) and use only the DNS values shown in Netlify; do not configure both hosts as the production frontend.

---

## Shop & Contact Details

- **Business Name:** M/s. VEL AGENCIES
- **Address:** No.41, Parameswara Building, Bagalur Road, HOSUR - 635 109, Tamil Nadu, India
- **Map Coordinates:** `12°44'14.5"N 77°49'49.1"E` (`12.737351, 77.830307`)
- **Phone / WhatsApp:** `+91 9443430634`
- **Email:** `hsr.velagencies@gmail.com`
- **Live Website:** `https://velagencies.in`
- **Live Admin Panel:** `https://velagencies.in/admin/`
- **Backend API:** `https://api.velagencies.in`
