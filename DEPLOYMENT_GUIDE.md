# Vel Agencies — Complete Production Deployment Guide

This guide covers the complete end-to-end production architecture and deployment sequence for **Vel Agencies** using:

- **Source Control:** GitHub (`main` branch)
- **Frontend Hosting:** Hostinger static website (publishing `frontend/` contents to `public_html/`)
- **Backend Hosting:** Hostinger hPanel Node.js Web App (`server.js` using Node.js + Express.js)
- **Database:** MongoDB Atlas
- **Custom Domain & DNS:** Hostinger DNS (`velagencies.in`, `www.velagencies.in`, `api.velagencies.in`)
- **Admin Authentication:** Firebase Authentication (ID tokens verified on backend)

---

## Architecture Overview

```text
GitHub (main branch)
   ├──► Hostinger static website (frontend/ contents → public_html/)
   │       ├── https://velagencies.in        (Customer Storefront)
   │       ├── https://www.velagencies.in    (Redirects / Alias)
   │       └── https://velagencies.in/admin/ (Admin Panel)
   │               │
   │               ▼  HTTPS REST API + CORS + Bearer ID Token
   └──► Hostinger Node.js Web App (entry: server.js)
           └── https://api.velagencies.in/api/*
                   │
                   ├──► MongoDB Atlas (orders, products, categories, types,
                   │                   settings, enquiries, newsletter, media, audit logs)
                   └──► Cloudinary / Firebase Auth verification
```

---

## Step-by-Step Deployment Sequence

Follow [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md) for the complete current Hostinger instructions. The sequence is:

1. **Environment Variables Preparation** — Read [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) and gather your MongoDB Atlas URI, Firebase IDs, and optional Cloudinary/Razorpay keys. Never commit `.env` to Git.
2. **Deploy Backend on Hostinger** — Follow [HOSTINGER_BACKEND_SETUP.md](HOSTINGER_BACKEND_SETUP.md) to deploy root `server.js` as a Node.js Web App on `api.velagencies.in`, configure environment variables in hPanel, and verify `GET /api/health`.
3. **Deploy Frontend on Hostinger** — Publish the *contents* of `frontend/` to `public_html/`; no build command is required. Verify `public_html/index.html` exists.
4. **Configure DNS & SSL** — Follow [DOMAIN_DNS_SETUP.md](DOMAIN_DNS_SETUP.md) and use only the exact A/CNAME targets shown by Hostinger. Preserve MX/email records.
5. **Authorize Domains & Update CORS** — Confirm `FRONTEND_URL` and `CORS_ORIGINS` in Hostinger hPanel include `https://velagencies.in` and `https://www.velagencies.in`, and add both names to Firebase Console → Authentication → Settings → Authorized domains.
6. **Verify Everything Live** — Run the full checklist in [PRODUCTION_TESTING.md](PRODUCTION_TESTING.md). If anything fails, consult [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

---

## Repository Layout

```text
vel_agencies/
├── frontend/                  # Contents published to Hostinger public_html/
│   ├── index.html             # Customer Storefront SPA
│   ├── css/style.css
│   ├── js/
│   │   ├── api-client.js      # Resolves local vs https://api.velagencies.in
│   │   ├── cloudinary-config.js
│   │   └── main.js
│   ├── images/
│   └── admin/                 # Admin Dashboard (/admin/)
│       ├── index.html
│       ├── css/admin.css
│       └── js/
│           ├── admin.js
│           ├── cloudinary-config.js
│           └── firebase-config.js
├── server.js                  # Express.js backend API server (+ local static server)
├── package.json               # Node >=20.19.0, express, cors, mongodb
├── package-lock.json
├── netlify.toml               # Optional Netlify alternative configuration
├── .env.example               # Template for environment variables (never commit .env)
├── .gitignore
└── test-project.js            # Automated repository & configuration test suite
```
