# backend/ — Legacy Firebase Reference & One-Time Seed Tools

> **Note:** The active production backend for **Vel Agencies** is [../server.js](../server.js) (Node.js + Express.js + MongoDB Atlas), deployed on Hostinger (`https://api.velagencies.in`), while the frontend (`../frontend/`) is deployed to Hostinger `public_html/` (`https://velagencies.in`). See [../HOSTINGER_DEPLOYMENT_GUIDE.md](../HOSTINGER_DEPLOYMENT_GUIDE.md) for current deployment instructions.

This directory is retained for Firebase project reference (`velagencies-ffdf4`) and legacy one-time seed/Firestore configuration files:

```text
backend/
├── firebase.json              Legacy Firebase Hosting + Firestore config
├── .firebaserc                Firebase project placeholders
├── firestore/
│   ├── firestore.rules        Legacy Firestore security rules
│   └── firestore.indexes.json Composite indexes
└── seed/                      Legacy one-time sample catalog seed script
    ├── products_seed.json
    ├── images/
    ├── seed.js
    ├── package.json
    └── .env.example
```

## Active Firebase Usage

Firebase is now used **exclusively for Admin Authentication** (`Email/Password` sign-in in Firebase Console project `velagencies-ffdf4`):
1. Open [Firebase Console](https://console.firebase.google.com/) → `velagencies-ffdf4`.
2. Go to **Authentication → Users** to add or manage admin login accounts.
3. Go to **Authentication → Settings → Authorized domains** and make sure `velagencies.in`, `www.velagencies.in`, and `localhost` are authorized.
4. Backend endpoints in [../server.js](../server.js) verify Firebase ID tokens server-side (`FIREBASE_PROJECT_ID=velagencies-ffdf4` and optional `ADMIN_EMAILS`).
