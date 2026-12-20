# Vel Agencies — Hostinger Deployment Guide

This is the deployment runbook for the current Hostinger layout:

- Static storefront and admin: Hostinger website document root `public_html`
- API: Node.js/Express app at `https://api.velagencies.in`
- Source: `gkcreations-2024/velagencies`, branch `main`
- Database: MongoDB Atlas
- Admin authentication: Firebase Authentication; the backend verifies Firebase ID tokens

Hostinger plan features and DNS targets vary by account. Verify the values in hPanel; this guide intentionally does not invent an IP address or CNAME target.

## 1. What is in this repository

- The frontend source is `frontend/`. It has no build step. The contents of this folder (not the folder itself) must be deployed to `public_html`, so `frontend/index.html` becomes `public_html/index.html`.
- The backend entry point is the repository-root `server.js`. It creates an Express app, registers the API routes, serves the frontend for local development, and connects to MongoDB Atlas.
- Root `package.json` starts the API with `npm start` (`node server.js`). The root runtime dependencies are Express, CORS, and the MongoDB driver.
- `backend/seed/` is a separate, optional one-time Firebase/Cloudinary catalog seeding utility. It is not the Express API and is not required for normal hosting.
- `netlify.toml` and [NETLIFY_SETUP.md](NETLIFY_SETUP.md) describe an alternative static frontend host. Use one production frontend host at a time.

## 2. Why Hostinger may show 403 Forbidden

The repository root does not contain a storefront `index.html`; it is at `frontend/index.html`. If Git Auto Deployment places the repository root directly in `public_html`, Apache sees no root index document and may return 403 because directory listing is disabled. This is a source-to-document-root mismatch, not a frontend application error.

Configure deployment so that the *contents* of `frontend/` are in `public_html`. If hPanel's Git integration cannot deploy a subdirectory directly, keep the checkout outside the document root and configure its supported post-deploy step to copy `frontend/.` into `public_html/`, or upload those frontend contents using File Manager/SFTP. Do not expose the repository root, `.git`, `.env`, `server.js`, or `node_modules` from `public_html`.

The frontend `.htaccess` supplies the clean-route rules, disables directory indexes, and denies requests for common private/configuration file names. Keep this file when deploying the frontend.

## 3. Deploy the frontend to `public_html`

1. In hPanel, open the website associated with `velagencies.in` and confirm its document root is `public_html`.
2. Configure Git Auto Deployment to use repository `gkcreations-2024/velagencies`, branch `main`. Ensure the deployment operation publishes the *contents* of `frontend/`, not the complete repository root and not a nested `public_html/frontend/` directory.
3. If hPanel only checks out the repository, put the checkout outside the public document root and use its supported deploy hook/command to copy the `frontend/` contents to the document root. For example, after substituting the actual paths shown by hPanel:

   ```sh
   cp -a /path/to/checkout/frontend/. /path/to/public_html/
   ```

   Do not use a guessed path. Make sure the deployment excludes `.env`, `.git`, `node_modules`, and backend-only files.
4. Confirm these paths exist in hPanel File Manager:
   - `public_html/index.html`
   - `public_html/.htaccess`
   - `public_html/css/style.css`
   - `public_html/js/api-client.js`
   - `public_html/admin/index.html`
   - `public_html/admin/js/admin.js`
5. No frontend `npm install` or build command is needed. Deploy the files and confirm the homepage and admin assets return `200`.

If Git Auto Deployment cannot copy a repository subdirectory, do not point the site document root at the repository root and assume the deployment is correct. Use an hPanel-supported deployment hook or deploy the frontend files separately.

## 4. Deploy the backend Node.js Web App

First verify hPanel offers **Node.js Web App** support for the plan. A static/shared web-hosting plan without a Node.js app runner cannot keep this Express server running. In that case, upgrade to a supported Hostinger Node.js plan or use a Hostinger VPS with a process manager and reverse proxy; do not run `node server.js` as a temporary SSH process.

For a supported Node.js Web App:

1. Create/add the app and map the hostname `api.velagencies.in` to it in hPanel.
2. Connect `gkcreations-2024/velagencies`, branch `main`. Set the app/project root to the repository root containing `package.json` and `server.js`.
3. Select Node.js `20.19+` or `22.x LTS`, consistent with `package.json`.
4. Install dependencies with `npm ci --omit=dev` (or the equivalent install command offered by hPanel).
5. Set the startup file to `server.js`, or the start command to `npm start`. There is no separate backend build step.
6. Leave `PORT` to the Hostinger app runner unless hPanel explicitly directs otherwise. The app reads `process.env.PORT` and binds to `0.0.0.0`.
7. Add the environment variables in the next section, save, and restart/redeploy the Node.js app.

The API is Express on Node.js, not a Firebase Function or a separate service in `backend/`. It uses the MongoDB Node driver directly. Admin authentication is Firebase client sign-in plus server-side Firebase ID-token verification; no Firebase service-account file is required by the API.

## 5. Backend environment variables

Set these in the Hostinger Node.js app's environment settings. Do not commit production values in `.env`.

Required for production:

- `NODE_ENV=production`
- `MONGODB_URI` — MongoDB Atlas connection URI
- `FIREBASE_PROJECT_ID=velagencies-ffdf4`
- `FRONTEND_URL=https://velagencies.in`
- `CORS_ORIGINS=https://velagencies.in,https://www.velagencies.in`

Recommended/optional:

- `MONGODB_DB=firecrackers_ecommerce` (default database name)
- `ADMIN_EMAILS` — optional comma-separated Firebase admin email allowlist; configure if the intended policy is to restrict admins by email
- `FIREBASE_WEB_API_KEY` — optional; the current admin page authenticates with Firebase's web SDK and sends an ID token, so this direct-backend password flow is not needed by the page
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` — optional signed uploads; keep the API secret server-side. Without the API key/secret, the current media fallback stores uploads in MongoDB.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — optional; configure only if the corresponding live payment integration is enabled
- `PORT` — assigned by Hostinger; normally do not set it manually

`JWT_SECRET` is not used by the current API. The Firebase web configuration in frontend JavaScript is client configuration; it does not replace server-side ID-token verification. The one-time `backend/seed/` script has its own separate `FIREBASE_SERVICE_ACCOUNT_PATH` setting and must not be deployed as the web API.

The safe variable template is [.env.example](.env.example). Check [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) for descriptions. Add `velagencies.in` and `www.velagencies.in` to Firebase Authentication's authorized domains.

## 6. MongoDB Atlas

1. In Atlas, confirm the database user/password used in `MONGODB_URI` is active and has least-privilege access to the application database.
2. Allow the Hostinger app's outbound IP address(es) in Atlas Network Access, using the exact values provided by Hostinger. Do not assume the website's inbound IP is its database outbound IP.
3. Avoid `0.0.0.0/0` unless there is no narrower Hostinger option and the database credentials are appropriately strong and rotated.
4. Restart the app after changing environment variables or Atlas network access.

The app attempts MongoDB initialization during startup and logs connection failures. If MongoDB is unavailable, the process can start in a degraded state and the health endpoint returns `503`; API requests retry initialization. Inspect Hostinger application logs for the private cause rather than exposing the raw database error through the public health endpoint.

## 7. DNS for `velagencies.in` and `api.velagencies.in`

The API hostname currently returned **NXDOMAIN** in a public DNS lookup during this repository audit. That prevents browsers and clients from reaching the backend before an HTTP request is made. Application changes cannot create DNS records.

In the DNS provider authoritative for `velagencies.in`:

1. For `@` and `www`, point the frontend to the Hostinger website using the exact A/CNAME values displayed for that website in hPanel.
2. For `api`, first attach `api.velagencies.in` to the Node.js Web App in hPanel. Then:
   - Create an **A** record if Hostinger provides an IPv4 address, using that exact address; or
   - Create a **CNAME** if Hostinger provides a hostname, using that exact hostname.
3. Do not create both an A and CNAME for the same `api` label. Remove only conflicting records for the relevant hostname.
4. Preserve all existing email `MX`, SPF, DKIM, and DMARC records. Do not guess an IP or CNAME target.
5. Wait for DNS propagation and verify resolution before testing HTTPS or CORS.

Example record shapes (values must come from hPanel):

| Type | Name | Value |
|---|---|---|
| A | `api` | `<Hostinger-provided IPv4 address>` |
| CNAME | `api` | `<Hostinger-provided hostname>` |

Use only the record type/value provided for the actual app. If the panel reports no target yet, complete app/domain setup with Hostinger support before adding DNS.

## 8. SSL and secure frontend/API traffic

1. After DNS resolves to the correct Hostinger resources, enable/issue SSL for `velagencies.in` and `www.velagencies.in` for the static website, and for `api.velagencies.in` for the Node.js app.
2. Enable Force HTTPS for each hostname in hPanel.
3. Verify the certificate hostname and validity in a browser or with `curl.exe -I https://api.velagencies.in/api/health`.
4. Keep production frontend calls on `https://api.velagencies.in`; the shared API client already selects this URL. Do not change the frontend URL to an IP address to work around missing DNS.

## 9. Deployment and verification checklist

After each Git deployment/restart:

1. **Frontend homepage:** open `https://velagencies.in/`; expect `200`.
2. **Assets:** request `/css/style.css`, `/js/api-client.js`, and `/admin/js/admin.js`; expect `200` and correct content types.
3. **Admin page:** open `https://velagencies.in/admin/`; confirm Firebase SDK/config and admin assets load.
4. **API DNS:** on Windows run `Resolve-DnsName api.velagencies.in`; expect an A or CNAME answer. If NXDOMAIN, fix DNS first.
5. **API health:** run `curl.exe -i https://api.velagencies.in/api/health`. With MongoDB connected, expect HTTP `200`, `{"success":true,"status":"healthy",...,"dbConnected":true}`. If the database is down, expect HTTP `503`, `status:"degraded"` without internal errors.
6. **CORS preflight:**

   ```powershell
   curl.exe -i -X OPTIONS "https://api.velagencies.in/api/admin/login" `
     -H "Origin: https://velagencies.in" `
     -H "Access-Control-Request-Method: POST" `
     -H "Access-Control-Request-Headers: content-type,authorization"
   ```

   Confirm the response includes `Access-Control-Allow-Origin: https://velagencies.in`, the requested method/headers, and an OPTIONS success status. Do not use wildcard origins with credentials.
7. **Login route reachability:** an unauthenticated `POST /api/admin/login` should return a JSON validation/auth response, not a DNS, TLS, or CORS failure. Test actual login only through the admin page using an authorized Firebase admin account; never place passwords or ID tokens in shared command history.
8. **Database:** verify the health response has `dbConnected:true`; review application logs for Atlas network/authentication errors if not.
9. **Application features:** use controlled test records to check product/catalog loading, contact/newsletter forms, checkout calculations, admin order/product/settings operations, media upload fallback, and audit records. Avoid deleting or editing production records as a connectivity test.
10. **Private files:** confirm directory listing is disabled and requests for `.env`, `.git`, `server.js`, and package files are denied/not present under `public_html`.

Run the local repository checks from the repository root before deployment:

```sh
npm ci
npm test
```

## 10. Troubleshooting

- **403 on `velagencies.in`:** verify `public_html/index.html` exists. The common Git deploy mistake is publishing the repository root instead of `frontend/` contents. Also inspect hPanel error logs and file permissions if the index is in place.
- **`api.velagencies.in` NXDOMAIN:** create/repair the `api` DNS record using the exact hPanel A or CNAME target, then wait for propagation. No frontend or backend code change can resolve NXDOMAIN.
- **API hostname resolves but connection fails:** ensure the Node app is running, the subdomain is attached to it, and SSL is provisioned for that name.
- **Browser says `Failed to fetch`:** browsers do not reliably distinguish DNS, TLS, CORS, or network failures. Check DNS first, then HTTPS certificate, app status/logs, and CORS response headers.
- **CORS 403:** set `FRONTEND_URL` and `CORS_ORIGINS` to the exact HTTPS site origins (scheme + hostname, no path); restart the app. Development localhost origins are allowed only when `NODE_ENV` is not `production`.
- **Health returns 503:** check `MONGODB_URI`, Atlas credentials/network allowlist, and Hostinger logs. Do not put database errors or credentials in browser-visible config.
- **Admin page loads but sign-in fails:** verify Firebase authorized domains, the Firebase project ID/config, valid Firebase credentials, and that the backend can verify the returned ID token. A backend/network error is not an invalid-password result.

## Manual actions requiring account access

Hostinger hPanel, the authoritative DNS provider, Firebase Console, and MongoDB Atlas are not available to this code change. The account owner must configure deployment targets, environment variables, DNS records, SSL, Atlas network access, and Firebase authorized domains, then run the checks above. No DNS, Hostinger app, or SSL setting is changed by this repository update.
