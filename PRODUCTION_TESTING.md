# Production Testing & Verification Runbook

Run these checks after deploying the backend to Hostinger (`https://api.velagencies.in`) and frontend to Netlify (`https://velagencies.in`).

---

## 1. Backend Health & API Tests (Hostinger)

```bash
# 1. Health check (expect HTTP 200 and dbConnected: true)
curl -i https://api.velagencies.in/api/health
# Expected body:
# {"status":"success","message":"Backend is running","success":true,"dbConnected":true,...}

# 2. Public read endpoints
curl -s https://api.velagencies.in/api/categories
curl -s https://api.velagencies.in/api/types
curl -s https://api.velagencies.in/api/settings/offer
curl -s https://api.velagencies.in/api/compliance/public
curl -s https://api.velagencies.in/api/products

# 3. Protected admin route MUST reject unauthenticated access (expect HTTP 401)
curl -i https://api.velagencies.in/api/admin/products
curl -i https://api.velagencies.in/api/orders
```

---

## 2. CORS Verification

```bash
# Trusted origin MUST return Access-Control-Allow-Origin: https://velagencies.in
curl -i -X OPTIONS https://api.velagencies.in/api/products \
  -H "Origin: https://velagencies.in" \
  -H "Access-Control-Request-Method: GET"

# Untrusted origin MUST be rejected with HTTP 403
curl -i https://api.velagencies.in/api/products \
  -H "Origin: https://untrusted-example.com"
```

---

## 3. Frontend Storefront Tests (Netlify)

Open `https://velagencies.in` in Chrome/Safari (desktop & mobile viewports) with DevTools open:

1. **Homepage & Clean Routes:**
   - Visit `/`, `/about`, `/collections`, `/catalog`, `/licence-information`, `/safety-information`, `/refund-cancellation-policy`, `/privacy-policy`, `/terms-and-conditions`, `/shipping-delivery-policy`, `/faq`, `/contact`.
   - Refresh the browser (`F5`) directly on `/catalog` and `/refund-cancellation-policy` to confirm Netlify SPA fallback returns `200` (no 404).
2. **Assets & Console:**
   - Confirm CSS (`css/style.css`), JS (`js/api-client.js`, `js/main.js`), and images (`images/...`) all load with HTTP `200`/`304`.
   - Confirm Network requests target `https://api.velagencies.in/api/...` with zero CORS or mixed-content errors.
3. **Forms & Cart Checkout:**
   - Submit **Contact Us** form → verify `POST https://api.velagencies.in/api/enquiries` returns `201`.
   - Submit **Newsletter** footer signup → verify `POST https://api.velagencies.in/api/newsletter` returns `201` (or `200` if already subscribed).
   - Add a verified product to cart → fill delivery address in a permitted state (e.g., Tamil Nadu, 6-digit pincode `635109`) → confirm checkout quote loads (`POST /api/checkout/calculate`) and submit order (`POST /api/orders` → `201`).

---

## 4. Admin Panel End-to-End Tests (`https://velagencies.in/admin/`)

1. Visit `https://velagencies.in/admin/` and `https://velagencies.in/admin` (without trailing slash) → verify login screen loads with CSS & JS intact.
2. Sign in with your Firebase Authentication admin email & password (`POST https://api.velagencies.in/api/admin/login` → `200`).
3. Confirm no red error banner appears at the top (`#adminBackendStatusBanner`).
4. Verify all tabs load and persist to MongoDB Atlas:
   - **Orders:** New test order appears; update status (`Confirmed` generates invoice #), download PDF invoice, delete test order.
   - **Products & Product Compliance:** Create a test product, upload an image (verifies Cloudinary or `/api/media/:id` MongoDB storage), verify/approve it, confirm it appears on `https://velagencies.in/catalog`, check Audit Trail, then delete test product.
   - **Categories / Cracker Types / Offers / Licence / Policies / Delivery & Tax:** Load, save a small test change or verify values match Atlas, refresh page, confirm persistence.
   - **Enquiries & Newsletter:** Confirm test contact enquiry and newsletter signup from Step 3 appear, then delete test records.
