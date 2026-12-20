# Domain & DNS Configuration Guide (Hostinger)

This guide covers DNS for the Hostinger storefront and the Node.js API. Use the complete [Hostinger deployment guide](HOSTINGER_DEPLOYMENT_GUIDE.md) for deployment and verification.

| Hostname | Purpose | Host |
|---|---|---|
| `velagencies.in` (`@`) | Storefront and admin | Hostinger static website |
| `www.velagencies.in` (`www`) | Storefront alias | Hostinger static website |
| `api.velagencies.in` (`api`) | Express API | Hostinger Node.js Web App |

## Before changing DNS

- Confirm which provider is authoritative for `velagencies.in`. If its nameservers are not Hostinger's, update records at the authoritative DNS provider.
- Copy each target exactly from Hostinger hPanel. Do not guess or invent IP addresses or CNAME targets.
- Preserve existing `MX`, SPF, DKIM, and DMARC records.
- Remove only conflicting web records for the hostname being changed. Do not create both A and CNAME records for the same name.

## Add or verify records

1. In Hostinger hPanel, map `velagencies.in` and `www.velagencies.in` to the static website, then copy the exact record values hPanel supplies:
   - Use an **A** record if hPanel supplies an IPv4 address.
   - Use a **CNAME** if hPanel supplies a hostname.
2. Create/map `api.velagencies.in` to the Node.js Web App. For `api`, add an **A** record for the exact Hostinger IPv4 address, or a **CNAME** for the exact Hostinger-provided hostname.
3. Keep the frontend and API records mapped to their correct Hostinger resources. They may have different targets.
4. Do not remove unrelated DNS or email records.

The API hostname returned **NXDOMAIN** during the repository connectivity audit. That means no usable public DNS record was found at that time. A code change cannot fix NXDOMAIN; the account owner must add or repair the `api` record in the authoritative DNS zone.

## Enable SSL

After the records resolve to the right Hostinger services:

1. In hPanel, issue/enable SSL for `velagencies.in`, `www.velagencies.in`, and `api.velagencies.in`, as applicable.
2. Enable Force HTTPS for the website and API.
3. Verify that each certificate covers the exact hostname before testing from a browser.

## Verify DNS and preserve email

Windows PowerShell:

```powershell
Resolve-DnsName velagencies.in
Resolve-DnsName www.velagencies.in
Resolve-DnsName api.velagencies.in
Resolve-DnsName velagencies.in -Type MX
```

Or use `nslookup` on any platform. Confirm the results match hPanel before issuing SSL. Do not share database credentials or authentication tokens as part of a DNS test.

If frontend hosting is intentionally moved back to Netlify, use [NETLIFY_SETUP.md](NETLIFY_SETUP.md) instead and follow the exact DNS values Netlify provides for `@` and `www`; do not mix the two frontend providers.
