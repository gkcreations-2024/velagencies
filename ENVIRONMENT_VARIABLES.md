# Environment Variables Reference

Keep all secret credentials strictly on the server (Hostinger hPanel Environment Variables or local gitignored `.env`). **Never expose MongoDB URIs, API secrets, or JWT secrets in frontend JS or Git commits.**

---

## 1. Backend Environment Variables (Hostinger Node.js Web App & Local `.env`)

| Variable | Required | Default | Production Value / Purpose |
|---|---|---|---|
| `NODE_ENV` | Yes | `development` | Set to `production` on Hostinger. Enables HSTS, restricts localhost CORS, hides internal stack messages. |
| `PORT` | Managed by Hostinger | `3456` | TCP port Express listens on. Leave unset or use Hostinger's assigned `PORT` in production; `3456` locally. |
| `MONGODB_URI` | **Yes** | `mongodb://127.0.0.1:27017` (dev only) | MongoDB Atlas `mongodb+srv://...` connection string (never in frontend, never in Git). |
| `MONGODB_DB` | Recommended | `firecrackers_ecommerce` | Target MongoDB database name. |
| `FRONTEND_URL` | **Yes (Prod)** | — | Primary production frontend origin, e.g. `https://velagencies.in`. |
| `CORS_ORIGINS` | **Yes (Prod)** | `https://velagencies.in,https://www.velagencies.in` | Comma-separated trusted browser origins allowed to call `https://api.velagencies.in` (include temporary `https://<site>.netlify.app` only while staging). |
| `ALLOWED_ORIGINS` | Optional legacy alias | — | Additional comma-separated trusted browser origins; prefer `CORS_ORIGINS`. |
| `JWT_SECRET` | Optional | — | Reserved backend signing secret if custom JWT endpoints are added (keep high-entropy and secret). |
| `FIREBASE_PROJECT_ID` | **Yes** | `velagencies-ffdf4` | Firebase project ID used to verify Admin Firebase ID tokens (`aud` / `iss`). |
| `FIREBASE_WEB_API_KEY` | Optional | `""` | Needed only if calling `POST /api/admin/login` with raw email/password instead of Firebase client SDK Bearer token. |
| `ADMIN_EMAILS` | Optional (Recommended) | `""` | Comma-separated allowlist of Firebase Auth emails allowed to perform admin actions (e.g. `admin@velagencies.com`). |
| `CLOUDINARY_CLOUD_NAME` | Optional | `tci2igsn` | Cloudinary cloud name for signed uploads. |
| `CLOUDINARY_API_KEY` | Optional | `""` | Cloudinary API key for `/api/admin/cloudinary-signature`. If blank, uploads fall back automatically to MongoDB `media_uploads`. |
| `CLOUDINARY_API_SECRET` | Optional | `""` | Cloudinary secret (backend-only). Never place in frontend files. |
| `CLOUDINARY_FOLDER` | Optional | `vel agencies` | Target Cloudinary folder. |
| `RAZORPAY_KEY_ID` | Optional | `""` | Razorpay merchant key ID (leave blank until live merchant KYC). |
| `RAZORPAY_KEY_SECRET` | Optional | `""` | Razorpay secret key (backend-only). |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | `""` | Razorpay webhook secret (backend-only). |

---

## 2. Frontend Configuration (Hostinger or Netlify)

Because `frontend/` is plain HTML/CSS/JS without a build step:
- The shared `frontend/js/api-client.js` automatically selects:
  - **Local development** (`localhost` / `127.0.0.1`): same-origin `/api/...` on port `3456`, or `http://localhost:3456` when served from a different local port
  - **Production** (`velagencies.in`, `www.velagencies.in`, `*.netlify.app`): `https://api.velagencies.in`
- Optional override: add `<meta name="vel-api-base" content="https://api.yourdomain.com">` in `frontend/index.html` and `frontend/admin/index.html`, or define `window.VEL_API_BASE` before loading `api-client.js`.
- **Safe public client configs** (already intentionally public):
  - `frontend/admin/js/firebase-config.js` (`velagencies-ffdf4` web client config)
  - `frontend/js/cloudinary-config.js` / `frontend/admin/js/cloudinary-config.js` (`CLOUDINARY_CLOUD_NAME` only — zero secrets!)

---

## 3. Startup Validation Behavior

When `node server.js` starts, `validateEnvironment()` checks:
- `PORT` is a valid TCP port (`1..65535`)
- `MONGODB_URI` is set (in `NODE_ENV=production`, missing `MONGODB_URI` causes startup to exit with code `1`, and loopback URIs log a warning)
- `FIREBASE_PROJECT_ID` is present
- `FRONTEND_URL` / `CORS_ORIGINS` warnings if missing or pointing to `localhost` in production
- Never prints secret values (`MONGODB_URI`, API secrets, tokens) to console logs.
