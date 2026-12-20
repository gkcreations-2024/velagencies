# Production Troubleshooting Guide

For Hostinger deployment and verification steps, see [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md).

## 1. `api.velagencies.in` returns NXDOMAIN or cannot connect

- **Cause:** No public DNS record exists for the API, the record points to the wrong service, or the Node.js app/subdomain is not attached in hPanel.
- **Fix:**
  1. Run `Resolve-DnsName api.velagencies.in` (Windows) or `nslookup api.velagencies.in`.
  2. NXDOMAIN must be fixed in the authoritative DNS zone; frontend code cannot create DNS.
  3. Use the exact A or CNAME target supplied for the Node.js app in hPanel, then wait for DNS propagation.
  4. Once it resolves, verify the API HTTPS certificate and `https://api.velagencies.in/api/health`.

## 2. CORS error or missing `Access-Control-Allow-Origin`

- **Cause:** The browser's exact frontend origin is not allowed by the backend.
- **Fix:**
  1. In Hostinger hPanel → Node.js Web App → Environment Variables, check `FRONTEND_URL` and `CORS_ORIGINS`.
  2. Use the exact HTTPS origins (scheme + host, no path):
     ```text
     FRONTEND_URL=https://velagencies.in
     CORS_ORIGINS=https://velagencies.in,https://www.velagencies.in
     ```
  3. Restart the Node.js Web App. Development localhost origins are allowed only outside production.

## 3. API returns HTML instead of JSON

- **Cause:** `api.velagencies.in` is serving the static website, or the API hostname is not attached to the Node.js app.
- **Fix:** Check the request URL in browser DevTools. It must start with `https://api.velagencies.in/api/`. Confirm hPanel app mapping, DNS target, app status, and startup logs.

## 4. `/api/health` returns HTTP 503 or `dbConnected:false`

- **Cause:** MongoDB Atlas cannot be reached or authentication failed.
- **Fix:**
  1. Verify `MONGODB_URI` and `MONGODB_DB` in Hostinger environment settings; URL-encode special characters in the database password.
  2. In MongoDB Atlas Network Access, allow the Hostinger app's actual outbound IP address(es), as shown by Hostinger.
  3. Check Hostinger app logs for the private MongoDB error. The public health endpoint intentionally does not return raw connection details.

## 5. Admin login fails

- **`auth/unauthorized-domain`:** In Firebase Console → Authentication → Settings → Authorized domains, add `velagencies.in` and `www.velagencies.in`.
- **HTTP 401 / email not allowlisted:** Confirm the account is a Firebase Authentication user and, if `ADMIN_EMAILS` is configured, its email is in that allowlist.
- **Token audience/issuer mismatch:** Confirm Hostinger's `FIREBASE_PROJECT_ID` matches the Firebase project configured in the admin frontend.
- **Backend unreachable / `Failed to fetch`:** This browser error does not identify whether DNS, TLS, CORS, or the server failed. Check those in that order. The admin page now reports backend verification failure separately from Firebase credential errors.

## 6. Hostinger returns 403 or clean-route 404

- **Cause:** Git deployment put the repository root or a nested `frontend/` directory in `public_html` instead of publishing the frontend folder's contents.
- **Fix:**
  1. Confirm `public_html/index.html` exists and corresponds to `frontend/index.html`.
  2. Confirm `public_html/.htaccess` is present and Apache rewrite support is enabled.
  3. Deploy the contents of `frontend/`, not the complete repository root. See [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md).

## 7. Product images uploaded in Admin do not load on the storefront

- **Cause:** An API media URL has the wrong host or the API is unreachable.
- **Fix:** Inspect the image URL in DevTools; MongoDB-backed media should use `https://api.velagencies.in/api/media/<id>`. Confirm DNS, API health, and that the server applies `Cross-Origin-Resource-Policy: cross-origin`.

## 8. PESO licence PDF preview fails in an iframe

- **Cause:** The document is not verified/displayed, or its response policy blocks framing.
- **Fix:** Check the admin licence settings and the live response headers. Confirm the active frontend origins are configured in `FRONTEND_URL`/`CORS_ORIGINS`.

## 9. Local Windows MongoDB `querySrv ECONNREFUSED`

- **Cause:** Node.js may be using loopback-only DNS for the MongoDB Atlas SRV lookup.
- **Fix:** `server.js` retries an Atlas SRV lookup using public DNS only when it detects loopback-only resolvers. If the retry also fails, inspect the local network/VPN DNS policy and MongoDB Atlas URI.

If frontend hosting is intentionally moved to Netlify, use [NETLIFY_SETUP.md](NETLIFY_SETUP.md) for its separate routing and DNS troubleshooting.
