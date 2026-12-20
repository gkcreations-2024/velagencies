# Domain & DNS Configuration Guide (Hostinger DNS + Netlify + Hostinger API)

Your domain **`velagencies.in`** uses Hostinger DNS (`nova.dns-parking.com` / `cosmos.dns-parking.com`).  
Follow this guide to route traffic accurately without breaking email or creating DNS conflicts.

---

## Target DNS Architecture

| Hostname | Role | Target Host |
|---|---|---|
| `velagencies.in` (apex / `@`) | Public Storefront + Admin Panel | **Netlify** |
| `www.velagencies.in` | Public Storefront alias (`www`) | **Netlify** |
| `api.velagencies.in` | Node.js + Express Backend API | **Hostinger Node.js Web App** |
| `@` (`MX`, `TXT` SPF/DKIM) | Email / Domain Verification | **Preserve existing records untouched** |

---

## Important Rules Before Editing DNS

- **Do NOT delete or modify existing `MX`, `SPF`, `DKIM`, or `DMARC` records.**
- **Do NOT guess or invent IP addresses or CNAME targets.** Always copy the **exact DNS values** shown inside your Netlify Dashboard and Hostinger hPanel.
- Remove **conflicting** `A`, `AAAA`, or `CNAME` records on `@`, `www`, or `api` left over from previous Hostinger static hosting so Netlify and Hostinger Node.js receive traffic cleanly.

---

## Step 1: Collect Exact DNS Values From Both Dashboards

### A. From Netlify (for `@` and `www`)
1. Open your Netlify site → **Domain management → Production domains**.
2. Add `velagencies.in` and `www.velagencies.in`.
3. Click **Awaiting External DNS** / **Options → Set up Netlify DNS / View DNS records** to inspect the exact records Netlify instructs you to create:
   - For apex **`@`** (`velagencies.in`): Netlify provides an **`A` record** IP (or `ALIAS`/`ANAME` if supported).
   - For **`www`** (`www.velagencies.in`): Netlify provides a **`CNAME` record** pointing to your `<your-site>.netlify.app` hostname.
   - If Netlify displays a **`TXT`** domain ownership verification record (if the domain was previously attached elsewhere), copy that exact record too.

### B. From Hostinger hPanel (for `api.velagencies.in`)
1. Open **Hostinger hPanel → Websites → `api.velagencies.in`** (your Node.js Web App).
2. Check the **IP address** (or CNAME target) shown in hPanel for the `api.velagencies.in` hosting instance.
   *(When you create a subdomain website in hPanel on the same account, Hostinger often creates the `api` DNS record automatically—verify it points to the Node.js Web App IP, not an old parking/shared placeholder.)*

---

## Step 2: Update DNS Records in Hostinger hPanel

Go to **Hostinger hPanel → Domains → `velagencies.in` → DNS / Nameservers → Manage DNS Records**.

1. **Apex domain (`@` / `velagencies.in`):**
   - Delete any old Hostinger `A` / `AAAA` records on `@` (currently pointing to old Hostinger static hosting IPs).
   - Add the **exact `A` record** displayed in your **Netlify** dashboard for `@` (with TTL `300` or default).
2. **`www` subdomain (`www.velagencies.in`):**
   - Delete any old `CNAME` (`www.velagencies.in.cdn.hstgr.net`) or `A` record on `www`.
   - Add a **`CNAME`** record:
     - **Name:** `www`
     - **Target:** `<exact target shown in Netlify, e.g. your-site.netlify.app>`
3. **`api` subdomain (`api.velagencies.in`):**
   - Confirm there is an **`A`** record (or `CNAME` if specified by Hostinger) for Name **`api`** pointing to the **exact Hostinger Node.js Web App IP/target** shown in your hPanel Node.js dashboard.
   - Ensure there are no duplicate `A`/`CNAME` records for `api`.
4. **Email records (`MX`, `TXT`):**
   - Leave all existing `MX` and email `TXT` records untouched.

---

## Step 3: Enable & Verify SSL (HTTPS)

1. **Netlify SSL (`velagencies.in` & `www.velagencies.in`):**
   - Wait 5–30 minutes after saving DNS changes.
   - In Netlify → **Domain management → HTTPS**, click **Verify DNS configuration** → **Provision certificate**.
   - Confirm **Force HTTPS** is enabled and choose your preferred primary domain (`velagencies.in` or `www.velagencies.in`; both are allowed in backend CORS).
2. **Hostinger SSL (`api.velagencies.in`):**
   - In Hostinger hPanel → **SSL**, confirm an SSL certificate is active for `api.velagencies.in` and **Force HTTPS** is turned on.

---

## Step 4: Verify DNS Propagation

Run from any terminal:

```bash
# Check frontend apex & www resolve to Netlify
nslookup velagencies.in
nslookup www.velagencies.in

# Check API subdomain resolves to Hostinger Node.js server
nslookup api.velagencies.in

# Confirm MX records were preserved
nslookup -type=MX velagencies.in
```
