# Production Troubleshooting Guide

---

## 1. CORS Error in Browser Console (`Origin not allowed by CORS policy` or missing `Access-Control-Allow-Origin`)

- **Cause:** The frontend URL (e.g. `https://www.velagencies.in` or `https://<site>.netlify.app`) is not in the backend's allowed origins list.
- **Fix:**
  1. In **Hostinger hPanel → Node.js Web App → Environment Variables**, check `FRONTEND_URL` and `CORS_ORIGINS`.
  2. Include all active frontend HTTPS origins separated by commas (no trailing slashes), e.g.:
     ```text
     FRONTEND_URL=https://velagencies.in
     CORS_ORIGINS=https://velagencies.in,https://www.velagencies.in
     ```
  3. Restart the Node.js Web App in hPanel.

---

## 2. `Backend API returned HTML instead of JSON`

- **Cause:** The frontend is calling `/api/...` on Netlify (which hits the `/* -> /index.html 200` SPA fallback) instead of `https://api.velagencies.in`, OR `api.velagencies.in` DNS is pointing to static hosting instead of the Node.js Web App.
- **Fix:**
  1. Open browser DevTools → Network and check the exact request URL. It must start with `https://api.velagencies.in/api/...`.
  2. Run `curl -i https://api.velagencies.in/api/health`. If it returns HTML 404 from `hpanel`, verify `api.velagencies.in` is attached to the Node.js Web App in Hostinger hPanel and its DNS `A` record matches that app.

---

## 3. `/api/health` Returns `"dbConnected": false`

- **Cause:** MongoDB Atlas connection failed from Hostinger.
- **Fix:**
  1. Verify `MONGODB_URI` and `MONGODB_DB=firecrackers_ecommerce` in Hostinger hPanel Environment Variables (no surrounding quotes unless needed, valid username/password, URL-encoded special characters in password).
  2. In **MongoDB Atlas → Network Access**, ensure Hostinger's server outbound IP (or temporary `0.0.0.0/0` if Hostinger uses dynamic shared outbound IPs) is allowlisted.
  3. Check Hostinger Node.js runtime logs for `MongoDB connection error`.

---

## 4. Admin Login Fails (`auth/unauthorized-domain` or `401 Unauthorized`)

- **`auth/unauthorized-domain` in browser:**
  - Go to **Firebase Console → `velagencies-ffdf4` → Authentication → Settings → Authorized domains** and add `velagencies.in`, `www.velagencies.in`, and (if testing previews) your `.netlify.app` domain.
- **`401 Unauthorized: User is not in ADMIN_EMAILS allowlist`:**
  - Check `ADMIN_EMAILS` in Hostinger hPanel matches your Firebase login email.
- **`401 Unauthorized: Token audience mismatch`:**
  - Ensure `FIREBASE_PROJECT_ID=velagencies-ffdf4` in Hostinger hPanel matches `frontend/admin/js/firebase-config.js`.

---

## 5. Netlify Returns 404 on Refreshing `/catalog` or `/admin`

- **Cause:** `netlify.toml` wasn't picked up or Netlify Publish Directory is set to `/` instead of `frontend`.
- **Fix:**
  1. In **Netlify → Site configuration → Build & deploy → Build settings**, confirm **Publish directory** is `frontend` and **Base directory** is blank.
  2. Trigger **Deploys → Trigger deploy → Clear cache and deploy site**.

---

## 6. Product Images Uploaded in Admin Do Not Load on Storefront

- **Cause:** Image stored at `/api/media/<id>` on Hostinger failed `Cross-Origin-Resource-Policy` or wrong base URL.
- **Fix:**
  1. Inspect image `<img src>` in DevTools — it must point to `https://api.velagencies.in/api/media/<id>` (handled by `VelApi.buildMediaUrl`).
  2. Confirm `server.js` sets `Cross-Origin-Resource-Policy: cross-origin` (already configured in Express security middleware).

---

## 7. PESO Licence PDF Preview Fails to Load in `<iframe>`

- **Cause:** Cross-origin framing restriction (`X-Frame-Options: SAMEORIGIN`) or licence not verified yet.
- **Fix:**
  1. Confirm the licence is marked **Verified** and **Display uploaded licence document on public Licence Information page** is checked in Admin Panel → Licence Management.
  2. Confirm `FRONTEND_URL` / `CORS_ORIGINS` includes your live domain so `server.js` sends `Content-Security-Policy: frame-ancestors 'self' https://velagencies.in https://www.velagencies.in` on `/api/licence/document`.

---

## 8. Local Windows Dev (`querySrv ECONNREFUSED`)

- **Cause:** Node.js on Windows may default `dns.getServers()` to `['127.0.0.1']`.
- **Fix:** Built into `server.js` (`connectMongoClientWithDnsFallback()` automatically retries Atlas SRV lookup using `['8.8.8.8', '1.1.1.1']` when Node DNS is loopback-only).
