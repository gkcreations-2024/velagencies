const http = require('http');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');

// ═══════════════════════════════════════════
// LIGHTWEIGHT .ENV LOADER (Host env vars always take precedence)
// ═══════════════════════════════════════════
(function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    raw.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) return;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    });
  } catch (err) {
    console.warn('Could not load .env file:', err.message);
  }
})();

const NODE_ENV = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
const IS_PRODUCTION = NODE_ENV === 'production';
const PORT = process.env.PORT === undefined || String(process.env.PORT).trim() === ''
  ? 3456
  : Number(process.env.PORT);
const ROOT = path.join(__dirname, 'frontend');
const MONGO_URI = String(process.env.MONGODB_URI || (!IS_PRODUCTION ? 'mongodb://127.0.0.1:27017' : '')).trim();
const DB_NAME = String(process.env.MONGODB_DB || 'firecrackers_ecommerce').trim();
const FIREBASE_PROJECT_ID = String(process.env.FIREBASE_PROJECT_ID || 'velagencies-ffdf4').trim();
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

function normalizeOrigin(rawUrl) {
  const val = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!val) return '';
  try {
    const parsed = new URL(val);
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch (_) {
    return val.toLowerCase();
  }
}

function getAllowedCorsOrigins() {
  const origins = new Set([
    'https://velagencies.in',
    'https://www.velagencies.in'
  ]);
  const envOriginLists = [
    process.env.FRONTEND_URL,
    process.env.CORS_ORIGINS,
    process.env.ALLOWED_ORIGINS
  ];
  envOriginLists.forEach((raw) => {
    String(raw || '')
      .split(',')
      .map((item) => normalizeOrigin(item))
      .filter(Boolean)
      .forEach((origin) => origins.add(origin));
  });
  if (!IS_PRODUCTION) {
    origins.add(`http://localhost:${PORT}`);
    origins.add(`http://127.0.0.1:${PORT}`);
    origins.add('http://localhost:3456');
    origins.add('http://127.0.0.1:3456');
    origins.add('http://localhost:8888');
    origins.add('http://127.0.0.1:8888');
  }
  return origins;
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowed = getAllowedCorsOrigins();
  if (allowed.has(normalized)) return true;
  if (!IS_PRODUCTION && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
    return true;
  }
  return false;
}

function validateEnvironment() {
  const errors = [];
  const warnings = [];

  if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
    errors.push('PORT must be a valid TCP port between 1 and 65535.');
  }
  if (!MONGO_URI) {
    errors.push('MONGODB_URI is required.');
  } else if (IS_PRODUCTION && /127\.0\.0\.1|localhost/i.test(MONGO_URI)) {
    warnings.push('MONGODB_URI points to localhost in production; configure MongoDB Atlas URI.');
  }
  if (!FIREBASE_PROJECT_ID) {
    errors.push('FIREBASE_PROJECT_ID is required for admin authentication verification.');
  }
  if (IS_PRODUCTION) {
    const rawCors = `${process.env.FRONTEND_URL || ''},${process.env.CORS_ORIGINS || ''}`;
    if (!process.env.FRONTEND_URL && !process.env.CORS_ORIGINS) {
      warnings.push('FRONTEND_URL/CORS_ORIGINS not explicitly set; defaulting trusted origins to https://velagencies.in and https://www.velagencies.in.');
    } else if (/localhost|127\.0\.0\.1/i.test(rawCors)) {
      warnings.push('Localhost URL detected in production FRONTEND_URL/CORS_ORIGINS.');
    }
  }
  if (!process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    warnings.push('CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set; admin product uploads will store safely in MongoDB media_uploads.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    environment: NODE_ENV,
    allowedOrigins: Array.from(getAllowedCorsOrigins())
  };
}

let mongoClient = null;
let db = null;
let ordersCollection = null;
let categoriesCollection = null;
let typesCollection = null;
let settingsCollection = null;
let productsCollection = null;
let productAuditCollection = null;
let complianceDocsCollection = null;
let mediaCollection = null;
let enquiriesCollection = null;
let newsletterCollection = null;
let adminUsersCollection = null;
let mongoConnectPromise = null;
let mongoSeedDone = false;
let mongoLastError = '';

// Cache Google's Firebase public certificates for JWT verification
let firebaseCertCache = { certs: null, expiresAt: 0 };

// ═══════════════════════════════════════════
// DEFAULT SEED DATA (Non-fabricated, truthful defaults)
// ═══════════════════════════════════════════
const DEFAULT_CATEGORIES = [
  { name: 'Sparklers', slug: 'sparklers', description: 'Electric and color sparklers for festive celebrations' },
  { name: 'Ground Crackers', slug: 'ground', description: 'Chakkars, flowerpots, anaar and spinning wheels' },
  { name: 'Aerial Fireworks', slug: 'aerial', description: 'Sky shots, multishot cakes, and sky rockets' },
  { name: 'Sound Crackers & Bombs', slug: 'sound', description: 'Atom bombs, hydro bombs, and classic sound crackers' },
  { name: 'Gift Boxes & Combos', slug: 'giftboxes', description: 'Pre-packed Diwali family gift boxes and assortments' },
  { name: 'Kids Special', slug: 'kids', description: 'Snappers, roll caps, serpent eggs and kid-safe novelties' }
];

const DEFAULT_TYPES = [
  { name: 'Sparklers / Phuljhadi', slug: 'sparklers', categorySlug: 'sparklers', description: '10cm, 15cm, 30cm and 50cm sparklers' },
  { name: 'Flower Pots / Anaar', slug: 'flowerpots', categorySlug: 'ground', description: 'Sparkling fountains of light and color' },
  { name: 'Ground Chakkars / Wheels', slug: 'chakkars', categorySlug: 'ground', description: 'High speed spinning ground wheels' },
  { name: 'Rockets', slug: 'rockets', categorySlug: 'aerial', description: 'Whistling and sound aerial rockets' },
  { name: 'Sky Shots / Repeaters', slug: 'skyshots', categorySlug: 'aerial', description: 'Multi-shot aerial repeating cakes' },
  { name: 'Atom Bombs / Sound', slug: 'bombs', categorySlug: 'sound', description: 'Powerful double and deluxe sound crackers' },
  { name: 'Garlands / Ladi', slug: 'garlands', categorySlug: 'sound', description: '100, 1000, and 5000 wala festival ladi' },
  { name: 'Fancy Fountains', slug: 'fountains', categorySlug: 'ground', description: 'Multi-color sparkling cone fountains' },
  { name: 'Gift Boxes & Hampers', slug: 'giftbox', categorySlug: 'giftboxes', description: 'Family variety assortment hampers' },
  { name: 'Kids Novelties', slug: 'kids', categorySlug: 'kids', description: 'Pop-pop snappers, magical roll caps and toys' }
];

const DEFAULT_LEGAL_SALES_NOTICE =
  'Sale, purchase, transportation and delivery of fireworks are subject to applicable Central and State laws, local regulations, PESO requirements and other relevant statutory restrictions. Orders will only be accepted and fulfilled where legally permitted and within authorized service locations. Customers must comply with all applicable legal requirements.';

const DEFAULT_SAFETY_DISCLAIMER =
  "WARNING: Fireworks are hazardous products. They must be handled, stored and used strictly in accordance with the manufacturer's instructions, product-specific safety warnings and applicable regulatory requirements. Improper handling or use may cause serious injury, fire or property damage. Keep fireworks away from children and unauthorized persons. Follow all applicable safety precautions.";

const DEFAULT_LICENCE_DATA = {
  key: 'peso_licence',
  licensedEntity: 'M/s. VEL AGENCIES',
  licenceNumber: 'E/SC/TN/24/717',
  licenceReference: 'E60760',
  issuingAuthority: 'Petroleum and Explosives Safety Organisation (PESO)',
  verificationStatus: 'pending_verification',
  showDocumentPublicly: false,
  verifiedBy: '',
  verifiedAt: null,
  verificationNotes: 'Submitted licence details pending verification against the original uploaded document.',
  documentId: null,
  documentName: '',
  documentMimeType: '',
  documentSize: 0
};

const DEFAULT_REFUND_SECTIONS = [
  {
    id: 'introduction',
    title: '1. Introduction',
    body: 'This Refund & Cancellation Policy applies to all orders placed with M/s. VEL AGENCIES through this website. Fireworks are regulated explosive goods subject to statutory safety, storage, and transport requirements. By placing an order, customers acknowledge and agree to these terms.'
  },
  {
    id: 'order-cancellation',
    title: '2. Order Cancellation',
    body: 'Customers may request cancellation of an order subject to dispatch status, statutory transport restrictions, and operational feasibility. Any order that cannot be legally fulfilled in the specified delivery location will be cancelled by Vel Agencies.'
  },
  {
    id: 'cancellation-before-dispatch',
    title: '3. Cancellation Before Dispatch',
    body: 'Cancellation requests received before the order has been packed for transport or handed over to the authorized carrier may be accepted upon confirmation with our order desk (+91 9443430634 or hsr.velagencies@gmail.com).'
  },
  {
    id: 'orders-already-dispatched',
    title: '4. Orders Already Dispatched',
    body: 'Once fireworks consignments have been dispatched or handed over to authorized transport/parcel carriers, orders generally cannot be cancelled or returned in transit due to PESO safety regulations and hazardous goods transportation restrictions.'
  },
  {
    id: 'refund-eligibility',
    title: '5. Refund Eligibility',
    body: 'Refunds are considered only for verified cancellations approved prior to dispatch, orders rejected due to unserviceable or legally restricted delivery locations, verified non-availability of stock, or verified cases of transit damage or incorrect items as described below.'
  },
  {
    id: 'non-refundable-situations',
    title: '6. Non-Refundable Situations',
    body: 'Orders already dispatched, items opened, used, or improperly stored after delivery, refusals to accept delivery without valid damage verification, or orders delayed due to local statutory restrictions/customer unavailability are not eligible for return or refund unless required by applicable consumer law.'
  },
  {
    id: 'damaged-or-incorrect',
    title: '7. Damaged or Incorrect Orders',
    body: 'Customers are requested to inspect the outer packaging at delivery and report any visible damage, shortage, or incorrect product immediately to +91 9443430634 or hsr.velagencies@gmail.com with order ID and supporting photographs so our team can verify and resolve the claim.'
  },
  {
    id: 'refund-processing',
    title: '8. Refund Processing',
    body: 'All eligible refund requests are reviewed and verified against payment confirmation records and dispatch logs by Vel Agencies before initiation.'
  },
  {
    id: 'refund-method',
    title: '9. Refund Method',
    body: 'Where payment has been collected electronically through a payment gateway, approved refunds are initiated back to the original payment method/source account. For offline or direct-settlement orders, refunds are settled through documented banking channels as agreed with the customer.'
  },
  {
    id: 'refund-timeline',
    title: '10. Refund Timeline',
    body: 'Refund initiation and credit timelines depend on verification of the request, applicable payment gateway settlement cycles, and the issuing bank/payment provider processing rules. Specific operational settlement timelines will be updated once finalized with the merchant payment processor.'
  },
  {
    id: 'contact-information',
    title: '11. Contact Information',
    body: 'For cancellations, refund queries, or order support, contact M/s. VEL AGENCIES, No.41, Parameswara Building, Bagalur Road, HOSUR - 635 109, Tamil Nadu, India | Phone: +91 9443430634 | Email: hsr.velagencies@gmail.com.'
  }
];

const DEFAULT_POLICIES_DATA = {
  key: 'policies',
  version: 1,
  legalSalesNotice: DEFAULT_LEGAL_SALES_NOTICE,
  safetyDisclaimer: DEFAULT_SAFETY_DISCLAIMER,
  refundCancellation: {
    introNote: 'Please read this policy carefully before confirming an order.',
    operationalTimelineNote: 'To be updated by administrator with confirmed payment gateway settlement timeline.',
    sections: DEFAULT_REFUND_SECTIONS
  },
  termsConditions:
    'By accessing and placing an order through the M/s. VEL AGENCIES website, you confirm that you are of legal age under applicable Indian law to purchase fireworks and that your delivery location permits receipt and possession of fireworks.\n\n' +
    'All orders are subject to verification of product authorization, stock availability, and geographical delivery compliance under Central, State, local, and PESO rules. Submission of an order request does not guarantee acceptance or create a confirmed sale until verified and confirmed.\n\n' +
    'Prices, applicable taxes, shipping charges, and discounts are transparently displayed prior to checkout confirmation and verified on our backend. Misuse or unlawful transportation of fireworks is strictly prohibited.',
  deliveryPolicy:
    'Fireworks consignments are fulfilled only within permitted service locations configured by M/s. VEL AGENCIES and in accordance with applicable statutory rules and authorized transport arrangements.\n\n' +
    'Orders for prohibited or restricted areas will not be accepted. Shipping charges and tax breakdowns are displayed transparently prior to checkout confirmation. Customers must provide accurate address, district, state, and 6-digit pincode details and comply with all local statutory rules.',
  privacyPolicy:
    'M/s. VEL AGENCIES collects only the customer details necessary to process orders, validate delivery serviceability, generate invoices, and answer enquiries (such as name, phone number, email, and delivery address).\n\n' +
    'Order records, compliance acknowledgements, customer enquiries, and newsletter signups are stored securely in MongoDB Atlas. We do not sell personal information to third parties. To request access or deletion of your data, contact hsr.velagencies@gmail.com or +91 9443430634.',
  safetyGuide:
    '1. Always read and follow the manufacturer-specific instructions and usage warnings printed on every firework package.\n' +
    '2. Store fireworks in a cool, dry place away from heat sources, open flames, electrical sparks, and out of reach of children.\n' +
    '3. Light fireworks only in open outdoor spaces clear of buildings, dry vegetation, vehicles, and flammable materials.\n' +
    '4. Never allow children or unauthorized persons to handle or ignite fireworks without strict adult supervision.\n' +
    '5. Keep a bucket of water and sand nearby at all times for emergencies. Never relight a firework that fails to ignite.'
};

const DEFAULT_DELIVERY_CONFIG = {
  key: 'delivery_config',
  restrictionMode: 'allow_list',
  permittedStates: ['Tamil Nadu'],
  permittedDistricts: [],
  permittedPincodes: [],
  restrictedStates: ['Delhi', 'NCT of Delhi', 'Chandigarh'],
  restrictedDistricts: [],
  restrictedPincodes: [],
  defaultShippingCharge: 0,
  freeShippingThreshold: 0,
  stateShippingOverrides: {},
  restrictionNotice:
    'Orders are accepted only within legally permitted and authorized service locations configured by Vel Agencies.'
};

const DEFAULT_TAX_CONFIG = {
  key: 'tax_config',
  taxEnabled: false,
  taxLabel: 'Applicable Taxes (GST)',
  taxRate: 0,
  taxNotes: 'Configured by administrator according to applicable tax registration.'
};

// ═══════════════════════════════════════════
// DATABASE INITIALIZATION
// ═══════════════════════════════════════════
async function connectMongoClientWithDnsFallback() {
  if (!MONGO_URI) {
    throw new Error('MONGODB_URI is not configured.');
  }
  if (!mongoClient) {
    mongoClient = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      maxPoolSize: 10
    });
  }
  try {
    await mongoClient.connect();
  } catch (err) {
    const msg = String((err && err.message) || '');
    const servers = typeof dns.getServers === 'function' ? dns.getServers() : [];
    const isLoopbackOnly =
      servers.length === 0 || servers.every((s) => s === '127.0.0.1' || s === '::1');
    if (
      MONGO_URI.startsWith('mongodb+srv://') &&
      (msg.includes('querySrv') || err.code === 'ECONNREFUSED') &&
      isLoopbackOnly
    ) {
      console.warn('Loopback-only Node DNS failed SRV lookup; retrying MongoDB Atlas with public DNS [8.8.8.8, 1.1.1.1]...');
      try {
        await mongoClient.close().catch(() => {});
      } catch (_) {}
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      mongoClient = new MongoClient(MONGO_URI, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        maxPoolSize: 10
      });
      await mongoClient.connect();
      return;
    }
    throw err;
  }
}

async function initMongo() {
  if (db && productsCollection) return true;
  if (mongoConnectPromise) return mongoConnectPromise;

  mongoConnectPromise = (async () => {
    try {
      await connectMongoClientWithDnsFallback();
      db = mongoClient.db(DB_NAME);
      ordersCollection = db.collection('orders');
      categoriesCollection = db.collection('categories');
      typesCollection = db.collection('cracker_types');
      settingsCollection = db.collection('settings');
      productsCollection = db.collection('compliance_products');
      productAuditCollection = db.collection('product_audit_logs');
      complianceDocsCollection = db.collection('compliance_documents');
      mediaCollection = db.collection('media_uploads');
      enquiriesCollection = db.collection('enquiries');
      newsletterCollection = db.collection('newsletter');
      adminUsersCollection = db.collection('admin_users');
      mongoLastError = '';
      console.log(`Connected to MongoDB: ${DB_NAME}`);

      if (!mongoSeedDone) {
        await seedInitialCollections();
        mongoSeedDone = true;
      }
      return true;
    } catch (err) {
      mongoLastError = err.message || 'MongoDB connection error';
      console.error('MongoDB connection error:', mongoLastError);
      db = null;
      ordersCollection = null;
      categoriesCollection = null;
      typesCollection = null;
      settingsCollection = null;
      productsCollection = null;
      productAuditCollection = null;
      complianceDocsCollection = null;
      mediaCollection = null;
      enquiriesCollection = null;
      newsletterCollection = null;
      adminUsersCollection = null;
      mongoClient = null;
      mongoConnectPromise = null;
      return false;
    }
  })();

  return mongoConnectPromise;
}

async function ensureMongo() {
  if (db && productsCollection) return true;
  return initMongo();
}

async function seedInitialCollections() {
  const catCount = await categoriesCollection.countDocuments();
  if (catCount === 0) {
    await categoriesCollection.insertMany(DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: new Date() })));
    console.log('Seeded default cracker categories into MongoDB');
  }

  const typeCount = await typesCollection.countDocuments();
  if (typeCount === 0) {
    await typesCollection.insertMany(DEFAULT_TYPES.map((t) => ({ ...t, createdAt: new Date() })));
    console.log('Seeded default cracker types into MongoDB');
  }

  const offerDoc = await settingsCollection.findOne({ key: 'global_offer' });
  if (!offerDoc) {
    await settingsCollection.insertOne({
      key: 'global_offer',
      enabled: true,
      percentage: 80,
      title: 'Diwali Mega Bumper Offer',
      banner: '💥 Diwali Mega Bumper Sale: Flat 80% OFF on all crackers! Direct Sivakasi Factory Prices.',
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Seeded default global offer settings (80% OFF) into MongoDB');
  }

  if (!(await settingsCollection.findOne({ key: 'peso_licence' }))) {
    await settingsCollection.insertOne({
      ...DEFAULT_LICENCE_DATA,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Seeded submitted PESO licence reference into MongoDB (pending verification)');
  }

  if (!(await settingsCollection.findOne({ key: 'policies' }))) {
    await settingsCollection.insertOne({
      ...DEFAULT_POLICIES_DATA,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Seeded compliance policies into MongoDB');
  }

  if (!(await settingsCollection.findOne({ key: 'delivery_config' }))) {
    await settingsCollection.insertOne({
      ...DEFAULT_DELIVERY_CONFIG,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Seeded delivery location configuration into MongoDB');
  }

  if (!(await settingsCollection.findOne({ key: 'tax_config' }))) {
    await settingsCollection.insertOne({
      ...DEFAULT_TAX_CONFIG,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Seeded tax configuration into MongoDB');
  }
}

// ═══════════════════════════════════════════
// HTTP HELPERS & AUTHENTICATION
// ═══════════════════════════════════════════
const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function sendJson(res, statusCode, data) {
  return res.status(statusCode).json(data);
}

function parseBody(req, maxBytes = 6 * 1024 * 1024) {
  if (req && req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) {
      const str = req.body.toString('utf8');
      return str ? Promise.resolve(JSON.parse(str)) : Promise.resolve({});
    }
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch (e) {
        return Promise.reject(new Error('Invalid JSON'));
      }
    }
    if (typeof req.body === 'object' && req.body !== null) {
      return Promise.resolve(req.body);
    }
  }
  return new Promise((resolve, reject) => {
    let body = '';
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      body += chunk;
      if (body.length > maxBytes) {
        aborted = true;
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (aborted) return;
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function httpsRequestJson(url, options = {}, postData = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, options, (resp) => {
      let raw = '';
      resp.on('data', (chunk) => { raw += chunk; });
      resp.on('end', () => {
        try {
          const parsed = raw ? JSON.parse(raw) : {};
          resolve({ status: resp.statusCode, headers: resp.headers, data: parsed });
        } catch (err) {
          reject(new Error('Invalid JSON response from upstream'));
        }
      });
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function getFirebasePublicCerts() {
  const now = Date.now();
  if (firebaseCertCache.certs && now < firebaseCertCache.expiresAt) {
    return firebaseCertCache.certs;
  }
  const certUrl = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
  const resp = await httpsRequestJson(certUrl, { method: 'GET' });
  if (resp.status !== 200 || !resp.data || typeof resp.data !== 'object') {
    throw new Error('Could not fetch Firebase signing certificates');
  }
  let maxAgeSec = 3600;
  const cc = resp.headers['cache-control'] || '';
  const match = cc.match(/max-age=(\d+)/i);
  if (match) maxAgeSec = parseInt(match[1], 10) || 3600;
  firebaseCertCache = {
    certs: resp.data,
    expiresAt: now + maxAgeSec * 1000
  };
  return firebaseCertCache.certs;
}

function base64UrlDecode(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing bearer token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Signing certificate not found for token');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = base64UrlDecode(sigB64);
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token missing subject');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }
  if (ADMIN_EMAILS.length > 0) {
    const email = (payload.email || '').toLowerCase();
    if (!email || !ADMIN_EMAILS.includes(email)) {
      const err = new Error('User is not in ADMIN_EMAILS allowlist');
      err.statusCode = 403;
      throw err;
    }
  }

  return {
    uid: payload.user_id || payload.sub,
    email: payload.email || '',
    name: payload.name || payload.email || payload.sub
  };
}

async function requireAdmin(req, res) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    sendJson(res, 401, { success: false, error: 'Firebase Authentication required (Bearer ID token missing)' });
    return null;
  }
  const token = authHeader.slice(7).trim();
  try {
    return await verifyFirebaseIdToken(token);
  } catch (err) {
    sendJson(res, err.statusCode || 401, { success: false, error: 'Unauthorized: ' + err.message });
    return null;
  }
}

async function recordAdminLoginInMongo(adminIdentity, req) {
  if (!adminUsersCollection || !adminIdentity || !adminIdentity.uid) return;
  try {
    const now = new Date();
    const ip = String((req && req.headers && req.headers['x-forwarded-for']) || (req && req.socket && req.socket.remoteAddress) || '').trim();
    await adminUsersCollection.updateOne(
      { uid: adminIdentity.uid },
      {
        $set: {
          uid: adminIdentity.uid,
          email: adminIdentity.email || '',
          name: adminIdentity.name || adminIdentity.email || '',
          lastLoginAt: now,
          lastIp: ip,
          updatedAt: now
        },
        $setOnInsert: { createdAt: now },
        $inc: { loginCount: 1 }
      },
      { upsert: true }
    );
  } catch (err) {
    console.warn('Could not record admin login in MongoDB:', err.message);
  }
}

// ═══════════════════════════════════════════
// COMPLIANCE, PRODUCT & CHECKOUT HELPERS
// ═══════════════════════════════════════════
function generateOrderNumber() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `ORD-${dateStr}-${rand}`;
}

function generateInvoiceNumber() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `INV-${dateStr}-${rand}`;
}

function normalizeList(input) {
  if (Array.isArray(input)) {
    return input.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof input === 'string') {
    return input
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeProductRecord(raw = {}, existing = null) {
  const prev = existing || {};
  const rawCode = raw.code !== undefined && String(raw.code).trim()
    ? raw.code
    : raw.sku !== undefined && String(raw.sku).trim()
    ? raw.sku
    : prev.code || prev.sku || raw.firestoreId || raw.id || '';
  const code = String(rawCode).trim();
  const prevMongoId = prev._id ? String(prev._id) : '';
  const rawIdCandidate = raw.id && String(raw.id) !== prevMongoId ? String(raw.id).trim() : '';
  const firestoreId = String(raw.firestoreId || rawIdCandidate || prev.firestoreId || '').trim();
  const productName = String(
    raw.productName !== undefined
      ? raw.productName
      : raw.name !== undefined
      ? raw.name
      : prev.productName || prev.name || ''
  ).trim();
  const description = String(
    raw.description !== undefined ? raw.description : prev.description || ''
  ).trim();
  const mrp = parseFloat(raw.mrp !== undefined ? raw.mrp : prev.mrp) || 0;
  const offerPrice =
    parseFloat(
      raw.offerPrice !== undefined
        ? raw.offerPrice
        : raw.price !== undefined
        ? raw.price
        : prev.offerPrice !== undefined
        ? prev.offerPrice
        : prev.price
    ) || 0;
  const effectiveMrp = mrp > 0 ? mrp : offerPrice;
  const effectiveOffer = offerPrice > 0 ? offerPrice : effectiveMrp;
  const discountPercentage =
    effectiveMrp > effectiveOffer && effectiveMrp > 0
      ? Math.round(((effectiveMrp - effectiveOffer) / effectiveMrp) * 100)
      : 0;
  const packSize = String(
    raw.packSize !== undefined
      ? raw.packSize
      : raw.pieces !== undefined
      ? raw.pieces
      : prev.packSize || prev.pieces || ''
  ).trim();
  const category = String(
    raw.category !== undefined
      ? raw.category
      : raw.material !== undefined
      ? raw.material
      : prev.category || prev.material || ''
  ).trim();
  const type = String(raw.type !== undefined ? raw.type : prev.type || '').trim();
  const rawImages = Array.isArray(raw.images)
    ? raw.images.map((u) => String(u || '').trim()).filter(Boolean)
    : prev.images && Array.isArray(prev.images)
    ? prev.images
    : [];
  const primaryImage = String(
    raw.image !== undefined ? raw.image : rawImages[0] || prev.image || ''
  ).trim();
  const images = Array.from(new Set([primaryImage, ...rawImages].filter(Boolean)));
  const safetyInstructions = String(
    raw.safetyInstructions !== undefined ? raw.safetyInstructions : prev.safetyInstructions || ''
  ).trim();
  const usageWarnings = String(
    raw.usageWarnings !== undefined ? raw.usageWarnings : prev.usageWarnings || ''
  ).trim();
  const manufacturer = String(
    raw.manufacturer !== undefined ? raw.manufacturer : prev.manufacturer || ''
  ).trim();

  // Compliance flags: NEVER auto-approve unverified or rejected products
  const explicitlyRejected = raw.rejected === true || raw.approvalStatus === 'rejected';
  const isActive =
    explicitlyRejected && raw.isActive === undefined && raw.active === undefined
      ? false
      : raw.isActive !== undefined
      ? Boolean(raw.isActive)
      : raw.active !== undefined
      ? Boolean(raw.active)
      : prev.isActive !== undefined
      ? Boolean(prev.isActive)
      : true;
  const isApprovedForSale = explicitlyRejected
    ? false
    : raw.isApprovedForSale !== undefined
    ? Boolean(raw.isApprovedForSale)
    : prev.isApprovedForSale === true;

  const approvalStatus = isApprovedForSale
    ? 'verified'
    : explicitlyRejected
    ? 'rejected'
    : raw.approvalStatus
    ? String(raw.approvalStatus).trim()
    : prev.approvalStatus && prev.approvalStatus !== 'verified'
    ? prev.approvalStatus
    : 'pending_verification';

  const rejectionReason = isApprovedForSale
    ? ''
    : String(
        raw.rejectionReason !== undefined
          ? raw.rejectionReason
          : approvalStatus === 'rejected' && raw.approvalNotes !== undefined
          ? raw.approvalNotes
          : approvalStatus === 'rejected'
          ? prev.rejectionReason || prev.approvalNotes || ''
          : ''
      ).trim();

  return {
    firestoreId,
    code,
    sku: code,
    slug: (raw.slug || prev.slug || `${productName}-${code}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')),
    name: productName,
    productName,
    description,
    mrp: effectiveMrp,
    offerPrice: effectiveOffer,
    price: effectiveOffer,
    discountPercentage,
    packSize,
    pieces: packSize,
    category,
    material: category,
    type,
    badge: String(raw.badge !== undefined ? raw.badge : prev.badge || '').trim(),
    image: primaryImage,
    images,
    imagePublicId: String(
      raw.imagePublicId !== undefined ? raw.imagePublicId : prev.imagePublicId || ''
    ).trim(),
    safetyInstructions,
    usageWarnings,
    manufacturer,
    isApprovedForSale,
    isActive,
    active: isActive,
    approvalStatus,
    rejectionReason,
    approvalNotes: String(
      raw.approvalNotes !== undefined ? raw.approvalNotes : prev.approvalNotes || ''
    ).trim(),
    approvedBy: isApprovedForSale ? (raw.approvedBy !== undefined ? raw.approvedBy : prev.approvedBy || '') : '',
    approvedAt: isApprovedForSale ? (raw.approvedAt !== undefined ? raw.approvedAt : prev.approvedAt || null) : null,
    rejectedBy: approvalStatus === 'rejected' ? (raw.rejectedBy !== undefined ? raw.rejectedBy : prev.rejectedBy || '') : '',
    rejectedAt: approvalStatus === 'rejected' ? (raw.rejectedAt !== undefined ? raw.rejectedAt : prev.rejectedAt || null) : null
  };
}

function validateProductReadyForApproval(prod) {
  const missing = [];
  if (!prod.code) missing.push('Product code');
  if (!prod.productName) missing.push('Product name');
  if (!(prod.mrp > 0 || prod.offerPrice > 0)) missing.push('Valid price');
  if (!prod.packSize) missing.push('Quantity / Pack Size');
  if (!prod.category) missing.push('Category');
  if (!prod.safetyInstructions) missing.push('Applicable Safety Instructions');
  if (!prod.usageWarnings) missing.push('Usage Warnings');
  return missing;
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue.fields || {};
    Object.keys(fields).forEach((k) => {
      out[k] = fromFirestoreValue(fields[k]);
    });
    return out;
  }
  return null;
}

async function fetchPublicProductsFromFirestore() {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/products?pageSize=500`;
    const resp = await httpsRequestJson(url, { method: 'GET' });
    if (resp.status !== 200 || !resp.data || !Array.isArray(resp.data.documents)) {
      return [];
    }
    return resp.data.documents
      .map((doc) => {
        const fields = doc.fields || {};
        const parsed = {};
        Object.keys(fields).forEach((k) => {
          parsed[k] = fromFirestoreValue(fields[k]);
        });
        parsed.firestoreId = doc.name.split('/').pop();
        return normalizeProductRecord(parsed);
      })
      .filter((p) => p.isActive && p.active && p.isApprovedForSale === true);
  } catch (err) {
    return [];
  }
}

async function getSettingsDoc(key, fallback) {
  if (!settingsCollection) return { ...fallback };
  const doc = await settingsCollection.findOne({ key });
  return doc || { ...fallback };
}

function validateDeliveryLocation(shippingAddress = {}, deliveryConfig = DEFAULT_DELIVERY_CONFIG) {
  const state = String(shippingAddress.state || '').trim();
  const district = String(shippingAddress.district || '').trim();
  const city = String(shippingAddress.city || '').trim();
  const pincode = String(shippingAddress.pincode || '').replace(/\s+/g, '');

  const stateLower = state.toLowerCase();
  const districtLower = district.toLowerCase();
  const cityLower = city.toLowerCase();

  if (!state) {
    return { allowed: false, reason: 'Delivery state is required to validate serviceability.' };
  }
  if (!pincode || !/^[0-9]{6}$/.test(pincode)) {
    return { allowed: false, reason: 'A valid 6-digit pincode is required to validate delivery eligibility.' };
  }

  const restrictedStates = (deliveryConfig.restrictedStates || []).map((s) => s.toLowerCase());
  const restrictedDistricts = (deliveryConfig.restrictedDistricts || []).map((s) => s.toLowerCase());
  const restrictedPincodes = (deliveryConfig.restrictedPincodes || []).map((s) => s.trim());

  if (restrictedPincodes.includes(pincode)) {
    return { allowed: false, reason: `Delivery to pincode ${pincode} is prohibited / restricted under applicable fireworks rules.` };
  }
  if (districtLower && restrictedDistricts.includes(districtLower)) {
    return { allowed: false, reason: `Delivery to district "${district}" is currently restricted.` };
  }
  if (cityLower && restrictedDistricts.includes(cityLower)) {
    return { allowed: false, reason: `Delivery to "${city}" is currently restricted.` };
  }
  if (restrictedStates.includes(stateLower)) {
    return { allowed: false, reason: `Orders cannot be fulfilled in "${state}" due to statutory fireworks restrictions.` };
  }

  if (deliveryConfig.restrictionMode !== 'allow_all_except_restricted') {
    const permittedStates = (deliveryConfig.permittedStates || []).map((s) => s.toLowerCase());
    const permittedDistricts = (deliveryConfig.permittedDistricts || []).map((s) => s.toLowerCase());
    const permittedPincodes = (deliveryConfig.permittedPincodes || []).map((s) => s.trim());

    if (permittedStates.length === 0 && permittedDistricts.length === 0 && permittedPincodes.length === 0) {
      return {
        allowed: false,
        reason: 'No permitted delivery locations are currently configured by the store administrator.'
      };
    }
    if (permittedStates.length > 0 && !permittedStates.includes(stateLower)) {
      return {
        allowed: false,
        reason: `Sorry, delivery is currently permitted only in: ${deliveryConfig.permittedStates.join(', ')}. "${state}" is outside authorized service locations.`
      };
    }
    if (permittedDistricts.length > 0 && (!districtLower || !permittedDistricts.includes(districtLower))) {
      return {
        allowed: false,
        reason: `Delivery is currently restricted to authorized districts: ${deliveryConfig.permittedDistricts.join(', ')}.`
      };
    }
    if (permittedPincodes.length > 0 && !permittedPincodes.includes(pincode)) {
      return {
        allowed: false,
        reason: `Pincode ${pincode} is outside our currently authorized service pincodes.`
      };
    }
  }

  return { allowed: true, reason: 'Location is within configured permitted service locations.' };
}

function computeShippingCharge(subtotal, shippingAddress = {}, deliveryConfig = DEFAULT_DELIVERY_CONFIG) {
  const threshold = Number(deliveryConfig.freeShippingThreshold) || 0;
  if (threshold > 0 && subtotal >= threshold) {
    return 0;
  }
  const stateKey = String(shippingAddress.state || '').trim().toLowerCase();
  const overrides = deliveryConfig.stateShippingOverrides || {};
  for (const [k, v] of Object.entries(overrides)) {
    if (k.trim().toLowerCase() === stateKey) {
      const parsed = Number(v);
      if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
    }
  }
  const base = Number(deliveryConfig.defaultShippingCharge) || 0;
  return base >= 0 ? base : 0;
}

async function resolveAuthoritativeCatalogMap() {
  const map = new Map();
  if (productsCollection) {
    const dbProds = await productsCollection.find({}).toArray();
    dbProds.forEach((p) => {
      if (p.code) map.set(String(p.code), p);
      if (p.firestoreId) map.set(String(p.firestoreId), p);
      if (p._id) map.set(String(p._id), p);
    });
  }
  return map;
}

async function calculateVerifiedCheckout(rawItems, shippingAddress = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, statusCode: 400, error: 'Cart must contain at least one item.' };
  }

  const [catalogMap, globalOffer, deliveryConfig, taxConfig, policies] = await Promise.all([
    resolveAuthoritativeCatalogMap(),
    getSettingsDoc('global_offer', { enabled: true, percentage: 80 }),
    getSettingsDoc('delivery_config', DEFAULT_DELIVERY_CONFIG),
    getSettingsDoc('tax_config', DEFAULT_TAX_CONFIG),
    getSettingsDoc('policies', DEFAULT_POLICIES_DATA)
  ]);

  const verifiedItems = [];
  const rejectedItems = [];

  for (const raw of rawItems) {
    const lookupKey = String(raw.code || raw.sku || raw.productId || raw.id || '').trim();
    const qty = parseInt(raw.qty || raw.quantity, 10);
    if (!lookupKey || !Number.isFinite(qty) || qty <= 0 || qty > 500) {
      rejectedItems.push({
        code: lookupKey || 'UNKNOWN',
        name: raw.name || 'Unknown Item',
        reason: 'Invalid product identifier or quantity.'
      });
      continue;
    }

    const authProd = catalogMap.get(lookupKey);
    if (!authProd) {
      rejectedItems.push({
        code: lookupKey,
        name: raw.name || lookupKey,
        reason: 'Product does not exist or has not been verified/synced for sale.'
      });
      continue;
    }

    if (authProd.isActive === false || authProd.active === false) {
      rejectedItems.push({
        code: authProd.code || lookupKey,
        name: authProd.productName || authProd.name || lookupKey,
        reason: 'Product has been deactivated and is unavailable for purchase.'
      });
      continue;
    }

    if (authProd.isApprovedForSale !== true || authProd.approvalStatus === 'rejected') {
      rejectedItems.push({
        code: authProd.code || lookupKey,
        name: authProd.productName || authProd.name || lookupKey,
        reason:
          authProd.approvalStatus === 'rejected'
            ? `Product was rejected during verification${authProd.rejectionReason ? ': ' + authProd.rejectionReason : '.'}`
            : 'Product has not been verified/approved for sale by the administrator.'
      });
      continue;
    }

    // Backend-only price computation (never trust client price/total)
    const mrp = Number(authProd.mrp) > 0 ? Number(authProd.mrp) : Number(authProd.offerPrice || authProd.price) || 0;
    let unitPrice = 0;
    let discountPercentage = 0;
    if (globalOffer && globalOffer.enabled && Number(globalOffer.percentage) > 0 && mrp > 0) {
      discountPercentage = Number(globalOffer.percentage);
      unitPrice = Math.round(mrp * (1 - discountPercentage / 100));
    } else {
      unitPrice = Number(authProd.offerPrice !== undefined ? authProd.offerPrice : authProd.price) || mrp;
      discountPercentage =
        mrp > unitPrice && mrp > 0 ? Math.round(((mrp - unitPrice) / mrp) * 100) : 0;
    }

    if (unitPrice <= 0) {
      rejectedItems.push({
        code: authProd.code || lookupKey,
        name: authProd.productName || authProd.name || lookupKey,
        reason: 'Product does not have a valid verified selling price.'
      });
      continue;
    }

    const lineSubtotal = qty * unitPrice;
    const lineMrpTotal = qty * mrp;
    const lineSavings = Math.max(0, lineMrpTotal - lineSubtotal);

    verifiedItems.push({
      product: authProd.code || authProd.firestoreId || lookupKey,
      productId: authProd.firestoreId || String(authProd._id || authProd.code || ''),
      name: authProd.productName || authProd.name,
      sku: authProd.code || lookupKey,
      category: authProd.category || authProd.material || '',
      type: authProd.type || '',
      packSize: authProd.packSize || authProd.pieces || '',
      pieces: authProd.packSize || authProd.pieces || '',
      quantity: qty,
      mrp,
      price: unitPrice,
      offerPrice: unitPrice,
      discountPercentage,
      subtotal: lineSubtotal,
      mrpTotal: lineMrpTotal,
      savings: lineSavings,
      image: authProd.image || (Array.isArray(authProd.images) ? authProd.images[0] : '') || ''
    });
  }

  const totalMrp = verifiedItems.reduce((acc, it) => acc + it.mrpTotal, 0);
  const subtotal = verifiedItems.reduce((acc, it) => acc + it.subtotal, 0);
  const totalSavings = Math.max(0, totalMrp - subtotal);

  const locationCheck =
    shippingAddress && (shippingAddress.state || shippingAddress.pincode)
      ? validateDeliveryLocation(shippingAddress, deliveryConfig)
      : { allowed: null, reason: 'Enter state and 6-digit pincode to verify delivery eligibility.' };

  const shippingCharge =
    locationCheck.allowed === false
      ? 0
      : computeShippingCharge(subtotal, shippingAddress, deliveryConfig);

  const taxRate = taxConfig && taxConfig.taxEnabled ? Math.max(0, Number(taxConfig.taxRate) || 0) : 0;
  const taxAmount = taxRate > 0 ? Math.round((subtotal * taxRate) / 100) : 0;
  const finalTotal = subtotal + taxAmount + shippingCharge;

  return {
    ok: rejectedItems.length === 0,
    statusCode: rejectedItems.length > 0 ? 400 : 200,
    items: verifiedItems,
    rejectedItems,
    locationEligibility: locationCheck,
    pricing: {
      totalMrp,
      totalSavings,
      subtotal,
      taxEnabled: Boolean(taxConfig && taxConfig.taxEnabled),
      taxLabel: (taxConfig && taxConfig.taxLabel) || 'Applicable Taxes',
      taxRate,
      taxAmount,
      shippingCharge,
      finalTotal,
      freeShippingThreshold: Number(deliveryConfig.freeShippingThreshold) || 0
    },
    policyVersion: Number(policies.version) || 1
  };
}

// ═══════════════════════════════════════════
// EXPRESS REQUEST ROUTER
// ═══════════════════════════════════════════
async function routeRequestHandler(req, res) {
  let pathname = '/';
  try {
    const urlObj = new URL(req.originalUrl || req.url, `http://${req.headers.host || 'localhost'}`);
    pathname = urlObj.pathname;
    if (pathname.startsWith('/api/') && pathname.length > 5) {
      pathname = pathname.replace(/\/+$/, '');
    }

    const method = String(req.method || 'GET').toUpperCase();
    const isWriteMethod = method === 'POST' || method === 'PUT' || method === 'PATCH';

    // Ensure MongoDB connects reliably before API handlers execute
    if (pathname.startsWith('/api/')) {
      await ensureMongo();
    }

    // GET /api/health -> Server & MongoDB readiness check
    if (pathname === '/api/health' && method === 'GET') {
      const databaseConnected = Boolean(db);
      return sendJson(res, databaseConnected ? 200 : 503, {
        status: databaseConnected ? 'healthy' : 'degraded',
        message: databaseConnected
          ? 'Vel Agencies API is running'
          : 'Vel Agencies API database is unavailable',
        success: databaseConnected,
        service: 'vel-agencies-api',
        dbConnected: databaseConnected,
        timestamp: new Date().toISOString()
      });
    }

    // ═══════════════════════════════════════════
    // FIREBASE ADMIN AUTHENTICATION & SESSION VERIFICATION APIs
    // ═══════════════════════════════════════════

    // POST /api/admin/login -> Verify Firebase ID Token (or sign in via Firebase Identity Toolkit when FIREBASE_WEB_API_KEY is configured)
    if (pathname === '/api/admin/login' && isWriteMethod) {
      try {
        const body = await parseBody(req);
        const authHeader = req.headers.authorization || '';
        const suppliedToken = String(
          body.idToken ||
            body.token ||
            (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '')
        ).trim();

        if (suppliedToken) {
          const adminIdentity = await verifyFirebaseIdToken(suppliedToken);
          await recordAdminLoginInMongo(adminIdentity, req);
          return sendJson(res, 200, {
            success: true,
            idToken: suppliedToken,
            token: suppliedToken,
            tokenType: 'firebase',
            authProvider: 'firebase',
            admin: adminIdentity
          });
        }

        const loginEmail = String(body.email || '').trim();
        const loginPass = String(body.password || '');
        if (!loginEmail || !loginPass) {
          return sendJson(res, 400, {
            success: false,
            error: 'Firebase idToken or email and password are required.'
          });
        }

        const fbWebKey = process.env.FIREBASE_WEB_API_KEY || '';
        if (!fbWebKey) {
          return sendJson(res, 400, {
            success: false,
            error: 'Authenticate via Firebase Authentication client SDK and pass Bearer idToken (or set FIREBASE_WEB_API_KEY in environment variables).'
          });
        }

        const fbPayload = JSON.stringify({
          email: loginEmail,
          password: loginPass,
          returnSecureToken: true
        });
        const fbResp = await httpsRequestJson(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(fbWebKey)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(fbPayload)
            }
          },
          fbPayload
        );
        if (fbResp.status !== 200 || !fbResp.data || !fbResp.data.idToken) {
          const errMsg =
            (fbResp.data && fbResp.data.error && fbResp.data.error.message) ||
            'Invalid Firebase email or password.';
          return sendJson(res, 401, { success: false, error: errMsg });
        }

        const adminIdentity = await verifyFirebaseIdToken(fbResp.data.idToken);
        await recordAdminLoginInMongo(adminIdentity, req);
        return sendJson(res, 200, {
          success: true,
          idToken: fbResp.data.idToken,
          token: fbResp.data.idToken,
          tokenType: 'firebase',
          authProvider: 'firebase',
          admin: adminIdentity
        });
      } catch (err) {
        return sendJson(res, err.statusCode || 401, {
          success: false,
          error: err.message || 'Firebase authentication failed'
        });
      }
    }

    // GET /api/admin/me and GET /api/admin/verify -> Confirm valid Firebase admin session
    if ((pathname === '/api/admin/me' || pathname === '/api/admin/verify') && method === 'GET') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      return sendJson(res, 200, {
        success: true,
        authenticated: true,
        authProvider: 'firebase',
        admin,
        dbConnected: Boolean(db)
      });
    }

    // POST /api/admin/logout -> Stateless logout acknowledgement
    if (pathname === '/api/admin/logout' && isWriteMethod) {
      return sendJson(res, 200, { success: true, message: 'Signed out' });
    }

  // ═══════════════════════════════════════════
  // PUBLIC COMPLIANCE, LICENCE, PRODUCTS & CHECKOUT APIs
  // ═══════════════════════════════════════════

  // GET /api/compliance/public
  if (pathname === '/api/compliance/public' && req.method === 'GET') {
    try {
      const [licenceDoc, policiesDoc, deliveryDoc, taxDoc] = await Promise.all([
        getSettingsDoc('peso_licence', DEFAULT_LICENCE_DATA),
        getSettingsDoc('policies', DEFAULT_POLICIES_DATA),
        getSettingsDoc('delivery_config', DEFAULT_DELIVERY_CONFIG),
        getSettingsDoc('tax_config', DEFAULT_TAX_CONFIG)
      ]);

      const documentAvailable =
        licenceDoc.verificationStatus === 'verified' &&
        licenceDoc.showDocumentPublicly === true &&
        Boolean(licenceDoc.documentId);

      return sendJson(res, 200, {
        success: true,
        licence: {
          licensedEntity: licenceDoc.licensedEntity || DEFAULT_LICENCE_DATA.licensedEntity,
          licenceNumber: licenceDoc.licenceNumber || DEFAULT_LICENCE_DATA.licenceNumber,
          licenceReference: licenceDoc.licenceReference || DEFAULT_LICENCE_DATA.licenceReference,
          issuingAuthority: licenceDoc.issuingAuthority || DEFAULT_LICENCE_DATA.issuingAuthority,
          verificationStatus: licenceDoc.verificationStatus || 'pending_verification',
          verifiedAt: documentAvailable ? licenceDoc.verifiedAt : null,
          verificationNotes: licenceDoc.verificationNotes || '',
          documentAvailable,
          documentUrl: documentAvailable ? '/api/licence/document' : null,
          documentName: documentAvailable ? licenceDoc.documentName || 'PESO-Licence' : null,
          documentMimeType: documentAvailable ? licenceDoc.documentMimeType || '' : null
        },
        policies: {
          version: policiesDoc.version || 1,
          updatedAt: policiesDoc.updatedAt || null,
          legalSalesNotice: policiesDoc.legalSalesNotice || DEFAULT_LEGAL_SALES_NOTICE,
          safetyDisclaimer: policiesDoc.safetyDisclaimer || DEFAULT_SAFETY_DISCLAIMER,
          refundCancellation: policiesDoc.refundCancellation || DEFAULT_POLICIES_DATA.refundCancellation,
          termsConditions: policiesDoc.termsConditions || DEFAULT_POLICIES_DATA.termsConditions,
          deliveryPolicy: policiesDoc.deliveryPolicy || DEFAULT_POLICIES_DATA.deliveryPolicy,
          privacyPolicy: policiesDoc.privacyPolicy || DEFAULT_POLICIES_DATA.privacyPolicy,
          safetyGuide: policiesDoc.safetyGuide || DEFAULT_POLICIES_DATA.safetyGuide
        },
        delivery: {
          restrictionMode: deliveryDoc.restrictionMode || 'allow_list',
          permittedStates: deliveryDoc.permittedStates || [],
          permittedDistricts: deliveryDoc.permittedDistricts || [],
          permittedPincodes: deliveryDoc.permittedPincodes || [],
          restrictedStates: deliveryDoc.restrictedStates || [],
          restrictedDistricts: deliveryDoc.restrictedDistricts || [],
          restrictedPincodes: deliveryDoc.restrictedPincodes || [],
          defaultShippingCharge: Number(deliveryDoc.defaultShippingCharge) || 0,
          freeShippingThreshold: Number(deliveryDoc.freeShippingThreshold) || 0,
          restrictionNotice: deliveryDoc.restrictionNotice || DEFAULT_DELIVERY_CONFIG.restrictionNotice
        },
        tax: {
          taxEnabled: Boolean(taxDoc.taxEnabled),
          taxLabel: taxDoc.taxLabel || DEFAULT_TAX_CONFIG.taxLabel,
          taxRate: Number(taxDoc.taxRate) || 0,
          taxNotes: taxDoc.taxNotes || ''
        }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/licence/document -> Serve uploaded PESO licence ONLY after verification
  if (pathname === '/api/licence/document' && req.method === 'GET') {
    if (!settingsCollection || !complianceDocsCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const licenceDoc = await settingsCollection.findOne({ key: 'peso_licence' });
      if (
        !licenceDoc ||
        licenceDoc.verificationStatus !== 'verified' ||
        licenceDoc.showDocumentPublicly !== true ||
        !licenceDoc.documentId
      ) {
        return sendJson(res, 403, {
          success: false,
          error: 'Licence document is pending verification and cannot be publicly displayed.'
        });
      }
      const fileDoc = await complianceDocsCollection.findOne({ _id: new ObjectId(licenceDoc.documentId) });
      if (!fileDoc || !fileDoc.dataBase64) {
        return sendJson(res, 404, { success: false, error: 'Licence document file not found' });
      }
      const buf = Buffer.from(fileDoc.dataBase64, 'base64');
      const frameAncestors = ["'self'", ...Array.from(getAllowedCorsOrigins())].join(' ');
      res.removeHeader('X-Frame-Options');
      return res
        .status(200)
        .set({
          'Content-Type': fileDoc.mimeType || 'application/octet-stream',
          'Content-Disposition': `inline; filename="${(fileDoc.filename || 'peso-licence').replace(/"/g, '')}"`,
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-store',
          'Content-Security-Policy': `frame-ancestors ${frameAncestors}`
        })
        .send(buf);
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/products -> Public verified & active products ONLY
  if (pathname === '/api/products' && req.method === 'GET') {
    try {
      let products = [];
      let totalCatalogCount = 0;
      if (productsCollection) {
        totalCatalogCount = await productsCollection.countDocuments();
        products = await productsCollection
          .find({
            isActive: true,
            active: { $ne: false },
            isApprovedForSale: true,
            approvalStatus: { $ne: 'rejected' }
          })
          .sort({ updatedAt: -1, createdAt: -1 })
          .toArray();
      }
      return sendJson(res, 200, { success: true, count: products.length, totalCatalogCount, products });
    } catch (err) {
      console.error('[GET /api/products] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/products/:code -> Public single verified & active product
  if (pathname.startsWith('/api/products/') && req.method === 'GET') {
    const code = decodeURIComponent(pathname.slice('/api/products/'.length)).trim();
    if (!code) return sendJson(res, 400, { success: false, error: 'Missing product code' });
    try {
      if (!productsCollection) {
        return sendJson(res, 503, { success: false, error: 'Database not connected' });
      }
      const orClauses = [{ code }, { sku: code }, { firestoreId: code }];
      if (/^[0-9a-fA-F]{24}$/.test(code)) {
        orClauses.push({ _id: new ObjectId(code) });
      }
      const prod = await productsCollection.findOne({
        $or: orClauses,
        isActive: true,
        active: { $ne: false },
        isApprovedForSale: true,
        approvalStatus: { $ne: 'rejected' }
      });
      if (!prod) {
        return sendJson(res, 404, { success: false, error: 'Product not found or not currently verified for sale' });
      }
      return sendJson(res, 200, { success: true, product: prod });
    } catch (err) {
      console.error('[GET /api/products/:code] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/products/validate-cart -> Verify cart items against backend catalog
  if (pathname === '/api/products/validate-cart' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const result = await calculateVerifiedCheckout(body.items || [], body.shippingAddress || {});
      return sendJson(res, 200, {
        success: true,
        valid: result.rejectedItems.length === 0,
        items: result.items,
        rejectedItems: result.rejectedItems
      });
    } catch (err) {
      return sendJson(res, 400, { success: false, error: err.message });
    }
  }

  // POST /api/checkout/calculate -> Authoritative backend price, tax, shipping & eligibility check
  if (pathname === '/api/checkout/calculate' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const calc = await calculateVerifiedCheckout(body.items || [], body.shippingAddress || {});
      return sendJson(res, calc.rejectedItems.length > 0 ? 400 : 200, {
        success: calc.rejectedItems.length === 0,
        ...calc,
        error:
          calc.rejectedItems.length > 0
            ? 'Some items in your cart are unverified, inactive, or unavailable.'
            : calc.locationEligibility.allowed === false
            ? calc.locationEligibility.reason
            : null
      });
    } catch (err) {
      return sendJson(res, 400, { success: false, error: err.message });
    }
  }

  // GET /api/media/:id -> Serve uploaded product images stored in MongoDB fallback
  if (pathname.startsWith('/api/media/') && req.method === 'GET') {
    if (!mediaCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const mediaId = pathname.slice('/api/media/'.length).trim();
      const doc = await mediaCollection.findOne({ _id: new ObjectId(mediaId) });
      if (!doc || !doc.dataBase64) return sendJson(res, 404, { success: false, error: 'Media not found' });
      const buf = Buffer.from(doc.dataBase64, 'base64');
      return res
        .status(200)
        .set({
          'Content-Type': doc.mimeType || 'image/jpeg',
          'Content-Length': String(buf.length),
          'Cache-Control': 'public, max-age=86400'
        })
        .send(buf);
    } catch (err) {
      return sendJson(res, 404, { success: false, error: 'Invalid media ID' });
    }
  }

  // ═══════════════════════════════════════════
  // MONGO DB ORDERS API (Compliant & Backend-Validated)
  // ═══════════════════════════════════════════

  // POST /api/orders -> Validate products, prices, delivery location & policy acknowledgement, save pending order
  if (pathname === '/api/orders' && req.method === 'POST') {
    if (!ordersCollection) {
      return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    }
    try {
      const body = await parseBody(req);
      const customer = body.customer || {};
      const cleanName = String(customer.name || '').trim();
      const cleanPhone = String(customer.phone || '').replace(/[^0-9]/g, '');
      const cleanAddress = String(customer.address || customer.addressLine1 || '').trim();
      const cleanCity = String(customer.city || '').trim();
      const cleanDistrict = String(customer.district || '').trim();
      const cleanState = String(customer.state || '').trim();
      const cleanPincode = String(customer.pincode || '').replace(/[^0-9]/g, '');

      if (!cleanName || cleanPhone.length !== 10) {
        return sendJson(res, 400, { success: false, error: 'Valid full name and 10-digit mobile number are required.' });
      }
      if (!cleanAddress || !cleanCity || !cleanDistrict || !cleanState || cleanPincode.length !== 6) {
        return sendJson(res, 400, {
          success: false,
          error: 'Complete address, city, district, state, and a valid 6-digit pincode are required.'
        });
      }

      // Require explicit policy acknowledgement before order submission
      const ack = body.policyAcknowledgement || {};
      if (ack.accepted !== true) {
        return sendJson(res, 400, {
          success: false,
          error: 'You must acknowledge the Refund & Cancellation Policy, Delivery Restrictions, and Fireworks Safety Disclaimer before submitting.'
        });
      }

      const shippingAddress = {
        name: cleanName,
        phone: cleanPhone,
        email: String(customer.email || '').trim(),
        addressLine1: cleanAddress,
        addressLine2: String(customer.addressLine2 || '').trim(),
        city: cleanCity,
        district: cleanDistrict,
        state: cleanState,
        pincode: cleanPincode,
        country: 'India'
      };

      const calc = await calculateVerifiedCheckout(body.items || [], shippingAddress);
      if (calc.rejectedItems.length > 0) {
        return sendJson(res, 400, {
          success: false,
          error: 'Order rejected: one or more items are unverified, deactivated, or unavailable.',
          rejectedItems: calc.rejectedItems
        });
      }
      if (calc.locationEligibility.allowed !== true) {
        return sendJson(res, 400, {
          success: false,
          error: calc.locationEligibility.reason || 'Delivery location is restricted or not serviceable.'
        });
      }

      const orderNumber = generateOrderNumber();
      const orderDoc = {
        orderNumber,
        invoiceNumber: null, // Generated only after confirmation
        invoiceDate: null,
        shippingAddress,
        items: calc.items,
        totalMrp: calc.pricing.totalMrp,
        totalSavings: calc.pricing.totalSavings,
        subtotal: calc.pricing.subtotal,
        discount: calc.pricing.totalSavings,
        taxEnabled: calc.pricing.taxEnabled,
        taxLabel: calc.pricing.taxLabel,
        taxRate: calc.pricing.taxRate,
        tax: calc.pricing.taxAmount,
        shippingCharge: calc.pricing.shippingCharge,
        total: calc.pricing.finalTotal,
        // Never mark paid or confirmed before payment confirmation
        status: 'pending',
        paymentStatus: 'pending',
        paymentMethod: body.paymentMethod === 'razorpay' && process.env.RAZORPAY_KEY_ID ? 'razorpay' : 'direct_order',
        policyAcknowledgement: {
          accepted: true,
          policyVersion: calc.policyVersion,
          acknowledgedRefundPolicy: true,
          acknowledgedSafetyDisclaimer: true,
          acknowledgedDeliveryRestrictions: true,
          acceptedAt: new Date(),
          ipAddress: req.headers['x-forwarded-for'] || req.socket.remoteAddress || ''
        },
        companyDetails: {
          name: 'M/s. VEL AGENCIES',
          address: 'No.41, Parameswara Building, Bagalur Road, HOSUR - 635 109, Tamil Nadu, India',
          phone: '+91 9443430634',
          email: 'hsr.velagencies@gmail.com',
          pesoLicenceNumber: 'E/SC/TN/24/717',
          pesoLicenceRef: 'E60760'
        },
        notes: String(customer.instructions || body.instructions || body.notes || '').trim(),
        createdAt: new Date(),
        updatedAt: new Date()
      };

      const result = await ordersCollection.insertOne(orderDoc);
      if (enquiriesCollection) {
        try {
          await enquiriesCollection.insertOne({
            type: 'cart_order',
            orderNumber: orderDoc.orderNumber,
            customerName: shippingAddress.name,
            name: shippingAddress.name,
            phone: shippingAddress.phone,
            email: shippingAddress.email || '',
            city: shippingAddress.city,
            district: shippingAddress.district,
            state: shippingAddress.state,
            pincode: shippingAddress.pincode,
            items: orderDoc.items,
            totalItems: orderDoc.items.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0),
            totalPrice: orderDoc.total,
            policyVersion: orderDoc.policyAcknowledgement.policyVersion,
            message: orderDoc.notes || '',
            createdAt: orderDoc.createdAt
          });
        } catch (enqErr) {
          console.warn('Could not log cart_order into enquiries collection:', enqErr.message);
        }
      }
      return sendJson(res, 201, {
        success: true,
        orderId: result.insertedId,
        orderNumber: orderDoc.orderNumber,
        order: orderDoc,
        paymentGatewayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
      });
    } catch (err) {
      console.error('Error saving order:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/payments/create-order -> Optional Razorpay order creation when env vars configured
  if (pathname === '/api/payments/create-order' && req.method === 'POST') {
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return sendJson(res, 501, {
        success: false,
        error: 'Payment gateway is not configured on the server yet. Order remains pending manual confirmation.'
      });
    }
    try {
      const body = await parseBody(req);
      const order = await ordersCollection.findOne({ orderNumber: body.orderNumber });
      if (!order) return sendJson(res, 404, { success: false, error: 'Order not found' });
      const amountPaise = Math.round(Number(order.total) * 100);
      const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rpPayload = JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: order.orderNumber
      });
      const rpResp = await httpsRequestJson(
        'https://api.razorpay.com/v1/orders',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
            'Content-Length': Buffer.byteLength(rpPayload)
          }
        },
        rpPayload
      );
      if (rpResp.status < 200 || rpResp.status >= 300) {
        return sendJson(res, 502, { success: false, error: 'Failed to create payment gateway order' });
      }
      await ordersCollection.updateOne(
        { _id: order._id },
        { $set: { gatewayOrderId: rpResp.data.id, updatedAt: new Date() } }
      );
      return sendJson(res, 200, {
        success: true,
        keyId,
        gatewayOrderId: rpResp.data.id,
        amount: amountPaise,
        currency: 'INR'
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/payments/verify -> Verify Razorpay payment signature & amount before marking paid
  if (pathname === '/api/payments/verify' && req.method === 'POST') {
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return sendJson(res, 501, { success: false, error: 'Payment gateway is not configured.' });
    }
    try {
      const body = await parseBody(req);
      const { orderNumber, razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
      const order = await ordersCollection.findOne({ orderNumber });
      if (!order) return sendJson(res, 404, { success: false, error: 'Order not found' });
      if (order.gatewayOrderId !== razorpay_order_id) {
        return sendJson(res, 400, { success: false, error: 'Gateway order mismatch' });
      }
      const expectedSig = crypto
        .createHmac('sha256', keySecret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
      if (expectedSig !== razorpay_signature) {
        return sendJson(res, 400, { success: false, error: 'Invalid payment signature' });
      }
      const invoiceNumber = order.invoiceNumber || generateInvoiceNumber();
      const invoiceDate = order.invoiceDate || new Date();
      await ordersCollection.updateOne(
        { _id: order._id },
        {
          $set: {
            paymentStatus: 'paid',
            status: 'confirmed',
            paymentId: razorpay_payment_id,
            invoiceNumber,
            invoiceDate,
            updatedAt: new Date()
          }
        }
      );
      return sendJson(res, 200, { success: true, orderNumber, paymentStatus: 'paid', status: 'confirmed', invoiceNumber });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/orders -> List orders (ADMIN ONLY)
  if (pathname === '/api/orders' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) {
      return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    }
    try {
      const search = urlObj.searchParams.get('search');
      const status = urlObj.searchParams.get('status');
      const limit = parseInt(urlObj.searchParams.get('limit'), 10) || 100;

      const filter = {};
      if (status && status !== 'all') filter.status = status.toLowerCase();
      if (search && search.trim()) {
        const q = search.trim();
        filter.$or = [
          { orderNumber: { $regex: q, $options: 'i' } },
          { invoiceNumber: { $regex: q, $options: 'i' } },
          { 'shippingAddress.name': { $regex: q, $options: 'i' } },
          { 'shippingAddress.phone': { $regex: q, $options: 'i' } },
          { 'shippingAddress.city': { $regex: q, $options: 'i' } }
        ];
      }

      const orders = await ordersCollection.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
      return sendJson(res, 200, { success: true, count: orders.length, orders });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/orders/update-status or /api/orders/:id/status -> ADMIN ONLY
  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if ((pathname === '/api/orders/update-status' || orderStatusMatch) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || (orderStatusMatch ? decodeURIComponent(orderStatusMatch[1]) : '');
      const status = body.status;
      if (!id || !status) return sendJson(res, 400, { success: false, error: 'Missing id or status' });

      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { orderNumber: id }; }

      const existingOrder = await ordersCollection.findOne(filter);
      if (!existingOrder) return sendJson(res, 404, { success: false, error: 'Order not found' });

      const updateFields = { status: status.toLowerCase(), updatedAt: new Date() };
      if (body.paymentStatus) updateFields.paymentStatus = body.paymentStatus.toLowerCase();

      let invoiceNumber = existingOrder.invoiceNumber;
      let invoiceDate = existingOrder.invoiceDate;
      if (status.toLowerCase() === 'confirmed' && !invoiceNumber) {
        invoiceNumber = generateInvoiceNumber();
        invoiceDate = new Date();
        updateFields.invoiceNumber = invoiceNumber;
        updateFields.invoiceDate = invoiceDate;
      }

      await ordersCollection.updateOne(filter, { $set: updateFields });
      return sendJson(res, 200, {
        success: true,
        invoiceNumber: invoiceNumber || null,
        invoiceDate: invoiceDate || null,
        status: status.toLowerCase(),
        paymentStatus: updateFields.paymentStatus || existingOrder.paymentStatus
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/orders/update-payment-status or /api/orders/:id/payment-status -> ADMIN ONLY
  const orderPaymentMatch = pathname.match(/^\/api\/orders\/([^/]+)\/payment-status$/);
  if ((pathname === '/api/orders/update-payment-status' || orderPaymentMatch) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || (orderPaymentMatch ? decodeURIComponent(orderPaymentMatch[1]) : '');
      const paymentStatus = body.paymentStatus;
      if (!id || !paymentStatus) return sendJson(res, 400, { success: false, error: 'Missing id or paymentStatus' });

      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { orderNumber: id }; }
      await ordersCollection.updateOne(filter, {
        $set: { paymentStatus: paymentStatus.toLowerCase(), updatedAt: new Date() }
      });
      return sendJson(res, 200, { success: true, paymentStatus: paymentStatus.toLowerCase() });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/orders/generate-invoice -> ADMIN ONLY
  if (pathname === '/api/orders/generate-invoice' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const { id } = body;
      if (!id) return sendJson(res, 400, { success: false, error: 'Missing order id' });

      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { orderNumber: id }; }
      const order = await ordersCollection.findOne(filter);
      if (!order) return sendJson(res, 404, { success: false, error: 'Order not found' });

      let invoiceNumber = order.invoiceNumber;
      let invoiceDate = order.invoiceDate;
      if (!invoiceNumber) {
        invoiceNumber = generateInvoiceNumber();
        invoiceDate = new Date();
        await ordersCollection.updateOne(filter, { $set: { invoiceNumber, invoiceDate, updatedAt: new Date() } });
      }
      return sendJson(res, 200, { success: true, invoiceNumber, invoiceDate, order: { ...order, invoiceNumber, invoiceDate } });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/orders/delete or DELETE /api/orders/:id -> ADMIN ONLY
  const orderDeleteMatch = method === 'DELETE' ? pathname.match(/^\/api\/orders\/([^/]+)$/) : null;
  if ((pathname === '/api/orders/delete' && (isWriteMethod || method === 'DELETE')) || orderDeleteMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || (orderDeleteMatch ? decodeURIComponent(orderDeleteMatch[1]) : '');
      if (!id) return sendJson(res, 400, { success: false, error: 'Missing id' });
      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { orderNumber: id }; }
      const deleteResult = await ordersCollection.deleteOne(filter);
      return sendJson(res, 200, { success: true, deleted: deleteResult.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/orders/delete-all -> ADMIN ONLY
  if (pathname === '/api/orders/delete-all' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const deleteResult = await ordersCollection.deleteMany({});
      return sendJson(res, 200, { success: true, deleted: deleteResult.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/orders/stats -> ADMIN ONLY
  if (pathname === '/api/orders/stats' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!ordersCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const [totalOrders, pendingOrders, confirmedOrders, processingOrders, deliveredOrders, cancelledOrders, revAgg] =
        await Promise.all([
          ordersCollection.countDocuments(),
          ordersCollection.countDocuments({ status: 'pending' }),
          ordersCollection.countDocuments({ status: 'confirmed' }),
          ordersCollection.countDocuments({ status: 'processing' }),
          ordersCollection.countDocuments({ status: 'delivered' }),
          ordersCollection.countDocuments({ status: 'cancelled' }),
          ordersCollection.aggregate([{ $group: { _id: null, totalRevenue: { $sum: '$total' } } }]).toArray()
        ]);
      const totalRevenue = (revAgg[0] && revAgg[0].totalRevenue) || 0;
      return sendJson(res, 200, {
        success: true,
        stats: { totalOrders, totalRevenue, pendingOrders, confirmedOrders, processingOrders, deliveredOrders, cancelledOrders }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // ═══════════════════════════════════════════
  // ADMIN COMPLIANCE, LICENCE, POLICIES, DELIVERY, PRODUCT APPROVAL & MEDIA APIs
  // ═══════════════════════════════════════════

  // GET /api/admin/licence -> ADMIN ONLY
  if (pathname === '/api/admin/licence' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const doc = await getSettingsDoc('peso_licence', DEFAULT_LICENCE_DATA);
      return sendJson(res, 200, { success: true, licence: doc });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/licence -> ADMIN ONLY
  if (pathname === '/api/admin/licence' && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const body = await parseBody(req);
      const existing = (await settingsCollection.findOne({ key: 'peso_licence' })) || DEFAULT_LICENCE_DATA;
      const verificationStatus = ['pending_verification', 'verified', 'rejected'].includes(body.verificationStatus)
        ? body.verificationStatus
        : existing.verificationStatus;

      if (verificationStatus === 'verified' && !existing.documentId) {
        return sendJson(res, 400, {
          success: false,
          error: 'Upload the actual PESO licence document before marking it as verified.'
        });
      }

      const updateData = {
        key: 'peso_licence',
        licensedEntity: String(body.licensedEntity || existing.licensedEntity || 'M/s. VEL AGENCIES').trim(),
        licenceNumber: String(body.licenceNumber || existing.licenceNumber || 'E/SC/TN/24/717').trim(),
        licenceReference: String(body.licenceReference || existing.licenceReference || 'E60760').trim(),
        issuingAuthority: String(body.issuingAuthority || existing.issuingAuthority || '').trim(),
        verificationStatus,
        showDocumentPublicly:
          verificationStatus === 'verified' ? Boolean(body.showDocumentPublicly) : false,
        verificationNotes: String(body.verificationNotes !== undefined ? body.verificationNotes : existing.verificationNotes || '').trim(),
        verifiedBy: verificationStatus === 'verified' ? admin.email || admin.uid : '',
        verifiedAt: verificationStatus === 'verified' ? new Date() : null,
        updatedAt: new Date()
      };

      await settingsCollection.updateOne({ key: 'peso_licence' }, { $set: updateData }, { upsert: true });
      const updated = await settingsCollection.findOne({ key: 'peso_licence' });
      return sendJson(res, 200, { success: true, licence: updated });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/licence/document -> Upload actual licence image/PDF (resets verification until reviewed)
  if (pathname === '/api/admin/licence/document' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection || !complianceDocsCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const body = await parseBody(req, 6 * 1024 * 1024);
      const { filename, mimeType, dataBase64 } = body;
      const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
      if (!dataBase64 || !mimeType || !allowedTypes.includes(mimeType.toLowerCase())) {
        return sendJson(res, 400, { success: false, error: 'Only PDF, PNG, JPG, or WEBP files are allowed.' });
      }
      const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
      const sizeBytes = Buffer.byteLength(cleanB64, 'base64');
      if (sizeBytes > 4 * 1024 * 1024) {
        return sendJson(res, 400, { success: false, error: 'Document must be 4 MB or smaller.' });
      }
      const insertRes = await complianceDocsCollection.insertOne({
        kind: 'peso_licence_document',
        filename: String(filename || 'peso-licence').trim(),
        mimeType: mimeType.toLowerCase(),
        size: sizeBytes,
        dataBase64: cleanB64,
        uploadedBy: admin.email || admin.uid,
        uploadedAt: new Date()
      });

      await settingsCollection.updateOne(
        { key: 'peso_licence' },
        {
          $set: {
            documentId: String(insertRes.insertedId),
            documentName: String(filename || 'peso-licence').trim(),
            documentMimeType: mimeType.toLowerCase(),
            documentSize: sizeBytes,
            verificationStatus: 'pending_verification',
            showDocumentPublicly: false,
            verifiedBy: '',
            verifiedAt: null,
            verificationNotes: 'New document uploaded. Verify details against the original document before publishing.',
            updatedAt: new Date()
          }
        },
        { upsert: true }
      );
      const updated = await settingsCollection.findOne({ key: 'peso_licence' });
      return sendJson(res, 200, { success: true, licence: updated });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/licence/document -> Admin-only preview of uploaded licence doc even before verification
  if (pathname === '/api/admin/licence/document' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection || !complianceDocsCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const licenceDoc = await settingsCollection.findOne({ key: 'peso_licence' });
      if (!licenceDoc || !licenceDoc.documentId) {
        return sendJson(res, 404, { success: false, error: 'No licence document uploaded yet' });
      }
      const fileDoc = await complianceDocsCollection.findOne({ _id: new ObjectId(licenceDoc.documentId) });
      if (!fileDoc || !fileDoc.dataBase64) return sendJson(res, 404, { success: false, error: 'Document missing' });
      const buf = Buffer.from(fileDoc.dataBase64, 'base64');
      return res
        .status(200)
        .set({
          'Content-Type': fileDoc.mimeType || 'application/octet-stream',
          'Content-Disposition': `inline; filename="${(fileDoc.filename || 'peso-licence').replace(/"/g, '')}"`,
          'Content-Length': String(buf.length)
        })
        .send(buf);
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/policies -> ADMIN ONLY
  if (pathname === '/api/admin/policies' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const policies = await getSettingsDoc('policies', DEFAULT_POLICIES_DATA);
      return sendJson(res, 200, { success: true, policies });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/policies -> Update policy texts & bump version (ADMIN ONLY)
  if (pathname === '/api/admin/policies' && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const body = await parseBody(req);
      const existing = (await settingsCollection.findOne({ key: 'policies' })) || DEFAULT_POLICIES_DATA;
      const nextVersion = (Number(existing.version) || 1) + 1;

      const updated = {
        key: 'policies',
        version: nextVersion,
        legalSalesNotice: String(
          body.legalSalesNotice !== undefined ? body.legalSalesNotice : existing.legalSalesNotice || DEFAULT_LEGAL_SALES_NOTICE
        ).trim(),
        safetyDisclaimer: String(
          body.safetyDisclaimer !== undefined ? body.safetyDisclaimer : existing.safetyDisclaimer || DEFAULT_SAFETY_DISCLAIMER
        ).trim(),
        refundCancellation: body.refundCancellation || existing.refundCancellation || DEFAULT_POLICIES_DATA.refundCancellation,
        termsConditions: String(
          body.termsConditions !== undefined ? body.termsConditions : existing.termsConditions || ''
        ).trim(),
        deliveryPolicy: String(
          body.deliveryPolicy !== undefined ? body.deliveryPolicy : existing.deliveryPolicy || ''
        ).trim(),
        privacyPolicy: String(
          body.privacyPolicy !== undefined ? body.privacyPolicy : existing.privacyPolicy || ''
        ).trim(),
        safetyGuide: String(
          body.safetyGuide !== undefined ? body.safetyGuide : existing.safetyGuide || ''
        ).trim(),
        updatedBy: admin.email || admin.uid,
        updatedAt: new Date()
      };

      await settingsCollection.updateOne({ key: 'policies' }, { $set: updated }, { upsert: true });
      return sendJson(res, 200, { success: true, policies: updated });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/delivery -> ADMIN ONLY
  if (pathname === '/api/admin/delivery' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      const [delivery, tax] = await Promise.all([
        getSettingsDoc('delivery_config', DEFAULT_DELIVERY_CONFIG),
        getSettingsDoc('tax_config', DEFAULT_TAX_CONFIG)
      ]);
      return sendJson(res, 200, { success: true, delivery, tax });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/delivery -> Update delivery rules, shipping charges & tax config (ADMIN ONLY)
  if (pathname === '/api/admin/delivery' && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const body = await parseBody(req);
      const deliveryPayload = {
        key: 'delivery_config',
        restrictionMode:
          body.restrictionMode === 'allow_all_except_restricted'
            ? 'allow_all_except_restricted'
            : 'allow_list',
        permittedStates: normalizeList(body.permittedStates),
        permittedDistricts: normalizeList(body.permittedDistricts),
        permittedPincodes: normalizeList(body.permittedPincodes),
        restrictedStates: normalizeList(body.restrictedStates),
        restrictedDistricts: normalizeList(body.restrictedDistricts),
        restrictedPincodes: normalizeList(body.restrictedPincodes),
        defaultShippingCharge: Math.max(0, Number(body.defaultShippingCharge) || 0),
        freeShippingThreshold: Math.max(0, Number(body.freeShippingThreshold) || 0),
        stateShippingOverrides:
          body.stateShippingOverrides && typeof body.stateShippingOverrides === 'object'
            ? body.stateShippingOverrides
            : {},
        restrictionNotice: String(body.restrictionNotice || DEFAULT_DELIVERY_CONFIG.restrictionNotice).trim(),
        updatedBy: admin.email || admin.uid,
        updatedAt: new Date()
      };

      const taxPayload = {
        key: 'tax_config',
        taxEnabled: Boolean(body.taxEnabled),
        taxLabel: String(body.taxLabel || DEFAULT_TAX_CONFIG.taxLabel).trim(),
        taxRate: Math.max(0, Math.min(100, Number(body.taxRate) || 0)),
        taxNotes: String(body.taxNotes || '').trim(),
        updatedBy: admin.email || admin.uid,
        updatedAt: new Date()
      };

      await Promise.all([
        settingsCollection.updateOne({ key: 'delivery_config' }, { $set: deliveryPayload }, { upsert: true }),
        settingsCollection.updateOne({ key: 'tax_config' }, { $set: taxPayload }, { upsert: true })
      ]);

      return sendJson(res, 200, { success: true, delivery: deliveryPayload, tax: taxPayload });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  async function findAdminProductRecord(identifier, extras = {}) {
    if (!productsCollection) return null;
    const candidates = new Set();
    [identifier, extras.originalCode, extras.code, extras.sku, extras.firestoreId, extras.id].forEach((val) => {
      const s = String(val || '').trim();
      if (s) candidates.add(s);
    });
    if (candidates.size === 0) return null;

    const orClauses = [];
    candidates.forEach((val) => {
      orClauses.push({ code: val }, { sku: val }, { firestoreId: val });
      const escaped = val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      orClauses.push({ code: { $regex: `^${escaped}$`, $options: 'i' } });
      if (/^[0-9a-fA-F]{24}$/.test(val)) {
        try {
          orClauses.push({ _id: new ObjectId(val) });
        } catch (e) {}
      }
    });
    return productsCollection.findOne({ $or: orClauses });
  }

  // GET /api/admin/products -> List all products including unverified/inactive (ADMIN ONLY)
  if (pathname === '/api/admin/products' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const products = await productsCollection.find({}).sort({ updatedAt: -1, createdAt: -1 }).toArray();
      return sendJson(res, 200, { success: true, count: products.length, products });
    } catch (err) {
      console.error('[GET /api/admin/products] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/products (or /api/admin/products/:code) -> Create/update product in MongoDB with compliance validation & audit log
  const adminProdCodeMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
  const reservedAdminProdSubs = new Set(['sync', 'compliance', 'delete', 'delete-all', 'audit']);
  const adminProdParamCode =
    adminProdCodeMatch && !reservedAdminProdSubs.has(adminProdCodeMatch[1])
      ? decodeURIComponent(adminProdCodeMatch[1])
      : '';
  if ((pathname === '/api/admin/products' || adminProdParamCode) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection || !productAuditCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const body = await parseBody(req);
      const code = String(body.code || adminProdParamCode || body.sku || body.firestoreId || body.id || '').trim();
      if (!code) return sendJson(res, 400, { success: false, error: 'Product code is required' });

      const existing = await findAdminProductRecord(
        body.id || body.originalCode || adminProdParamCode || body.firestoreId || code,
        body
      );
      if (existing && String(existing.code || '').toLowerCase() !== code.toLowerCase()) {
        const escapedCode = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const duplicate = await productsCollection.findOne({
          _id: { $ne: existing._id },
          code: { $regex: `^${escapedCode}$`, $options: 'i' }
        });
        if (duplicate) {
          return sendJson(res, 409, { success: false, error: 'A cracker with this code already exists.' });
        }
      }
      const normalized = normalizeProductRecord({ ...body, code }, existing);
      const now = new Date();

      const requestedReject = body.approvalStatus === 'rejected' || body.rejected === true;
      if (requestedReject) {
        const rejectReasonText = String(body.rejectionReason || body.approvalNotes || body.reason || '').trim();
        if (!rejectReasonText) {
          return sendJson(res, 400, {
            success: false,
            error: 'Rejection reason is required when marking a product as rejected.'
          });
        }
        normalized.isApprovedForSale = false;
        normalized.isActive = false;
        normalized.active = false;
        normalized.approvalStatus = 'rejected';
        normalized.rejectionReason = rejectReasonText;
        normalized.rejectedBy = admin.email || admin.uid;
        normalized.rejectedAt = now;
        normalized.approvedBy = '';
        normalized.approvedAt = null;
      } else if (normalized.isApprovedForSale) {
        const missing = validateProductReadyForApproval(normalized);
        if (missing.length > 0) {
          return sendJson(res, 400, {
            success: false,
            code: 'MISSING_COMPLIANCE_FIELDS',
            missingFields: missing,
            error: `Cannot mark product as verified for sale. Missing required fields: ${missing.join(', ')}`
          });
        }
        normalized.approvedBy = admin.email || admin.uid;
        normalized.approvedAt = now;
        normalized.approvalStatus = 'verified';
        normalized.rejectionReason = '';
        normalized.rejectedBy = '';
        normalized.rejectedAt = null;
      } else {
        normalized.approvalStatus = 'pending_verification';
        normalized.rejectionReason = '';
        normalized.approvedBy = '';
        normalized.approvedAt = null;
      }

      const matchFilter = existing ? { _id: existing._id } : { code: normalized.code };
      await productsCollection.updateOne(
        matchFilter,
        {
          $set: { ...normalized, updatedAt: now },
          $setOnInsert: { createdAt: now }
        },
        { upsert: true }
      );

      await productAuditCollection.insertOne({
        productCode: normalized.code,
        productName: normalized.productName,
        action: existing
          ? requestedReject
            ? 'product_rejected'
            : normalized.isApprovedForSale && !existing.isApprovedForSale
            ? 'product_approved'
            : 'product_updated'
          : 'product_created',
        previousState: existing
          ? { isActive: existing.isActive, isApprovedForSale: existing.isApprovedForSale, approvalStatus: existing.approvalStatus }
          : null,
        newState: {
          isActive: normalized.isActive,
          isApprovedForSale: normalized.isApprovedForSale,
          approvalStatus: normalized.approvalStatus
        },
        reason: String(
          normalized.rejectionReason || body.approvalNotes || body.reason || 'Product saved from Admin Dashboard'
        ).trim(),
        changedBy: admin.email || admin.uid,
        changedAt: now
      });

      const saved = await productsCollection.findOne({ code: normalized.code });
      return sendJson(res, 200, { success: true, product: saved });
    } catch (err) {
      console.error('[POST /api/admin/products] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/products/sync -> Sync Firestore products into MongoDB without auto-approving legacy items
  if (pathname === '/api/admin/products/sync' && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const body = await parseBody(req);
      const incoming = Array.isArray(body.products) ? body.products : [];
      let synced = 0;

      for (const item of incoming) {
        const code = String(item.code || item.sku || item.firestoreId || item.id || '').trim();
        if (!code) continue;
        const existing = await findAdminProductRecord(code, item);
        const existingStatus = existing && existing.approvalStatus ? existing.approvalStatus : '';
        const resolvedApprovalStatus =
          existingStatus ||
          (item.approvalStatus === 'rejected'
            ? 'rejected'
            : existing && existing.isApprovedForSale === true
            ? 'verified'
            : item.isApprovedForSale === true
            ? 'verified'
            : 'pending_verification');

        const merged = normalizeProductRecord(
          {
            ...item,
            code,
            firestoreId: item.firestoreId || item.id || (existing && existing.firestoreId) || '',
            isActive:
              existing && existing.isActive !== undefined
                ? existing.isActive
                : item.isActive !== undefined
                ? item.isActive
                : item.active,
            // Preserve existing MongoDB compliance status unless explicitly verified in item AND MongoDB wasn't rejected
            isApprovedForSale:
              resolvedApprovalStatus === 'rejected'
                ? false
                : existing && existing.isApprovedForSale !== undefined
                ? existing.isApprovedForSale
                : item.isApprovedForSale === true,
            approvalStatus: resolvedApprovalStatus,
            rejectionReason:
              (existing && existing.rejectionReason) || item.rejectionReason || '',
            packSize:
              (existing && existing.packSize) || item.packSize || item.pieces || '',
            safetyInstructions:
              (existing && existing.safetyInstructions) || item.safetyInstructions || '',
            usageWarnings:
              (existing && existing.usageWarnings) || item.usageWarnings || '',
            manufacturer:
              (existing && existing.manufacturer) || item.manufacturer || ''
          },
          existing
        );
        const matchFilter = existing ? { _id: existing._id } : { code: merged.code };
        await productsCollection.updateOne(
          matchFilter,
          { $set: { ...merged, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
          { upsert: true }
        );
        synced++;
      }

      const allProducts = await productsCollection.find({}).sort({ updatedAt: -1, createdAt: -1 }).toArray();
      return sendJson(res, 200, { success: true, synced, products: allProducts });
    } catch (err) {
      console.error('[POST /api/admin/products/sync] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST/PUT/PATCH /api/admin/products/compliance (and /:code/(compliance|verify|approve|reject|activate|deactivate))
  const complianceActionMatch = pathname.match(
    /^\/api\/admin\/products\/([^/]+)\/(compliance|verify|approve|reject|activate|deactivate)$/
  );
  if ((pathname === '/api/admin/products/compliance' || complianceActionMatch) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection || !productAuditCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const body = await parseBody(req);
      const routeCode = complianceActionMatch ? decodeURIComponent(complianceActionMatch[1]) : '';
      const routeAction = complianceActionMatch ? complianceActionMatch[2] : '';
      if (routeAction === 'verify' || routeAction === 'approve') {
        body.isApprovedForSale = true;
        body.approvalStatus = 'verified';
        if (body.isActive === undefined) body.isActive = true;
      } else if (routeAction === 'reject') {
        body.action = 'reject';
        body.approvalStatus = 'rejected';
        body.rejected = true;
        body.isApprovedForSale = false;
        if (body.isActive === undefined) body.isActive = false;
      } else if (routeAction === 'deactivate') {
        body.isActive = false;
      } else if (routeAction === 'activate') {
        body.isActive = true;
      }
      const identifier = String(body.code || routeCode || body.sku || body.firestoreId || body.id || '').trim();
      if (!identifier) {
        return sendJson(res, 400, { success: false, error: 'Product code or ID is required' });
      }

      let existing = await findAdminProductRecord(identifier, body);

      // If product was submitted directly in Firestore/UI and hasn't synced to MongoDB yet, upsert it cleanly
      if (!existing && (body.product || body.productName || body.name)) {
        const snapshotRaw = body.product && typeof body.product === 'object' ? body.product : body;
        const snapshotCode = String(
          body.code || snapshotRaw.code || snapshotRaw.sku || snapshotRaw.firestoreId || snapshotRaw.id || identifier
        ).trim();
        const seeded = normalizeProductRecord(
          {
            ...snapshotRaw,
            code: snapshotCode,
            firestoreId: body.firestoreId || snapshotRaw.firestoreId || snapshotRaw.id || '',
            isApprovedForSale: false,
            approvalStatus: 'pending_verification'
          },
          null
        );
        const seedNow = new Date();
        await productsCollection.updateOne(
          { code: seeded.code },
          { $set: { ...seeded, updatedAt: seedNow }, $setOnInsert: { createdAt: seedNow } },
          { upsert: true }
        );
        existing = await productsCollection.findOne({ code: seeded.code });
      }

      if (!existing) {
        return sendJson(res, 404, {
          success: false,
          error: `Product "${identifier}" not found in backend catalog. Please refresh and sync products.`
        });
      }

      const isRejectAction =
        body.action === 'reject' || body.approvalStatus === 'rejected' || body.rejected === true;
      const isApproveAction =
        !isRejectAction && (body.isApprovedForSale === true || body.approvalStatus === 'verified');
      const isRevokeAction =
        !isRejectAction && !isApproveAction && body.isApprovedForSale === false;

      const updatedCandidate = {
        ...existing,
        productName:
          body.productName !== undefined
            ? String(body.productName).trim()
            : body.name !== undefined
            ? String(body.name).trim()
            : existing.productName,
        category:
          body.category !== undefined ? String(body.category).trim() : existing.category,
        safetyInstructions:
          body.safetyInstructions !== undefined ? String(body.safetyInstructions).trim() : existing.safetyInstructions,
        usageWarnings:
          body.usageWarnings !== undefined ? String(body.usageWarnings).trim() : existing.usageWarnings,
        manufacturer:
          body.manufacturer !== undefined ? String(body.manufacturer).trim() : existing.manufacturer,
        packSize: body.packSize !== undefined ? String(body.packSize).trim() : existing.packSize,
        pieces: body.packSize !== undefined ? String(body.packSize).trim() : existing.pieces
      };

      const now = new Date();
      let nextIsActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;
      let nextApproved = existing.isApprovedForSale === true;
      let nextStatus = existing.approvalStatus || (nextApproved ? 'verified' : 'pending_verification');
      let nextRejectionReason = existing.rejectionReason || '';
      let auditAction = nextIsActive ? 'activated' : 'deactivated';

      if (isApproveAction) {
        const missing = validateProductReadyForApproval(updatedCandidate);
        if (missing.length > 0) {
          return sendJson(res, 400, {
            success: false,
            code: 'MISSING_COMPLIANCE_FIELDS',
            missingFields: missing,
            error: `Cannot approve "${existing.productName || existing.code}". Missing required compliance data: ${missing.join(', ')}`
          });
        }
        nextApproved = true;
        nextStatus = 'verified';
        nextIsActive = body.isActive !== undefined ? Boolean(body.isActive) : true;
        nextRejectionReason = '';
        auditAction = 'product_approved';
      } else if (isRejectAction) {
        nextRejectionReason = String(body.rejectionReason || body.reason || body.approvalNotes || '').trim();
        if (!nextRejectionReason) {
          return sendJson(res, 400, {
            success: false,
            error: 'A rejection reason is required when rejecting a product.'
          });
        }
        nextApproved = false;
        nextStatus = 'rejected';
        nextIsActive = body.isActive !== undefined ? Boolean(body.isActive) : false;
        auditAction = 'product_rejected';
      } else if (isRevokeAction) {
        nextApproved = false;
        nextStatus = 'pending_verification';
        nextRejectionReason = '';
        auditAction = 'verification_revoked';
      }

      const reasonNote = String(
        nextRejectionReason || body.reason || body.approvalNotes || existing.approvalNotes || 'Compliance update'
      ).trim();

      const setData = {
        productName: updatedCandidate.productName,
        name: updatedCandidate.productName,
        category: updatedCandidate.category,
        material: updatedCandidate.category,
        safetyInstructions: updatedCandidate.safetyInstructions,
        usageWarnings: updatedCandidate.usageWarnings,
        manufacturer: updatedCandidate.manufacturer,
        packSize: updatedCandidate.packSize,
        pieces: updatedCandidate.pieces,
        isActive: nextIsActive,
        active: nextIsActive,
        isApprovedForSale: nextApproved,
        approvalStatus: nextStatus,
        rejectionReason: nextRejectionReason,
        approvalNotes: reasonNote,
        approvedBy: nextApproved ? admin.email || admin.uid : '',
        approvedAt: nextApproved ? now : null,
        rejectedBy: nextStatus === 'rejected' ? admin.email || admin.uid : '',
        rejectedAt: nextStatus === 'rejected' ? now : null,
        updatedAt: now
      };

      await productsCollection.updateOne({ _id: existing._id }, { $set: setData });

      await productAuditCollection.insertOne({
        productCode: existing.code,
        productName: updatedCandidate.productName || existing.name,
        action: auditAction,
        previousState: {
          isActive: existing.isActive,
          isApprovedForSale: existing.isApprovedForSale,
          approvalStatus: existing.approvalStatus
        },
        newState: {
          isActive: nextIsActive,
          isApprovedForSale: nextApproved,
          approvalStatus: nextStatus
        },
        reason: reasonNote,
        changedBy: admin.email || admin.uid,
        changedAt: now
      });

      const updated = await productsCollection.findOne({ _id: existing._id });
      return sendJson(res, 200, { success: true, product: updated });
    } catch (err) {
      console.error('[POST /api/admin/products/compliance] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/products/delete or DELETE /api/admin/products/:code -> Delete product + log audit (ADMIN ONLY)
  const prodDeleteParamCode =
    method === 'DELETE' && adminProdParamCode ? adminProdParamCode : '';
  if (
    (pathname === '/api/admin/products/delete' && (isWriteMethod || method === 'DELETE')) ||
    (method === 'DELETE' && (pathname === '/api/admin/products' || prodDeleteParamCode))
  ) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection || !productAuditCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const body = await parseBody(req);
      const identifier = String(body.code || prodDeleteParamCode || body.id || body.firestoreId || '').trim();
      const existing = await findAdminProductRecord(identifier, body);
      if (existing) {
        await productsCollection.deleteOne({ _id: existing._id });
        await productAuditCollection.insertOne({
          productCode: existing.code,
          productName: existing.productName || existing.name,
          action: 'product_deleted',
          previousState: { isActive: existing.isActive, isApprovedForSale: existing.isApprovedForSale },
          newState: null,
          reason: 'Deleted from Admin Dashboard',
          changedBy: admin.email || admin.uid,
          changedAt: new Date()
        });
      }
      return sendJson(res, 200, { success: true });
    } catch (err) {
      console.error('[POST /api/admin/products/delete] Error:', err);
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/products/delete-all -> Delete all products + log audit (ADMIN ONLY)
  if (pathname === '/api/admin/products/delete-all' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productsCollection || !productAuditCollection) {
      return sendJson(res, 503, { success: false, error: 'Database not connected' });
    }
    try {
      const del = await productsCollection.deleteMany({});
      await productAuditCollection.insertOne({
        productCode: 'ALL',
        productName: 'Bulk Delete',
        action: 'bulk_delete',
        previousState: null,
        newState: { deletedCount: del.deletedCount },
        reason: 'Bulk delete from Admin Dashboard',
        changedBy: admin.email || admin.uid,
        changedAt: new Date()
      });
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/products/audit -> Audit trail of product approval/activation changes (ADMIN ONLY)
  if (pathname === '/api/admin/products/audit' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!productAuditCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const logs = await productAuditCollection.find({}).sort({ changedAt: -1 }).limit(150).toArray();
      return sendJson(res, 200, { success: true, logs });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/cloudinary-signature -> Server-side Cloudinary upload signing (no secret in client JS!)
  if (pathname === '/api/admin/cloudinary-signature' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME || 'tci2igsn';
    const apiKey = process.env.CLOUDINARY_API_KEY || '';
    const apiSecret = process.env.CLOUDINARY_API_SECRET || '';
    const folder = process.env.CLOUDINARY_FOLDER || 'vel agencies';

    if (!apiKey || !apiSecret) {
      return sendJson(res, 200, {
        success: false,
        fallbackAvailable: true,
        storage: 'mongodb',
        message: 'Cloudinary credentials not configured; storing media in MongoDB Atlas.'
      });
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const sigBase = folder ? `folder=${folder}&timestamp=${timestamp}${apiSecret}` : `timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(sigBase).digest('hex');
    return sendJson(res, 200, {
      success: true,
      cloudName,
      apiKey,
      folder,
      timestamp,
      signature
    });
  }

  // POST /api/admin/media -> Safe fallback image upload stored in MongoDB when Cloudinary env isn't set
  if (pathname === '/api/admin/media' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!mediaCollection) return sendJson(res, 503, { success: false, error: 'Database not connected' });
    try {
      const body = await parseBody(req, 6 * 1024 * 1024);
      const { filename, mimeType, dataBase64 } = body;
      const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
      if (!dataBase64 || !mimeType || !allowedTypes.includes(mimeType.toLowerCase())) {
        return sendJson(res, 400, { success: false, error: 'Only PNG, JPG, or WEBP images are allowed.' });
      }
      const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
      const sizeBytes = Buffer.byteLength(cleanB64, 'base64');
      if (sizeBytes > 4 * 1024 * 1024) {
        return sendJson(res, 400, { success: false, error: 'Image must be 4 MB or smaller.' });
      }
      const insertRes = await mediaCollection.insertOne({
        filename: String(filename || 'product-image').trim(),
        mimeType: mimeType.toLowerCase(),
        size: sizeBytes,
        dataBase64: cleanB64,
        uploadedBy: admin.email || admin.uid,
        uploadedAt: new Date()
      });
      return sendJson(res, 201, {
        success: true,
        url: `/api/media/${insertRes.insertedId}`,
        publicId: `mongo:${insertRes.insertedId}`
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // ═══════════════════════════════════════════
  // CATEGORIES API (GET public, writes ADMIN ONLY)
  // ═══════════════════════════════════════════
  if (pathname === '/api/categories' && req.method === 'GET') {
    if (!categoriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const categories = await categoriesCollection.find({}).sort({ name: 1 }).toArray();
      return sendJson(res, 200, { success: true, count: categories.length, categories });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  if (pathname === '/api/categories' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!categoriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const name = (body.name || '').trim();
      let slug = (body.slug || '').trim().toLowerCase();
      const description = (body.description || '').trim();
      if (!name) return sendJson(res, 400, { success: false, error: 'Category name is required' });
      if (!slug) slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

      const existing = await categoriesCollection.findOne({
        $or: [
          { name: { $regex: '^' + name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '$', $options: 'i' } },
          { slug }
        ]
      });
      if (existing) return sendJson(res, 409, { success: false, error: 'Category with this name or slug already exists' });

      const doc = { name, slug, description, createdAt: new Date(), updatedAt: new Date() };
      const result = await categoriesCollection.insertOne(doc);
      return sendJson(res, 201, { success: true, category: { ...doc, _id: result.insertedId } });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  const catParamMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
  const catParamId =
    catParamMatch && catParamMatch[1] !== 'update' && catParamMatch[1] !== 'delete'
      ? decodeURIComponent(catParamMatch[1])
      : '';

  if ((pathname === '/api/categories/update' || catParamId) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!categoriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || catParamId;
      const { name, slug, description } = body;
      if (!id || !name) return sendJson(res, 400, { success: false, error: 'Category ID and name are required' });
      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { slug: id }; }
      const existing = await categoriesCollection.findOne(filter);
      if (!existing) return sendJson(res, 404, { success: false, error: 'Category not found' });
      const cleanSlug = (slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')).trim();

      const dup = await categoriesCollection.findOne({
        _id: { $ne: existing._id },
        $or: [
          { name: { $regex: '^' + name.trim().replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '$', $options: 'i' } },
          { slug: cleanSlug }
        ]
      });
      if (dup) return sendJson(res, 409, { success: false, error: 'Another category with this name or slug already exists' });

      await categoriesCollection.updateOne({ _id: existing._id }, {
        $set: { name: name.trim(), slug: cleanSlug, description: (description || '').trim(), updatedAt: new Date() }
      });
      return sendJson(res, 200, { success: true });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  if (
    (pathname === '/api/categories/delete' && (isWriteMethod || method === 'DELETE')) ||
    (method === 'DELETE' && (pathname === '/api/categories' || catParamId))
  ) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!categoriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || catParamId;
      const slug = body.slug;
      let filter;
      if (id) {
        try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { slug: id }; }
      } else if (slug) {
        filter = { slug };
      } else {
        return sendJson(res, 400, { success: false, error: 'Missing category id or slug' });
      }
      const del = await categoriesCollection.deleteOne(filter);
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // ═══════════════════════════════════════════
  // CRACKER TYPES API (GET public, writes ADMIN ONLY)
  // ═══════════════════════════════════════════
  if (pathname === '/api/types' && req.method === 'GET') {
    if (!typesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const types = await typesCollection.find({}).sort({ name: 1 }).toArray();
      return sendJson(res, 200, { success: true, count: types.length, types });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  if (pathname === '/api/types' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!typesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const name = (body.name || '').trim();
      let slug = (body.slug || '').trim().toLowerCase();
      const categorySlug = (body.categorySlug || body.category || '').trim();
      const description = (body.description || '').trim();
      if (!name) return sendJson(res, 400, { success: false, error: 'Cracker type name is required' });
      if (!slug) slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

      const existing = await typesCollection.findOne({
        $or: [
          { name: { $regex: '^' + name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '$', $options: 'i' } },
          { slug }
        ]
      });
      if (existing) return sendJson(res, 409, { success: false, error: 'Cracker type with this name or slug already exists' });

      const doc = { name, slug, categorySlug, description, createdAt: new Date(), updatedAt: new Date() };
      const result = await typesCollection.insertOne(doc);
      return sendJson(res, 201, { success: true, type: { ...doc, _id: result.insertedId } });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  const typeParamMatch = pathname.match(/^\/api\/types\/([^/]+)$/);
  const typeParamId =
    typeParamMatch && typeParamMatch[1] !== 'update' && typeParamMatch[1] !== 'delete'
      ? decodeURIComponent(typeParamMatch[1])
      : '';

  if ((pathname === '/api/types/update' || typeParamId) && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!typesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || typeParamId;
      const { name, slug, categorySlug, description } = body;
      if (!id || !name) return sendJson(res, 400, { success: false, error: 'Type ID and name are required' });
      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { slug: id }; }
      const existing = await typesCollection.findOne(filter);
      if (!existing) return sendJson(res, 404, { success: false, error: 'Cracker type not found' });
      const cleanSlug = (slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')).trim();

      const dup = await typesCollection.findOne({
        _id: { $ne: existing._id },
        $or: [
          { name: { $regex: '^' + name.trim().replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '$', $options: 'i' } },
          { slug: cleanSlug }
        ]
      });
      if (dup) return sendJson(res, 409, { success: false, error: 'Another cracker type with this name or slug already exists' });

      await typesCollection.updateOne({ _id: existing._id }, {
        $set: {
          name: name.trim(),
          slug: cleanSlug,
          categorySlug: (categorySlug || '').trim(),
          description: (description || '').trim(),
          updatedAt: new Date()
        }
      });
      return sendJson(res, 200, { success: true });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  if (
    (pathname === '/api/types/delete' && (isWriteMethod || method === 'DELETE')) ||
    (method === 'DELETE' && (pathname === '/api/types' || typeParamId))
  ) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!typesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = body.id || typeParamId;
      const slug = body.slug;
      let filter;
      if (id) {
        try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { slug: id }; }
      } else if (slug) {
        filter = { slug };
      } else {
        return sendJson(res, 400, { success: false, error: 'Missing type id or slug' });
      }
      const del = await typesCollection.deleteOne(filter);
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // ═══════════════════════════════════════════
  // GLOBAL FESTIVE OFFER SETTINGS API
  // ═══════════════════════════════════════════
  if (pathname === '/api/settings/offer' && req.method === 'GET') {
    if (!settingsCollection) {
      return sendJson(res, 200, {
        success: true,
        offer: {
          enabled: true,
          percentage: 80,
          title: 'Diwali Mega Bumper Offer',
          banner: '💥 Diwali Mega Bumper Sale: Flat 80% OFF on all crackers! Factory Direct Prices.'
        }
      });
    }
    try {
      const doc = await settingsCollection.findOne({ key: 'global_offer' });
      if (doc) return sendJson(res, 200, { success: true, offer: doc });
      const defaultOffer = {
        key: 'global_offer',
        enabled: true,
        percentage: 80,
        title: 'Diwali Mega Bumper Offer',
        banner: '💥 Diwali Mega Bumper Sale: Flat 80% OFF on all crackers! Factory Direct Prices.',
        updatedAt: new Date()
      };
      await settingsCollection.insertOne(defaultOffer);
      return sendJson(res, 200, { success: true, offer: defaultOffer });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  if (pathname === '/api/settings/offer' && isWriteMethod) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!settingsCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : true;
      let percentage = parseInt(body.percentage, 10);
      if (isNaN(percentage) || percentage < 0 || percentage > 99) percentage = 80;
      const title = (body.title || 'Diwali Mega Bumper Offer').trim();
      const banner = (body.banner || `💥 Diwali Mega Bumper Sale: Flat ${percentage}% OFF on all crackers! Direct Factory Prices.`).trim();

      const updateData = {
        key: 'global_offer',
        enabled,
        percentage,
        title,
        banner,
        updatedBy: admin.email || admin.uid,
        updatedAt: new Date()
      };
      await settingsCollection.updateOne({ key: 'global_offer' }, { $set: updateData }, { upsert: true });
      return sendJson(res, 200, {
        success: true,
        message: `Storewide offer set to ${percentage}% OFF successfully.`,
        offer: updateData
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // ═══════════════════════════════════════════
  // ENQUIRIES & NEWSLETTER APIs (MongoDB Atlas)
  // ═══════════════════════════════════════════

  // POST /api/enquiries -> Save product enquiry or contact form message into MongoDB Atlas (PUBLIC)
  if (pathname === '/api/enquiries' && req.method === 'POST') {
    if (!enquiriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const type = String(body.type || 'contact').trim().toLowerCase();
      const name = String(body.name || body.customerName || '').trim();
      const phone = String(body.phone || '').trim();
      const email = String(body.email || '').trim();
      const message = String(body.message || '').trim();
      const productName = String(body.productName || '').trim();
      const productCode = String(body.productCode || '').trim();

      if (!name) {
        return sendJson(res, 400, { success: false, error: 'Customer name is required.' });
      }
      if (type === 'product' && !phone) {
        return sendJson(res, 400, { success: false, error: 'Phone number is required for product enquiries.' });
      }
      if (type === 'contact' && !email && !phone) {
        return sendJson(res, 400, { success: false, error: 'Email or phone number is required.' });
      }

      const now = new Date();
      const doc = {
        type,
        name,
        customerName: name,
        phone,
        email,
        message,
        productName,
        productCode,
        createdAt: now,
        updatedAt: now
      };
      const result = await enquiriesCollection.insertOne(doc);
      return sendJson(res, 201, {
        success: true,
        enquiry: { ...doc, _id: result.insertedId }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/enquiries -> List all enquiries stored in MongoDB Atlas (ADMIN ONLY)
  if (pathname === '/api/admin/enquiries' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!enquiriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const type = String(urlObj.searchParams.get('type') || '').trim().toLowerCase();
      const filter = type && type !== 'all' ? { type } : {};
      const enquiries = await enquiriesCollection.find(filter).sort({ createdAt: -1 }).limit(500).toArray();
      return sendJson(res, 200, { success: true, count: enquiries.length, enquiries });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/enquiries/delete or DELETE /api/admin/enquiries/:id -> Delete one enquiry (ADMIN ONLY)
  const enquiryDeleteMatch = method === 'DELETE' ? pathname.match(/^\/api\/admin\/enquiries\/([^/]+)$/) : null;
  if ((pathname === '/api/admin/enquiries/delete' && (isWriteMethod || method === 'DELETE')) || enquiryDeleteMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!enquiriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = String(body.id || (enquiryDeleteMatch ? decodeURIComponent(enquiryDeleteMatch[1]) : '')).trim();
      if (!id) return sendJson(res, 400, { success: false, error: 'Missing enquiry id' });
      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { id }; }
      const del = await enquiriesCollection.deleteOne(filter);
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/enquiries/delete-all -> Clear all enquiries from MongoDB Atlas (ADMIN ONLY)
  if (pathname === '/api/admin/enquiries/delete-all' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!enquiriesCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const del = await enquiriesCollection.deleteMany({});
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/newsletter -> Subscribe email into MongoDB Atlas (PUBLIC)
  if (pathname === '/api/newsletter' && req.method === 'POST') {
    if (!newsletterCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { success: false, error: 'Please enter a valid email address.' });
      }
      const existing = await newsletterCollection.findOne({ email });
      const now = new Date();
      if (existing) {
        await newsletterCollection.updateOne({ _id: existing._id }, { $set: { updatedAt: now } });
        return sendJson(res, 200, { success: true, alreadySubscribed: true, subscriber: existing });
      }
      const doc = { email, createdAt: now, updatedAt: now };
      const result = await newsletterCollection.insertOne(doc);
      return sendJson(res, 201, {
        success: true,
        alreadySubscribed: false,
        subscriber: { ...doc, _id: result.insertedId }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // GET /api/admin/newsletter -> List newsletter subscribers from MongoDB Atlas (ADMIN ONLY)
  if (pathname === '/api/admin/newsletter' && req.method === 'GET') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!newsletterCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const subscribers = await newsletterCollection.find({}).sort({ createdAt: -1 }).limit(500).toArray();
      return sendJson(res, 200, { success: true, count: subscribers.length, subscribers });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/newsletter/delete or DELETE /api/admin/newsletter/:id -> Delete subscriber (ADMIN ONLY)
  const newsletterDeleteMatch = method === 'DELETE' ? pathname.match(/^\/api\/admin\/newsletter\/([^/]+)$/) : null;
  if ((pathname === '/api/admin/newsletter/delete' && (isWriteMethod || method === 'DELETE')) || newsletterDeleteMatch) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!newsletterCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const body = await parseBody(req);
      const id = String(body.id || (newsletterDeleteMatch ? decodeURIComponent(newsletterDeleteMatch[1]) : '')).trim();
      if (!id) return sendJson(res, 400, { success: false, error: 'Missing subscriber id' });
      let filter;
      try { filter = { _id: new ObjectId(id) }; } catch (e) { filter = { email: id.toLowerCase() }; }
      const del = await newsletterCollection.deleteOne(filter);
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // POST /api/admin/newsletter/delete-all -> Clear all newsletter subscribers (ADMIN ONLY)
  if (pathname === '/api/admin/newsletter/delete-all' && req.method === 'POST') {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!newsletterCollection) return sendJson(res, 503, { success: false, error: 'MongoDB database not connected' });
    try {
      const del = await newsletterCollection.deleteMany({});
      return sendJson(res, 200, { success: true, deleted: del.deletedCount });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: err.message });
    }
  }

  // Unknown API route -> 404 JSON
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return sendJson(res, 404, { success: false, error: 'API endpoint not found: ' + pathname });
  }

  // ═══════════════════════════════════════════
  // STATIC FILE SERVING & CLEAN SPA ROUTE FALLBACK
  // ═══════════════════════════════════════════
  let reqPath = decodeURI(pathname);
  if (reqPath.startsWith('/frontend/')) {
    reqPath = reqPath.substring('/frontend'.length);
  } else if (reqPath === '/frontend') {
    reqPath = '/';
  }

  if (reqPath === '/admin' || reqPath === '/admin/' || reqPath === '/admin/login' || reqPath === '/admin/login.html') {
    reqPath = '/admin/index.html';
  }

  const safeJoin = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(ROOT, safeJoin);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  // SPA Clean Route fallback for storefront pages (e.g. /refund-cancellation-policy, /licence-information, /product/CRK-001)
  const spaPrefixes = [
    '/about',
    '/collections',
    '/catalog',
    '/contact',
    '/licence-information',
    '/refund-cancellation-policy',
    '/privacy',
    '/privacy-policy',
    '/terms',
    '/terms-and-conditions',
    '/safety-information',
    '/shipping',
    '/shipping-delivery-policy',
    '/faq',
    '/product'
  ];
  const isSpaRoute =
    reqPath === '/' ||
    spaPrefixes.some((prefix) => reqPath === prefix || reqPath.startsWith(prefix + '/'));

  if (!fs.existsSync(filePath) && isSpaRoute) {
    filePath = path.join(ROOT, 'index.html');
  }

  await new Promise((resolve) => {
    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.status(404).type('text/plain').send('404 Not Found: ' + reqPath);
        return resolve();
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.status(200).setHeader('Content-Type', contentType);
      const stream = fs.createReadStream(filePath);
      stream.on('end', resolve);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).type('text/plain').send('Internal file read error');
        } else {
          res.end();
        }
        resolve();
      });
      stream.pipe(res);
    });
  });
  } catch (err) {
    console.error('[Express Request Handler Error]', err);
    if (!res.headersSent) {
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        return sendJson(res, 500, {
          success: false,
          error: IS_PRODUCTION ? 'Internal server error' : (err.message || 'Internal server error')
        });
      }
      res.status(500).type('text/plain; charset=UTF-8').send('Internal server error');
    }
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers applied on every response
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (IS_PRODUCTION) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Concise HTTP request logger (never logs secrets, Authorization headers, or payloads)
app.use((req, res, next) => {
  const startMs = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - startMs;
    if (IS_PRODUCTION || String(req.originalUrl || '').startsWith('/api')) {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
    }
  });
  next();
});

const corsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    const corsErr = new Error('Origin not allowed by CORS policy');
    corsErr.statusCode = 403;
    return callback(corsErr);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
app.use(express.json({ limit: '7mb' }));

app.use((req, res, next) => routeRequestHandler(req, res).catch(next));

// Express centralized error-handling middleware (CORS, malformed JSON, payload limit, unexpected faults)
app.use((err, req, res, next) => {
  if (!err) return next();
  const isApi = String(req.originalUrl || req.url || '').startsWith('/api');
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request payload' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: 'Request payload too large' });
  }
  const status = Number(err.statusCode || err.status) || 500;
  console.error('[Express Error]', status, err.message || 'Unhandled error');
  if (isApi || status === 403) {
    return res.status(status).json({
      success: false,
      error: status >= 500 && IS_PRODUCTION ? 'Internal server error' : (err.message || 'Server error')
    });
  }
  return res.status(status).type('text/plain; charset=UTF-8').send(status >= 500 ? 'Internal server error' : err.message);
});

const server = http.createServer(app);

async function shutdownGracefully(signal) {
  console.log(`Received ${signal}; shutting down Vel Agencies backend...`);
  try {
    await new Promise((resolve) => server.close(resolve));
    if (mongoClient) {
      await mongoClient.close().catch(() => {});
    }
  } finally {
    process.exit(0);
  }
}

if (require.main === module) {
  const envReport = validateEnvironment();
  console.log(`Environment mode: ${envReport.environment}`);
  console.log(`Trusted CORS origins: ${envReport.allowedOrigins.join(', ')}`);
  envReport.warnings.forEach((w) => console.warn('[Env Warning]', w));
  if (!envReport.ok) {
    envReport.errors.forEach((e) => console.error('[Env Error]', e));
    if (IS_PRODUCTION) {
      process.exit(1);
    }
  }

  process.on('SIGINT', () => shutdownGracefully('SIGINT'));
  process.on('SIGTERM', () => shutdownGracefully('SIGTERM'));

  initMongo().then((connected) => {
    if (!connected) {
      console.warn('Starting API without MongoDB; health will report degraded status until the database reconnects.');
    }

    const handleListenError = (err) => {
      console.error('[Server Startup Error]', err.message || err);
      process.exit(1);
    };
    server.once('error', handleListenError);
    server.listen(PORT, '0.0.0.0', () => {
      server.removeListener('error', handleListenError);
      console.log(`Express server running on port ${PORT}`);
      if (!IS_PRODUCTION) {
        console.log(`Local storefront: http://localhost:${PORT}/`);
        console.log(`Local admin panel: http://localhost:${PORT}/admin/`);
      }
    });
  }).catch((err) => {
    console.error('[Server Startup Error] MongoDB initialization failed:', err.message || err);
    process.exit(1);
  });
} else {
  initMongo().catch(() => {});
}

server.app = app;
server.handler = app;
server.helpers = {
  calculateVerifiedCheckout,
  validateDeliveryLocation,
  normalizeProductRecord,
  validateProductReadyForApproval,
  verifyFirebaseIdToken,
  ensureMongo,
  validateEnvironment,
  getAllowedCorsOrigins,
  isOriginAllowed
};

module.exports = server;
