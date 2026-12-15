const fs = require('fs');
const path = require('path');
const http = require('http');

const frontendRoot = path.join(__dirname, 'frontend');
const adminRoot = path.join(frontendRoot, 'admin');

function checkAssets(root, label) {
  const htmlPath = path.join(root, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    return { label, errors: [`Missing ${htmlPath}`] };
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  const cssFiles = (html.match(/href="([^"]+\.css)"/g) || []).map((m) => m.slice(6, -1));
  const jsFiles = (html.match(/src="([^"]+\.js)"/g) || []).map((m) => m.slice(5, -1));
  const imgRefs = new Set();
  [...html.matchAll(/(?:src|href)="(images\/[^"]+)"/g)].forEach((m) => imgRefs.add(m[1]));

  const errors = [];
  [...cssFiles, ...jsFiles].filter((rel) => !rel.startsWith('http')).forEach((rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) errors.push(`Missing ${rel}`);
  });
  imgRefs.forEach((rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) errors.push(`Missing ${rel}`);
  });
  return { label, errors, assetCount: imgRefs.size + cssFiles.length + jsFiles.length };
}

function checkPages() {
  const html = fs.readFileSync(path.join(frontendRoot, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(frontendRoot, 'css/style.css'), 'utf8');
  const pageIds = [
    'home', 'about', 'collections', 'catalog', 'product', 'contact',
    'licence-information', 'refund-cancellation-policy', 'safety-information',
    'privacy', 'terms', 'shipping', 'faq'
  ];
  const missingPages = pageIds.filter((p) => !html.includes(`id="page-${p}"`));
  const cssImages = [...css.matchAll(/url\(['"]?\.\.\/images\/([^'"]+)['"]?\)/g)].map((m) => m[1]);
  const missingCssImages = cssImages.filter((name) => !fs.existsSync(path.join(frontendRoot, 'images', name)));
  const deadLinks = (html.match(/href="#"/g) || []).length;
  return { pageIds, missingPages, missingCssImages, deadLinks };
}

function checkComplianceContent() {
  const html = fs.readFileSync(path.join(frontendRoot, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(frontendRoot, 'js/main.js'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(adminRoot, 'index.html'), 'utf8');
  const cloudCfg = fs.readFileSync(path.join(adminRoot, 'js/cloudinary-config.js'), 'utf8');
  const serverJs = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

  const errors = [];

  // 1. PESO Licence details
  if (!html.includes('M/s. VEL AGENCIES') || !html.includes('E/SC/TN/24/717') || !html.includes('E60760')) {
    errors.push('Missing PESO licence details in frontend/index.html');
  }

  // 2. Refund policy 11 sections check
  if (!html.includes('10. Refund Timeline') || !html.includes('11. Contact Information')) {
    errors.push('Missing structured Refund & Cancellation Policy sections');
  }

  // 3. Legal notice & hazard disclaimer initial strings
  if (!mainJs.includes('Sale, purchase, transportation and delivery of fireworks are subject to applicable Central and State laws')) {
    errors.push('Missing legal sales & delivery notice in main.js');
  }
  if (!mainJs.includes('WARNING: Fireworks are hazardous products.')) {
    errors.push('Missing hazard disclaimer in main.js');
  }

  // 4. Footer links check
  const requiredFooterLinks = [
    'About Us', 'Contact Us', 'Licence Information', 'Refund &amp; Cancellation Policy',
    'Privacy Policy', 'Terms &amp; Conditions', 'Fireworks Safety Information', 'Shipping &amp; Delivery Policy'
  ];
  requiredFooterLinks.forEach((lbl) => {
    if (!html.includes(lbl)) errors.push(`Missing footer link: ${lbl}`);
  });

  // 5. Security check: no CLOUDINARY_API_SECRET in client-side JS
  if (cloudCfg.includes('CLOUDINARY_API_SECRET') && !cloudCfg.includes('never in browser-side')) {
    errors.push('Client-side cloudinary-config.js must not expose CLOUDINARY_API_SECRET');
  }
  if (/CLOUDINARY_API_SECRET\s*=/.test(cloudCfg)) {
    errors.push('CLOUDINARY_API_SECRET assignment detected in client-side cloudinary-config.js');
  }

  // 6. Admin compliance tabs check
  ['tabLicence', 'tabPolicies', 'tabDelivery', 'tabProductCompliance'].forEach((tabId) => {
    if (!adminHtml.includes(tabId)) errors.push(`Missing admin tab: ${tabId}`);
  });

  // 7. Server-side validation & auth checks
  if (!serverJs.includes('requireAdmin') || !serverJs.includes('calculateVerifiedCheckout')) {
    errors.push('Missing server-side admin auth or verified checkout logic');
  }

  // 8. Mirror sync check
  const syncPairs = [
    ['frontend/index.html', 'index.html'],
    ['frontend/css/style.css', 'css/style.css'],
    ['frontend/js/main.js', 'js/main.js'],
    ['frontend/js/api-client.js', 'js/api-client.js'],
    ['frontend/js/firebase-config.js', 'js/firebase-config.js'],
    ['frontend/js/api-client.js', 'frontend/admin/js/api-client.js'],
    ['frontend/admin/index.html', 'admin/index.html'],
    ['frontend/admin/css/admin.css', 'admin/css/admin.css'],
    ['frontend/admin/js/admin.js', 'admin/js/admin.js'],
    ['frontend/admin/js/api-client.js', 'admin/js/api-client.js'],
    ['frontend/admin/js/firebase-config.js', 'admin/js/firebase-config.js'],
    ['frontend/admin/js/cloudinary-config.js', 'admin/js/cloudinary-config.js']
  ];
  if (!fs.existsSync(path.join(__dirname, 'api/index.js'))) {
    errors.push('Missing Vercel serverless API entrypoint: api/index.js');
  }
  syncPairs.forEach(([src, dst]) => {
    const a = fs.readFileSync(path.join(__dirname, src), 'utf8');
    const b = fs.readFileSync(path.join(__dirname, dst), 'utf8');
    if (a !== b) errors.push(`Root mirror out of sync: ${src} !== ${dst}`);
  });

  return errors;
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body: body.slice(0, 200) }));
    }).on('error', reject);
  });
}

async function main() {
  console.log('=== Vel Agencies — Compliance & Project Test ===\n');

  const frontend = checkAssets(frontendRoot, 'frontend');
  const admin = checkAssets(adminRoot, 'admin');
  const pages = checkPages();
  const complianceErrors = checkComplianceContent();

  console.log('Frontend assets:', frontend.assetCount, frontend.errors.length ? 'FAIL' : 'OK');
  frontend.errors.forEach((e) => console.log('  -', e));

  console.log('Admin assets:', admin.assetCount, admin.errors.length ? 'FAIL' : 'OK');
  admin.errors.forEach((e) => console.log('  -', e));

  console.log('Pages:', pages.missingPages.length ? 'FAIL' : 'OK', pages.missingPages.join(', ') || `all ${pages.pageIds.length} present`);
  console.log('CSS background images missing:', pages.missingCssImages.length || 'none');
  if (pages.missingCssImages.length) pages.missingCssImages.forEach((i) => console.log('  -', i));
  console.log('Placeholder footer links (href="#"):', pages.deadLinks);

  const mainJs = fs.readFileSync(path.join(frontendRoot, 'js/main.js'), 'utf8');
  const requiredFns = [
    'navigate', 'toggleMobileMenu', 'goTesti', 'filterProducts', 'filterCatalog',
    'openEnquiry', 'submitEnquiry', 'submitContactForm', 'subscribeNewsletter',
    'openImagePreview', 'closeImagePreview', 'initRouting', 'openProductDetail',
    'refreshCheckoutQuote', 'openPolicyModal'
  ];
  const missingFns = requiredFns.filter((fn) => !mainJs.includes(`function ${fn}`));
  console.log('JS functions:', missingFns.length ? 'FAIL' : 'OK', missingFns.join(', ') || 'all present');

  const adminJs = fs.readFileSync(path.join(adminRoot, 'js/admin.js'), 'utf8');
  const adminFns = [
    'login', 'logout', 'loadProducts', 'renderGrid', 'openForm', 'saveProduct',
    'deleteProduct', 'switchTab', 'loadEnquiries', 'loadNewsletter',
    'loadLicenceAdmin', 'loadPoliciesAdmin', 'loadDeliveryAdmin', 'quickComplianceAction'
  ];
  const missingAdminFns = adminFns.filter((fn) => !adminJs.includes(`function ${fn}`));
  console.log('Admin JS functions:', missingAdminFns.length ? 'FAIL' : 'OK', missingAdminFns.join(', ') || 'all present');

  console.log('Compliance & sync checks:', complianceErrors.length ? 'FAIL' : 'OK');
  complianceErrors.forEach((e) => console.log('  -', e));

  try {
    const index = await httpGet('http://localhost:3456/');
    const refund = await httpGet('http://localhost:3456/refund-cancellation-policy');
    const licence = await httpGet('http://localhost:3456/licence-information');
    const adminPage = await httpGet('http://localhost:3456/admin/');
    console.log('\nHTTP (local server):');
    console.log('  /                           ->', index.status);
    console.log('  /refund-cancellation-policy ->', refund.status);
    console.log('  /licence-information        ->', licence.status);
    console.log('  /admin/                     ->', adminPage.status);
  } catch (err) {
    console.log('\nHTTP server not reachable:', err.message);
  }

  const firebaseJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'backend/firebase.json'), 'utf8'));
  const adminHostingPath = firebaseJson.hosting.find((h) => h.target === 'admin')?.public;
  const adminExistsAtHostingPath = adminHostingPath
    ? fs.existsSync(path.join(__dirname, 'backend', adminHostingPath, 'index.html'))
    : false;
  console.log('\nDeploy config:');
  console.log('  admin hosting path:', adminHostingPath, adminExistsAtHostingPath ? 'exists' : 'MISSING — fix firebase.json');

  const contactPhones = htmlMatch(/\+91[\d,\s]+/g, path.join(frontendRoot, 'index.html'));
  const waMatch = mainJs.match(/WHATSAPP_NUMBER = '(\d+)'/);
  console.log('\nWhatsApp config:', waMatch ? waMatch[1] : 'not set');
  console.log('Contact page phones:', contactPhones.join(' | '));

  const fail =
    frontend.errors.length ||
    admin.errors.length ||
    pages.missingPages.length ||
    pages.missingCssImages.length ||
    missingFns.length ||
    missingAdminFns.length ||
    complianceErrors.length ||
    !adminExistsAtHostingPath;

  console.log('\n=== RESULT:', fail ? 'ISSUES FOUND' : 'ALL LOCAL CHECKS PASSED', '===');
  process.exit(fail ? 1 : 0);
}

function htmlMatch(re, file) {
  const html = fs.readFileSync(file, 'utf8');
  return html.match(re) || [];
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
