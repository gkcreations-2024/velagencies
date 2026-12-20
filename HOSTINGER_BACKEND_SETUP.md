# Hostinger Backend Setup Guide (Node.js + Express.js + MongoDB Atlas)

This guide covers deploying `server.js` (Node.js + Express.js) to **Hostinger hPanel Web Hosting with Node.js Web App support** on `https://api.velagencies.in`.
For the combined Hostinger frontend, DNS, backend, and verification workflow, see [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md).

---

## 1. Hostinger Plan & Environment Requirements

Verify in Hostinger **hPanel** that your hosting plan includes **Node.js Web Apps** (typically available on Hostinger Business / Cloud Web Hosting plans or a KVM VPS):

- **Node.js runtime:** Node.js `20.19+` or `22.x LTS` (required by `mongodb@^7.9.0` in `package-lock.json`)
- **Package manager:** `npm` (installs `express`, `cors`, `mongodb`)
- **Express.js:** Supported as standard Node HTTP/Express application (`server.js`)
- **Persistent process & startup:** Managed by Hostinger's Node.js Web App runner using `server.js` / `npm start`
- **Port binding:** `server.js` reads `process.env.PORT` and binds to `0.0.0.0`
- **Environment variables UI:** Available inside hPanel → Node.js Web App settings
- **HTTPS / SSL:** Free SSL certificate issued automatically for `api.velagencies.in` in hPanel
- **Deployment method:** GitHub repository deployment (`main` branch) or SSH/file deployment

> **Note if using a Shared plan without Node.js:** Hostinger Single / Premium Shared Hosting supports static files and PHP only and cannot run persistent Express.js processes (`node server.js`). If you ever move off a plan with Node.js Web App support, deploy the backend to a **Hostinger KVM VPS** (Ubuntu + Node.js LTS + PM2 + Nginx + Certbot).

---

## 2. Create the API Subdomain & Node.js Web App in Hostinger hPanel

1. Log into **Hostinger hPanel** → **Websites**.
2. Create or add the Node.js Web App for your API subdomain: **`api.velagencies.in`**.
   - If using **Websites → Add Website → Node.js Web App** (or **Deploy Node.js App** in hPanel):
     - **Domain / Subdomain:** `api.velagencies.in`
     - **Source:** Connect **GitHub** (`gkcreations-2024/velagencies`, branch `main`)
     - **Root directory:** `/` (repository root, where `package.json` and `server.js` live)
     - **Node.js version:** Select **20.x** (20.19+) or **22.x LTS**
     - **Build command:** `npm install --omit=dev` (or `npm ci --omit=dev`)
     - **Startup / Entry file:** `server.js` (or Start command: `npm start`)

---

## 3. Configure Environment Variables in Hostinger hPanel

In hPanel → **Node.js Web App → Environment Variables**, add the production variables defined in [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) (never commit `.env` to Git):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | Your MongoDB Atlas `mongodb+srv://...` connection string |
| `MONGODB_DB` | `firecrackers_ecommerce` |
| `FRONTEND_URL` | `https://velagencies.in` |
| `CORS_ORIGINS` | `https://velagencies.in,https://www.velagencies.in` |
| `FIREBASE_PROJECT_ID` | `velagencies-ffdf4` |
| `CLOUDINARY_CLOUD_NAME` | `tci2igsn` |
| `CLOUDINARY_API_KEY` | *(optional — if set, uploads use Cloudinary; if blank, images store in MongoDB `media_uploads`)* |
| `CLOUDINARY_API_SECRET` | *(optional — keep secret, backend-only)* |
| `CLOUDINARY_FOLDER` | `vel agencies` |
| `ADMIN_EMAILS` | *(optional comma-separated admin email allowlist)* |

> **Important:** Leave `PORT` managed by Hostinger unless your Node.js app panel specifically asks you to set one; `server.js` automatically reads `process.env.PORT`.

---

## 4. MongoDB Atlas Network Access

Because your Node.js backend runs on Hostinger's servers, MongoDB Atlas must allow connections from Hostinger:

1. Open **MongoDB Atlas** → **Security → Network Access**.
2. Add the **outbound IP address(es)** of your Hostinger Web App (shown in hPanel → Plan Details / Hosting Details).
   - If Hostinger's Node.js Web App uses dynamic/shared outbound IPs and Atlas connection fails, you may temporarily allow `0.0.0.0/0` (authenticated via strong SCRAM-SHA-256 credentials) only if Hostinger cannot provide static outbound IPs.

---

## 5. Enable HTTPS & Verify Backend Health

1. In Hostinger hPanel → **Security → SSL**, verify an active SSL certificate is issued for `api.velagencies.in` and **Force HTTPS** is enabled.
2. Restart/redeploy the Node.js app in hPanel.
3. Verify the health endpoint:
   ```bash
   curl -s https://api.velagencies.in/api/health
   ```
   Expected healthy response (without exposing database names, environment variables, or raw database errors):
   ```json
   {
     "status": "healthy",
     "message": "Vel Agencies API is running",
     "success": true,
     "service": "vel-agencies-api",
     "dbConnected": true,
     "timestamp": "..."
   }
   ```
   Confirm `"status": "healthy"` and `"dbConnected": true`. If MongoDB is unavailable, the endpoint responds `503` with `"status": "degraded"` and no internal database error details.
