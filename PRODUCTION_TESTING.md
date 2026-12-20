# Production Deployment Verification Checklist

Run this checklist after deploying the frontend to Hostinger `public_html/` and the API to the Hostinger Node.js Web App. For setup details, see [HOSTINGER_DEPLOYMENT_GUIDE.md](HOSTINGER_DEPLOYMENT_GUIDE.md).

## 1. Frontend and static assets

- [ ] `https://velagencies.in/` returns HTTP `200` and displays the storefront.
- [ ] `https://www.velagencies.in/` resolves to the intended storefront.
- [ ] `https://velagencies.in/admin/` loads the Firebase sign-in page.
- [ ] Direct refresh works on `/catalog`, `/about`, `/product/<slug>`, and `/admin/`.
- [ ] CSS, JavaScript, images, and admin assets return `200`/`304`; browser DevTools shows no missing files or mixed-content requests.
- [ ] `public_html/index.html` is the deployed copy of `frontend/index.html`, and `public_html/.htaccess` is present.
- [ ] Directory listing is disabled; repository, `.env`, and backend-only files are not in the document root.

## 2. DNS, HTTPS, and API health

On Windows PowerShell:

```powershell
Resolve-DnsName velagencies.in
Resolve-DnsName www.velagencies.in
Resolve-DnsName api.velagencies.in
curl.exe -i https://velagencies.in/
curl.exe -i https://api.velagencies.in/api/health
```

- [ ] `api.velagencies.in` resolves to the exact Hostinger target; NXDOMAIN must be fixed in the authoritative DNS zone before HTTP testing.
- [ ] HTTPS presents a valid certificate for each hostname.
- [ ] With MongoDB connected, `/api/health` returns HTTP `200`, `status:"healthy"`, and `dbConnected:true`.
- [ ] If MongoDB is unavailable, the health endpoint returns HTTP `503` and `status:"degraded"` without exposing environment variables, database name, URI, or raw database errors.

## 3. CORS preflight

```powershell
curl.exe -i -X OPTIONS "https://api.velagencies.in/api/admin/login" `
  -H "Origin: https://velagencies.in" `
  -H "Access-Control-Request-Method: POST" `
  -H "Access-Control-Request-Headers: content-type,authorization"
```

- [ ] The response allows exactly `https://velagencies.in`, the requested method, and `Content-Type`/`Authorization`.
- [ ] Repeat with `Origin: https://www.velagencies.in`.
- [ ] An unrelated origin is not granted `Access-Control-Allow-Origin`.

## 4. API routes, database, and admin authentication

- [ ] Public read routes respond with JSON: `/api/categories`, `/api/types`, `/api/settings/offer`, `/api/compliance/public`, and `/api/products`.
- [ ] Protected routes reject missing/invalid Firebase credentials (for example `GET /api/admin/products`).
- [ ] `POST /api/admin/login` is reachable and responds with JSON. A response of `400` for missing credentials proves route reachability only; it is not an authenticated login test.
- [ ] Sign in through the admin page using an authorized Firebase account. Confirm successful backend token verification and no network/CORS/DNS error.
- [ ] MongoDB connectivity is confirmed by `dbConnected:true` and checked in Hostinger app logs.

Do not pass real passwords or Firebase ID tokens in shared shell history. Do not edit/delete production business records to test connectivity.

## 5. Existing application features

With authorized test data/accounts:

- [ ] Catalog and product compliance filtering load as expected.
- [ ] Contact and newsletter submissions reach their API routes.
- [ ] Checkout quote validates delivery eligibility and prices on the backend.
- [ ] Admin can read and update test orders, products, categories, settings, and compliance information.
- [ ] Media uploads use configured Cloudinary signing or the MongoDB media fallback.
- [ ] Admin audit records and login activity are stored as configured.
- [ ] Changes persist after page refresh and no existing production data was altered during verification.

## 6. Local checks before deployment

Run from the repository root:

```sh
npm ci
npm test
```

The local test suite covers project assets, compliance features, and local route serving. It does not prove public DNS, Hostinger deployment, SSL, or production database connectivity; those require the live checks above.
