# Netlify Frontend Setup Guide (GitHub → Netlify)

The Vel Agencies frontend (`frontend/`) is plain HTML5, CSS3, and Vanilla JavaScript with zero build tools required.

---

## 1. Repository Configuration (`netlify.toml`)

`netlify.toml` at the repository root already configures Netlify automatically:

- **Publish directory:** `frontend`
- **Build command:** *(none — static files published directly)*
- **Redirects:**
  - `/admin` → `/admin/` (`301`)
  - `/admin/login` and `/admin/login.html` → `/admin/index.html` (`200`)
  - `/*` → `/index.html` (`200` — handles all storefront SPA clean routes like `/catalog`, `/about`, `/product/CRK-001`, `/refund-cancellation-policy`)
- **Headers:** Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and static asset caching.

---

## 2. Connect GitHub Repository in Netlify Dashboard

1. Sign in to **Netlify** → **Add new site** → **Import an existing project**.
2. Choose **Deploy with GitHub** and authorize access to your repository (`gkcreations-2024/velagencies`).
3. Configure the build settings exactly as follows:
   - **Branch to deploy:** `main`
   - **Base directory:** *(leave blank)*
   - **Build command:** *(leave blank — Netlify reads `netlify.toml`)*
   - **Publish directory:** `frontend`
4. Click **Deploy site**.

---

## 3. Configure Automatic Deployments

Netlify enables automatic deploys from `main` by default when connected to GitHub:
- Verify under **Site configuration → Build & deploy → Continuous deployment**:
  - **Repository:** `gkcreations-2024/velagencies`
  - **Production branch:** `main`
  - **Auto publishing:** Enabled

Every push to `main` on GitHub will automatically trigger a Netlify build and publish `frontend/`.

---

## 4. Production API Connection

`frontend/js/api-client.js` and `frontend/admin/js/api-client.js` route API calls automatically:
- When running locally (`localhost` or `127.0.0.1`), requests go to same-origin (`/api/...`).
- When deployed on Netlify (`velagencies.in`, `www.velagencies.in`, or `*.netlify.app`), requests go to `https://api.velagencies.in/api/...`.
- You can optionally override the API URL for a staging HTML build by setting `<meta name="vel-api-base" content="https://api.example.com">` in `frontend/index.html` and `frontend/admin/index.html`.

---

## 5. Temporary `.netlify.app` Testing Before DNS Cutover

If you want to test the temporary `https://<your-site>.netlify.app` URL before pointing `velagencies.in` DNS to Netlify:
1. In **Hostinger hPanel → Node.js Web App → Environment Variables**, temporarily add your Netlify URL to `CORS_ORIGINS`, e.g.:
   ```text
   CORS_ORIGINS=https://velagencies.in,https://www.velagencies.in,https://<your-site>.netlify.app
   ```
2. In **Firebase Console → Authentication → Settings → Authorized domains**, add `<your-site>.netlify.app` (and remove it later if no longer needed after custom domain cutover).

---

## 6. Connect Custom Domain on Netlify

1. Go to **Domain management → Production domains → Add a domain**.
2. Enter `velagencies.in` (Netlify will also offer `www.velagencies.in`).
3. Follow Netlify's DNS verification screen and copy the **exact DNS records** shown by Netlify into Hostinger DNS (detailed in [DOMAIN_DNS_SETUP.md](DOMAIN_DNS_SETUP.md)).
4. Once DNS propagates, go to **Domain management → HTTPS** and click **Verify DNS configuration** / **Provision certificate** so Let's Encrypt SSL is active on both `velagencies.in` and `www.velagencies.in`.
