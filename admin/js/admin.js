/* ═══════════════════════════════════════════════════════════════
   VEL AGENCIES — ADMIN PANEL & COMPLIANCE LOGIC
   Auth: Firebase Authentication (ID Token sent to protected backend APIs)
   Products: Synced between Firebase Firestore & MongoDB compliance catalog
   Images: Server-signed Cloudinary or protected MongoDB media fallback
═══════════════════════════════════════════════════════════════ */

let products = [];
let orders = [];
let categories = [];
let crackerTypes = [];
let enquiries = [];
let newsletterEntries = [];
let auditLogs = [];
let currentUploadedImage = null; // { url, publicId }
let currentLicenceData = {
  licensedEntity: 'M/s. VEL AGENCIES',
  licenceNumber: 'E/SC/TN/24/717',
  licenceReference: 'E60760',
  verificationStatus: 'pending_verification'
};
let currentPoliciesData = null;

/* ═══════════════════════════════════════
   AUTH, API RESPONSE HANDLER & PROTECTED FETCH
═══════════════════════════════════════ */
function setBackendStatusBanner(message, type) {
  const banner = document.getElementById('adminBackendStatusBanner');
  if (!banner) return;
  if (!message) {
    banner.style.display = 'none';
    banner.textContent = '';
    return;
  }
  banner.className = 'alert-banner ' + (type === 'warn' ? 'warn' : type === 'ok' ? 'ok' : 'err');
  banner.textContent = message;
  banner.style.display = 'block';
}

function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (typeof VelApi !== 'undefined' && VelApi && VelApi.buildMediaUrl) {
    return VelApi.buildMediaUrl(url);
  }
  return url;
}

async function safeParseApiJson(res, endpointLabel) {
  if (typeof VelApi !== 'undefined' && VelApi && VelApi.parseResponse) {
    return VelApi.parseResponse(res, endpointLabel);
  }
  const ct = res && res.headers && res.headers.get('content-type')
    ? String(res.headers.get('content-type')).toLowerCase()
    : '';
  const raw = typeof res.text === 'function' ? await res.text() : '';
  const trimmed = String(raw || '').trim().toLowerCase();
  if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || ct.includes('text/html')) {
    throw new Error(
      `Backend API returned HTML instead of JSON (HTTP ${res.status}) for ${endpointLabel || 'request'}.`
    );
  }
  if (!raw && typeof res.json === 'function') {
    return res.json();
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    throw new Error(`Invalid JSON received from ${endpointLabel || 'server'} (HTTP ${res.status}).`);
  }
}

async function publicApiFetch(url, options = {}) {
  if (typeof VelApi !== 'undefined' && VelApi && VelApi.requestRaw) {
    return VelApi.requestRaw(url, options);
  }
  try {
    return await fetch(url, options);
  } catch (err) {
    throw new Error('Backend server unreachable: ' + (err.message || 'Network error'));
  }
}

async function adminFetch(url, options = {}) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Admin session expired. Please sign in again with Firebase Authentication.');
  }
  const sendWithToken = async (forceRefresh) => {
    const token = await user.getIdToken(Boolean(forceRefresh));
    const headers = Object.assign({}, options.headers || {}, {
      Authorization: 'Bearer ' + token
    });
    if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (typeof VelApi !== 'undefined' && VelApi && VelApi.requestRaw) {
      return VelApi.requestRaw(url, Object.assign({}, options, { headers }));
    }
    try {
      return await fetch(url, Object.assign({}, options, { headers }));
    } catch (err) {
      throw new Error('Backend server unreachable: ' + (err.message || 'Network error'));
    }
  };

  let res = await sendWithToken(false);
  if (res && res.status === 401) {
    // Retry once with a freshly forced Firebase ID token in case the cached JWT expired
    res = await sendWithToken(true);
  }
  return res;
}

async function verifyBackendAdminSession(user) {
  try {
    const idToken = await user.getIdToken(true);
    const res = await adminFetch('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ idToken })
    });
    const data = await safeParseApiJson(res, '/api/admin/login');
    if (res.status === 401 || res.status === 403 || !res.ok || !data.success) {
      const err = new Error(data.error || `Firebase admin authorization failed (HTTP ${res.status})`);
      err.isAuthRejected = res.status === 401 || res.status === 403;
      throw err;
    }

    // Check MongoDB health cleanly
    const healthRes = await publicApiFetch('/api/health');
    const healthData = await safeParseApiJson(healthRes, '/api/health');
    if (healthData && healthData.dbConnected === false) {
      setBackendStatusBanner(
        'Backend connected, but MongoDB database is disconnected: ' +
          (healthData.dbError || 'Verify MONGODB_URI environment variable.'),
        'err'
      );
    } else {
      setBackendStatusBanner('');
    }
    return true;
  } catch (err) {
    if (err && err.isAuthRejected) {
      throw err;
    }
    setBackendStatusBanner(
      err.message || 'Backend server unreachable. Compliance updates, orders, and audit trail require the backend API.',
      'err'
    );
    return false;
  }
}

function formatFirebaseLoginError(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/invalid-email') return 'Please enter a valid admin email address.';
  if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') {
    return 'Invalid Firebase email or password. Ensure this user exists in Firebase Authentication (project velagencies-adc0b).';
  }
  if (code === 'auth/too-many-requests') return 'Too many failed login attempts. Wait a few minutes or reset the password in Firebase Console.';
  if (code === 'auth/network-request-failed') return 'Network error connecting to Firebase Authentication.';
  return 'Firebase login failed: ' + ((err && err.message) || 'Incorrect email or password.');
}

function login(e) {
  if (e && e.preventDefault) e.preventDefault();
  const email = document.getElementById('emailInput').value.trim();
  const password = document.getElementById('passwordInput').value;
  const errEl = document.getElementById('loginError');
  const loginBtn = document.getElementById('loginBtn') || document.querySelector('#loginScreen button');
  errEl.style.display = 'none';

  if (!email || !password) {
    errEl.textContent = 'Please enter your Firebase admin email and password.';
    errEl.style.display = 'block';
    return false;
  }

  if (typeof auth === 'undefined' || !auth || typeof auth.signInWithEmailAndPassword !== 'function') {
    errEl.textContent = 'Firebase Authentication SDK is not loaded.';
    errEl.style.display = 'block';
    return false;
  }

  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.textContent = 'Signing in via Firebase...';
  }

  auth.signInWithEmailAndPassword(email, password)
    .catch((err) => {
      errEl.textContent = formatFirebaseLoginError(err);
      errEl.style.display = 'block';
    })
    .finally(() => {
      if (loginBtn) {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Log In';
      }
    });
  return false;
}

function logout() {
  setBackendStatusBanner('');
  auth.signOut();
}

auth.onAuthStateChanged(async (user) => {
  if (user) {
    try {
      await verifyBackendAdminSession(user);
    } catch (authErr) {
      const errEl = document.getElementById('loginError');
      if (errEl) {
        errEl.textContent = authErr.message || 'This account is not authorized for admin access.';
        errEl.style.display = 'block';
      }
      await auth.signOut().catch(() => {});
      return;
    }

    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('appScreen').style.display = 'block';
    loadOrders();
    loadCategories();
    loadTypes();
    loadProducts();
    loadEnquiries();
    loadNewsletter();
    loadLicenceAdmin();
    loadPoliciesAdmin();
    loadDeliveryAdmin();
  } else {
    document.getElementById('loginScreen').style.display = 'block';
    document.getElementById('appScreen').style.display = 'none';
  }
});

/* ═══════════════════════════════════════
   TABS
═══════════════════════════════════════ */
function switchTab(tab) {
  const tabs = [
    'orders',
    'productCompliance',
    'products',
    'licence',
    'policies',
    'delivery',
    'categories',
    'types',
    'offers',
    'enquiries',
    'newsletter'
  ];
  tabs.forEach((t) => {
    const panel = document.getElementById(t + 'Panel');
    const tabBtn = document.getElementById('tab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (panel) panel.style.display = t === tab ? 'block' : 'none';
    if (tabBtn) tabBtn.classList.toggle('active', t === tab);
  });
  if (tab === 'orders') loadOrders();
  if (tab === 'productCompliance') {
    renderComplianceQueue();
    loadAuditLogs();
  }
  if (tab === 'products') renderGrid();
  if (tab === 'licence') loadLicenceAdmin();
  if (tab === 'policies') loadPoliciesAdmin();
  if (tab === 'delivery') loadDeliveryAdmin();
  if (tab === 'categories') loadCategories();
  if (tab === 'types') loadTypes();
  if (tab === 'offers') loadOfferSettings();
  if (tab === 'enquiries') renderEnquiries();
  if (tab === 'newsletter') renderNewsletter();
}

/* ═══════════════════════════════════════
   SHARED PRODUCT IDENTIFIER & COMPLIANCE HELPERS
═══════════════════════════════════════ */
function getProductKey(p) {
  if (!p) return '';
  return String(p.code || p.firestoreId || p.id || p._id || '').trim();
}

function findProductByKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return null;
  return products.find(
    (p) =>
      p.code === key ||
      p.sku === key ||
      p.id === key ||
      p.firestoreId === key ||
      (p._id && String(p._id) === key)
  ) || null;
}

function getFirestoreDocId(prod, fallbackBackend) {
  const candidate =
    (prod && (prod.firestoreId || prod.id)) ||
    (fallbackBackend && fallbackBackend.firestoreId) ||
    '';
  const mongoId =
    (prod && prod._id ? String(prod._id) : '') ||
    (fallbackBackend && fallbackBackend._id ? String(fallbackBackend._id) : '');
  if (!candidate || candidate === mongoId || /^[0-9a-fA-F]{24}$/.test(candidate)) {
    return prod && prod.firestoreId && prod.firestoreId !== mongoId ? prod.firestoreId : '';
  }
  return String(candidate);
}

function getComplianceStatusPill(p) {
  if (p && p.approvalStatus === 'rejected') {
    return '<span class="compliance-pill rejected">Rejected</span>';
  }
  if (p && p.isApprovedForSale === true) {
    return '<span class="compliance-pill verified">Verified</span>';
  }
  return '<span class="compliance-pill pending">Pending Verification</span>';
}

function getMissingComplianceFields(p) {
  const missing = [];
  const code = String(p.code || '').trim();
  const name = String(p.productName || p.name || '').trim();
  const mrp = Number(p.mrp || 0);
  const offer = Number(p.offerPrice || p.price || 0);
  const pack = String(p.packSize || p.pieces || '').trim();
  const cat = String(p.category || p.material || '').trim();
  const safety = String(p.safetyInstructions || '').trim();
  const warn = String(p.usageWarnings || '').trim();
  if (!code) missing.push('Product code');
  if (!name) missing.push('Product name');
  if (!(mrp > 0 || offer > 0)) missing.push('Valid price');
  if (!pack) missing.push('Quantity / Pack Size');
  if (!cat) missing.push('Category');
  if (!safety) missing.push('Applicable Safety Instructions');
  if (!warn) missing.push('Usage Warnings');
  return missing;
}

function showComplianceFeedback(message, type) {
  const level = type === 'err' ? 'err' : type === 'warn' ? 'warn' : 'ok';
  const banner = document.getElementById('complianceActionFeedback');
  if (banner) {
    banner.className = 'alert-banner ' + level;
    banner.textContent = message;
    banner.style.display = message ? 'block' : 'none';
  }
  let toast = document.getElementById('adminFloatingToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'adminFloatingToast';
    toast.style.cssText =
      'position:fixed;bottom:20px;right:20px;z-index:2000;max-width:420px;padding:12px 16px;border-radius:8px;' +
      'font-size:0.86rem;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.18);transition:opacity 0.2s ease;';
    document.body.appendChild(toast);
  }
  if (!message) {
    toast.style.display = 'none';
    return;
  }
  const palette =
    level === 'err'
      ? { bg: '#fef2f2', fg: '#991b1b', bd: '#fca5a5' }
      : level === 'warn'
      ? { bg: '#fffbeb', fg: '#92400e', bd: '#fcd34d' }
      : { bg: '#f0fdf4', fg: '#166534', bd: '#86efac' };
  toast.style.background = palette.bg;
  toast.style.color = palette.fg;
  toast.style.border = '1px solid ' + palette.bd;
  toast.textContent = message;
  toast.style.display = 'block';
  clearTimeout(window._adminToastTimer);
  window._adminToastTimer = setTimeout(() => {
    toast.style.display = 'none';
  }, 5000);
}

async function mirrorComplianceToFirestore(prod, updatedBackend) {
  const fsDocId = getFirestoreDocId(prod, updatedBackend);
  if (!fsDocId || typeof db === 'undefined') return;
  try {
    await db.collection('products').doc(fsDocId).set({
      active: updatedBackend.isActive,
      isActive: updatedBackend.isActive,
      isApprovedForSale: updatedBackend.isApprovedForSale,
      approvalStatus: updatedBackend.approvalStatus,
      rejectionReason: updatedBackend.rejectionReason || '',
      approvalNotes: updatedBackend.approvalNotes || '',
      packSize: updatedBackend.packSize || '',
      pieces: updatedBackend.packSize || '',
      safetyInstructions: updatedBackend.safetyInstructions || '',
      usageWarnings: updatedBackend.usageWarnings || '',
      manufacturer: updatedBackend.manufacturer || '',
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  } catch (fsErr) {
    console.warn('Firestore compliance mirror warning:', fsErr);
  }
}

/* ═══════════════════════════════════════
   PRODUCTS LOAD, SYNC & GRID RENDER
═══════════════════════════════════════ */
async function loadProducts() {
  try {
    let fsProducts = [];
    try {
      const snapshot = await db.collection('products').get();
      fsProducts = snapshot.docs.map((doc) => {
        const d = doc.data() || {};
        const resolvedCode = String(d.code || d.sku || doc.id).trim();
        return Object.assign({ id: doc.id, firestoreId: doc.id, code: resolvedCode }, d);
      });
    } catch (fsErr) {
      console.warn('Firestore products read failed, attempting backend catalog load:', fsErr);
    }

    // Sync Firestore records with MongoDB authoritative catalog (preserves compliance approvals, rejections & safety fields)
    let syncSuccess = false;
    try {
      const syncRes = await adminFetch('/api/admin/products/sync', {
        method: 'POST',
        body: JSON.stringify({ products: fsProducts })
      });
      const syncData = await safeParseApiJson(syncRes, '/api/admin/products/sync');
      if (!syncRes.ok || !syncData.success || !Array.isArray(syncData.products)) {
        throw new Error(syncData.error || `Backend sync failed (HTTP ${syncRes.status})`);
      }

      const byCode = new Map();
      const byFsId = new Map();
      syncData.products.forEach((mp) => {
        if (mp.code) byCode.set(String(mp.code), mp);
        if (mp.firestoreId) byFsId.set(String(mp.firestoreId), mp);
      });

      const usedMongoKeys = new Set();
      const mergedFromFs = fsProducts.map((fp) => {
        const mp = byCode.get(String(fp.code)) || byFsId.get(String(fp.firestoreId)) || byCode.get(String(fp.id));
        if (mp) {
          usedMongoKeys.add(String(mp.code || mp._id));
          return Object.assign({}, fp, mp, { id: fp.id, firestoreId: fp.firestoreId });
        }
        return fp;
      });

      // Include any MongoDB-only products (e.g. direct submissions without a Firestore doc)
      const mongoOnly = syncData.products
        .filter((mp) => !usedMongoKeys.has(String(mp.code || mp._id)))
        .map((mp) => Object.assign({}, mp, { id: mp.firestoreId || mp.code || String(mp._id || '') }));

      products = [...mergedFromFs, ...mongoOnly];
      syncSuccess = true;
    } catch (syncErr) {
      console.error('MongoDB product sync error:', syncErr);
      showComplianceFeedback('Backend sync warning: ' + syncErr.message + ' — showing local catalog.', 'warn');
    }

    if (!syncSuccess) {
      try {
        const fallbackRes = await adminFetch('/api/admin/products');
        const fallbackData = await safeParseApiJson(fallbackRes, '/api/admin/products');
        if (fallbackRes.ok && fallbackData.success && Array.isArray(fallbackData.products) && fallbackData.products.length > 0 && fsProducts.length === 0) {
          products = fallbackData.products.map((mp) =>
            Object.assign({}, mp, { id: mp.firestoreId || mp.code || String(mp._id || '') })
          );
        } else {
          products = fsProducts;
        }
      } catch (_) {
        products = fsProducts;
      }
    }

    renderGrid();
    renderComplianceQueue();
  } catch (err) {
    console.error('Failed to load products:', err);
    const gridEl = document.getElementById('grid');
    if (gridEl) {
      gridEl.innerHTML = '<div class="empty">Could not load products. Check your Firebase config and Firestore rules.</div>';
    }
    showComplianceFeedback('Failed to load products: ' + err.message, 'err');
  }
}

function renderGrid() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  const search = (document.getElementById('searchInput')?.value || '').toLowerCase();
  const material = document.getElementById('materialFilterAdmin')?.value || 'all';
  const type = document.getElementById('typeFilterAdmin')?.value || 'all';

  const filtered = products.filter((p) => {
    const matMatch = material === 'all' || p.material === material || p.category === material;
    const typeMatch = type === 'all' || p.type === type;
    const name = p.productName || p.name || '';
    const searchMatch = !search ||
      name.toLowerCase().includes(search) ||
      (p.code || '').toLowerCase().includes(search);
    return matMatch && typeMatch && searchMatch;
  });

  const countLabel = document.getElementById('countLabel');
  if (countLabel) countLabel.textContent = `${filtered.length} of ${products.length} products`;

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="empty">No products found.</div>';
    return;
  }

  grid.innerHTML = filtered.map((p) => {
    const name = p.productName || p.name || '';
    const pack = p.packSize || p.pieces || '';
    const mrpNum = Number(p.mrp) || Number(p.price) || 0;
    const offerNum = Number(p.offerPrice) || Number(p.price) || 0;
    const discPct = p.discountPercentage || (mrpNum > offerNum && mrpNum > 0 ? Math.round(((mrpNum - offerNum) / mrpNum) * 100) : 0);
    const priceDisplay = discPct > 0 ? `
      <div class="card-price-row">
        <span class="card-mrp">₹${mrpNum.toLocaleString('en-IN')}</span>
        <span class="card-offer">₹${offerNum.toLocaleString('en-IN')}</span>
        <span class="card-discount-badge">${discPct}% OFF</span>
      </div>
    ` : `
      <div class="card-price-row">
        <span class="card-offer">₹${offerNum.toLocaleString('en-IN')}</span>
      </div>
    `;

    const isAct = p.isActive !== false && p.active !== false;
    const statusPill = getComplianceStatusPill(p);
    const keyEnc = encodeURIComponent(getProductKey(p));

    return `
      <div class="card ${!isAct ? 'inactive' : ''}">
        <img src="${cloudinaryThumb(p.image, 400)}" alt="${escapeHtml(name)}" onerror="this.src='https://placehold.co/300x300?text=No+Image'">
        <div class="body">
          <div class="code">${escapeHtml(p.code)}${!isAct ? '<span class="badge-pill">Inactive</span>' : ''}${statusPill}</div>
          <div class="name">${escapeHtml(name)}</div>
          ${priceDisplay}
          <div class="meta">${escapeHtml(p.category || p.material || '')} &middot; ${escapeHtml(p.type || '')}${pack ? ' (' + escapeHtml(pack) + ')' : ''}</div>
          <div class="actions">
            <button type="button" class="secondary" data-key="${keyEnc}" onclick="openForm(decodeURIComponent(this.dataset.key))">Edit</button>
            <button type="button" class="danger" data-key="${keyEnc}" onclick="deleteProduct(decodeURIComponent(this.dataset.key))">Delete</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function calcAdminDiscount() {
  const mrpVal = parseFloat(document.getElementById('f_mrp')?.value) || 0;
  const offerVal = parseFloat(document.getElementById('f_price')?.value) || 0;
  const discInput = document.getElementById('f_discount');
  const errEl = document.getElementById('formError');
  if (!discInput) return;

  if (mrpVal > 0 && offerVal > 0) {
    if (offerVal > mrpVal) {
      if (errEl) {
        errEl.textContent = 'Offer Price cannot exceed MRP (Original Price).';
        errEl.style.display = 'block';
      }
      discInput.value = '0% OFF';
      return;
    } else if (errEl && errEl.textContent.includes('Offer Price cannot exceed')) {
      errEl.style.display = 'none';
    }
    const pct = Math.round(((mrpVal - offerVal) / mrpVal) * 100);
    discInput.value = pct > 0 ? `${pct}% OFF` : '0% OFF';
  } else {
    discInput.value = '0% OFF';
  }
}

function cloudinaryThumb(url, width) {
  if (!url || typeof url !== 'string') return 'https://placehold.co/300x300?text=No+Image';
  const resolved = resolveMediaUrl(url);
  if (resolved.indexOf('res.cloudinary.com') === -1 || resolved.indexOf('/upload/') === -1) return resolved;
  return resolved.replace('/upload/', '/upload/f_auto,q_auto,c_fill,w_' + (width || 400) + '/');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

/* ═══════════════════════════════════════
   PRODUCT FORM (ADD / EDIT WITH COMPLIANCE)
═══════════════════════════════════════ */
function syncApprovalFormVisibility(status) {
  const statusSelect = document.getElementById('f_approvalStatus');
  const approvedCb = document.getElementById('f_approvedForSale');
  const rejWrap = document.getElementById('rejectionReasonField');
  const activeCb = document.getElementById('f_active');
  if (statusSelect) statusSelect.value = status;
  if (approvedCb) approvedCb.checked = status === 'verified';
  if (rejWrap) rejWrap.style.display = status === 'rejected' ? 'block' : 'none';
  if (activeCb && status === 'rejected') activeCb.checked = false;
}

function onApprovedCheckboxChange() {
  const checked = document.getElementById('f_approvedForSale')?.checked;
  syncApprovalFormVisibility(checked ? 'verified' : 'pending_verification');
}

function onApprovalStatusSelectChange() {
  const status = document.getElementById('f_approvalStatus')?.value || 'pending_verification';
  syncApprovalFormVisibility(status);
}

function openForm(id) {
  document.getElementById('formError').style.display = 'none';
  document.getElementById('formBackdrop').style.display = 'flex';
  document.getElementById('imgPreview').style.display = 'none';
  document.getElementById('f_image').value = '';
  document.getElementById('uploadProgress').style.display = 'none';
  currentUploadedImage = null;

  if (id) {
    const p = findProductByKey(id);
    if (!p) {
      closeForm();
      showComplianceFeedback('Could not locate product "' + id + '" for editing.', 'err');
      return;
    }
    const fsId = getFirestoreDocId(p);
    document.getElementById('formTitle').textContent = 'Edit Cracker & Compliance Details';
    document.getElementById('productId').value = p.id || p.code || '';
    const fsHidden = document.getElementById('productFirestoreId');
    if (fsHidden) fsHidden.value = fsId;
    const origCodeHidden = document.getElementById('productOriginalCode');
    if (origCodeHidden) origCodeHidden.value = p.code || '';

    document.getElementById('f_code').value = p.code || '';
    document.getElementById('f_name').value = p.productName || p.name || '';
    document.getElementById('f_material').value = p.category || p.material || 'sparklers';
    document.getElementById('f_type').value = p.type || 'sparklers';
    const mrp = p.mrp || p.price || '';
    const offer = p.offerPrice || p.price || '';
    document.getElementById('f_mrp').value = mrp;
    document.getElementById('f_price').value = offer;
    calcAdminDiscount();
    document.getElementById('f_pieces').value = p.packSize || p.pieces || '';
    document.getElementById('f_manufacturer').value = p.manufacturer || '';
    document.getElementById('f_badge').value = p.badge || '';
    document.getElementById('f_description').value = p.description || '';
    document.getElementById('f_safetyInstructions').value = p.safetyInstructions || '';
    document.getElementById('f_usageWarnings').value = p.usageWarnings || '';
    const extraImgs = Array.isArray(p.images) ? p.images.filter((u) => u && u !== p.image) : [];
    document.getElementById('f_imagesExtra').value = extraImgs.join('\n');
    document.getElementById('f_active').checked = p.isActive !== false && p.active !== false;
    const status = p.approvalStatus === 'rejected'
      ? 'rejected'
      : p.isApprovedForSale === true
      ? 'verified'
      : 'pending_verification';
    syncApprovalFormVisibility(status);
    const rejEl = document.getElementById('f_rejectionReason');
    if (rejEl) rejEl.value = p.rejectionReason || '';
    document.getElementById('f_approvalNotes').value = p.approvalNotes || '';
    document.getElementById('saveBtn').textContent = 'Update Cracker';
    if (p.image) {
      document.getElementById('imgPreview').src = cloudinaryThumb(p.image, 400);
      document.getElementById('imgPreview').style.display = 'block';
      currentUploadedImage = { url: p.image, publicId: p.imagePublicId || '' };
    }
  } else {
    document.getElementById('formTitle').textContent = 'Add Cracker';
    document.getElementById('productForm').reset();
    document.getElementById('productId').value = '';
    const fsHidden = document.getElementById('productFirestoreId');
    if (fsHidden) fsHidden.value = '';
    const origCodeHidden = document.getElementById('productOriginalCode');
    if (origCodeHidden) origCodeHidden.value = '';
    document.getElementById('f_mrp').value = '';
    document.getElementById('f_price').value = '';
    document.getElementById('f_discount').value = '0% OFF';
    document.getElementById('f_active').checked = true;
    syncApprovalFormVisibility('pending_verification');
    const rejEl = document.getElementById('f_rejectionReason');
    if (rejEl) rejEl.value = '';
    document.getElementById('saveBtn').textContent = 'Save Cracker';
  }
}

function closeForm() {
  document.getElementById('formBackdrop').style.display = 'none';
}

function previewImage(e) {
  const file = e.target.files[0];
  if (!file) return;
  const preview = document.getElementById('imgPreview');
  preview.src = URL.createObjectURL(file);
  preview.style.display = 'block';
  uploadToCloudinary(file);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function uploadToCloudinary(file) {
  const progressWrap = document.getElementById('uploadProgress');
  const progressBar = document.getElementById('uploadProgressBar');
  const saveBtn = document.getElementById('saveBtn');
  const errEl = document.getElementById('formError');

  progressWrap.style.display = 'block';
  progressBar.style.width = '15%';
  saveBtn.disabled = true;
  saveBtn.textContent = 'Uploading image...';

  try {
    // Request server-side Cloudinary signature (no secret exposed in browser JS!)
    let sigRes = null;
    let sigData = {};
    try {
      sigRes = await adminFetch('/api/admin/cloudinary-signature', { method: 'POST' });
      sigData = await safeParseApiJson(sigRes, '/api/admin/cloudinary-signature');
    } catch (sigErr) {
      if (sigErr && sigErr.isHtmlResponse) throw sigErr;
    }

    if (sigRes && sigRes.ok && sigData.success) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('api_key', sigData.apiKey);
      formData.append('timestamp', sigData.timestamp);
      formData.append('signature', sigData.signature);
      if (sigData.folder) formData.append('folder', sigData.folder);

      const uploadResp = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `https://api.cloudinary.com/v1_1/${sigData.cloudName}/image/upload`);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            progressBar.style.width = Math.round((ev.loaded / ev.total) * 100) + '%';
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText));
          } else {
            const eData = JSON.parse(xhr.responseText || '{}');
            reject(new Error((eData.error && eData.error.message) || 'Cloudinary upload failed'));
          }
        };
        xhr.onerror = () => reject(new Error('Network error uploading image'));
        xhr.send(formData);
      });

      currentUploadedImage = { url: uploadResp.secure_url, publicId: uploadResp.public_id };
      progressBar.style.width = '100%';
      return currentUploadedImage;
    }

    // Fallback to protected backend MongoDB media upload when Cloudinary env isn't set
    const dataUrl = await fileToBase64(file);
    progressBar.style.width = '60%';
    const mediaRes = await adminFetch('/api/admin/media', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        dataBase64: dataUrl
      })
    });
    const mediaData = await safeParseApiJson(mediaRes, '/api/admin/media');
    if (!mediaRes.ok || !mediaData.success) {
      throw new Error(mediaData.error || 'Image upload failed');
    }
    currentUploadedImage = { url: mediaData.url, publicId: mediaData.publicId || '' };
    progressBar.style.width = '100%';
    return currentUploadedImage;
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || 'Image upload failed.';
      errEl.style.display = 'block';
    }
    throw err;
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save Cracker';
  }
}

async function saveProduct(e) {
  e.preventDefault();
  const errEl = document.getElementById('formError');
  errEl.style.display = 'none';

  const id = document.getElementById('productId').value;
  const origFsId = (document.getElementById('productFirestoreId')?.value || '').trim();
  const origCode = (document.getElementById('productOriginalCode')?.value || '').trim();
  const code = document.getElementById('f_code').value.trim();
  const name = document.getElementById('f_name').value.trim();
  const material = document.getElementById('f_material').value;
  const type = document.getElementById('f_type').value;
  const mrp = parseFloat(document.getElementById('f_mrp').value) || 0;
  const offerPrice = parseFloat(document.getElementById('f_price').value) || 0;
  const packSize = document.getElementById('f_pieces').value.trim();
  const manufacturer = document.getElementById('f_manufacturer').value.trim();
  const badge = document.getElementById('f_badge').value.trim();
  const description = document.getElementById('f_description').value.trim();
  const safetyInstructions = document.getElementById('f_safetyInstructions').value.trim();
  const usageWarnings = document.getElementById('f_usageWarnings').value.trim();
  const extraRaw = document.getElementById('f_imagesExtra').value.trim();
  let active = document.getElementById('f_active').checked;
  const statusSelectVal = document.getElementById('f_approvalStatus')?.value;
  const approvedCbVal = document.getElementById('f_approvedForSale').checked;
  const approvalStatus = statusSelectVal || (approvedCbVal ? 'verified' : 'pending_verification');
  const isApprovedForSale = approvalStatus === 'verified';
  const rejectionReason = (document.getElementById('f_rejectionReason')?.value || '').trim();
  const approvalNotes = document.getElementById('f_approvalNotes').value.trim();

  if (approvalStatus === 'rejected') {
    active = false;
  }

  if (!code || !name) {
    errEl.textContent = 'Cracker code and name are required.';
    errEl.style.display = 'block';
    return false;
  }
  if (mrp <= 0 || offerPrice <= 0) {
    errEl.textContent = 'Both MRP and Offer Price must be greater than zero.';
    errEl.style.display = 'block';
    return false;
  }
  if (offerPrice > mrp) {
    errEl.textContent = 'Offer Price (Selling Price) cannot exceed MRP (Original Price).';
    errEl.style.display = 'block';
    return false;
  }
  if (isApprovedForSale) {
    const missing = [];
    if (!packSize) missing.push('Quantity / Pack Size');
    if (!safetyInstructions) missing.push('Applicable Safety Instructions');
    if (!usageWarnings) missing.push('Usage Warnings');
    if (missing.length > 0) {
      errEl.textContent = 'Cannot mark Verified for Sale without: ' + missing.join(', ') + '.';
      errEl.style.display = 'block';
      return false;
    }
  }
  if (approvalStatus === 'rejected' && !rejectionReason) {
    errEl.textContent = 'Please provide a Rejection Reason before saving a rejected status.';
    errEl.style.display = 'block';
    return false;
  }

  const discountPercentage = Math.round(((mrp - offerPrice) / mrp) * 100);
  const extraUrls = extraRaw ? extraRaw.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean) : [];
  const primaryImageUrl = currentUploadedImage ? currentUploadedImage.url : '';
  const images = Array.from(new Set([primaryImageUrl, ...extraUrls].filter(Boolean)));

  const payload = {
    code,
    name,
    productName: name,
    material,
    category: material,
    type,
    mrp,
    offerPrice,
    price: offerPrice,
    discountPercentage,
    pieces: packSize,
    packSize,
    manufacturer,
    badge,
    description,
    safetyInstructions,
    usageWarnings,
    images,
    active,
    isActive: active,
    isApprovedForSale,
    approvalStatus,
    rejectionReason: approvalStatus === 'rejected' ? rejectionReason : '',
    approvalNotes,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };
  if (currentUploadedImage) {
    payload.image = currentUploadedImage.url;
    payload.imagePublicId = currentUploadedImage.publicId;
  }

  const saveBtn = document.getElementById('saveBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving...';

  try {
    const dupe = products.find((p) => {
      if (p.code !== code) return false;
      if (origCode && p.code === origCode) return false;
      if (origFsId && (p.firestoreId === origFsId || p.id === origFsId)) return false;
      if (id && (p.id === id || p.code === id || String(p._id || '') === id)) return false;
      return true;
    });
    if (dupe) {
      throw new Error('A cracker with this code already exists.');
    }

    let firestoreId = origFsId;
    if (!firestoreId && id && id !== origCode && !/^[0-9a-fA-F]{24}$/.test(id)) {
      firestoreId = id;
    }

    if (firestoreId) {
      await db.collection('products').doc(firestoreId).set(payload, { merge: true });
    } else {
      payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      const added = await db.collection('products').add(payload);
      firestoreId = added.id;
    }

    // Persist authoritative compliance record & audit trail in MongoDB
    const backendPayload = Object.assign({}, payload, { firestoreId });
    delete backendPayload.createdAt;
    delete backendPayload.updatedAt;
    const apiRes = await adminFetch('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(backendPayload)
    });
    const apiData = await safeParseApiJson(apiRes, '/api/admin/products');
    if (!apiRes.ok || !apiData.success) {
      throw new Error(apiData.error || `Backend compliance persistence failed (HTTP ${apiRes.status})`);
    }

    closeForm();
    await loadProducts();
    await loadAuditLogs();
    showComplianceFeedback(`Product "${name}" (${code}) saved cleanly.`, 'ok');
  } catch (err) {
    console.error('Could not save cracker:', err);
    errEl.textContent = 'Could not save cracker: ' + err.message;
    errEl.style.display = 'block';
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = origCode || id ? 'Update Cracker' : 'Save Cracker';
  }
  return false;
}

async function deleteProduct(id) {
  if (!confirm('Delete this product? This cannot be undone.')) return;
  try {
    const prod = findProductByKey(id);
    const fsId = getFirestoreDocId(prod);
    if (fsId) {
      await db.collection('products').doc(fsId).delete().catch(() => {});
    }
    const delRes = await adminFetch('/api/admin/products/delete', {
      method: 'POST',
      body: JSON.stringify({ id: fsId || id, firestoreId: fsId, code: prod ? prod.code : id })
    });
    const delData = await safeParseApiJson(delRes, '/api/admin/products/delete');
    if (!delRes.ok || !delData.success) {
      throw new Error(delData.error || `Failed to delete product (HTTP ${delRes.status})`);
    }
    await loadProducts();
    await loadAuditLogs();
    showComplianceFeedback('Product deleted successfully.', 'ok');
  } catch (err) {
    console.error('Could not delete product:', err);
    alert('Could not delete product: ' + err.message);
  }
}

async function deleteAllProducts() {
  if (!products || products.length === 0) {
    alert('No products to delete.');
    return;
  }
  const confirmed = confirm(`Are you sure you want to delete ALL ${products.length} products? This cannot be undone.`);
  if (!confirmed) return;

  const countLabel = document.getElementById('countLabel');
  countLabel.textContent = 'Deleting all products...';

  try {
    const snap = await db.collection('products').get();
    const BATCH_SIZE = 400;
    for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
      const batch = db.batch();
      const chunk = snap.docs.slice(i, i + BATCH_SIZE);
      chunk.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }
    const delAllRes = await adminFetch('/api/admin/products/delete-all', { method: 'POST' });
    const delAllData = await safeParseApiJson(delAllRes, '/api/admin/products/delete-all');
    if (!delAllRes.ok || !delAllData.success) {
      throw new Error(delAllData.error || `Failed to clear backend catalog (HTTP ${delAllRes.status})`);
    }
    await loadProducts();
    await loadAuditLogs();
    alert('All products have been removed successfully.');
  } catch (err) {
    console.error('Could not delete all products:', err);
    alert('Could not delete all products: ' + err.message);
    await loadProducts();
  }
}

/* ═══════════════════════════════════════
   PRODUCT COMPLIANCE WORKFLOW & AUDIT TRAIL
═══════════════════════════════════════ */
async function syncAndReloadCompliance() {
  showComplianceFeedback('Syncing catalog & compliance status...', 'warn');
  await loadProducts();
  await loadAuditLogs();
  showComplianceFeedback('Catalog synchronized.', 'ok');
}

function renderComplianceQueue() {
  const tbody = document.getElementById('complianceQueueBody');
  const banner = document.getElementById('complianceSummaryBanner');
  if (!tbody) return;

  const total = products.length;
  const verifiedCount = products.filter(
    (p) => p.isApprovedForSale === true && p.approvalStatus !== 'rejected' && p.isActive !== false && p.active !== false
  ).length;
  const rejectedCount = products.filter((p) => p.approvalStatus === 'rejected').length;
  const pendingCount = products.filter((p) => p.isApprovedForSale !== true && p.approvalStatus !== 'rejected').length;
  const inactiveCount = products.filter((p) => p.isActive === false || p.active === false).length;

  if (banner) {
    banner.className = pendingCount > 0 ? 'alert-banner warn' : 'alert-banner ok';
    banner.innerHTML =
      `<strong>Catalog Summary:</strong> ${total} total products &middot; ` +
      `<strong>${verifiedCount}</strong> verified &amp; live &middot; ` +
      `<strong>${pendingCount}</strong> pending verification &middot; ` +
      `<strong>${rejectedCount}</strong> rejected &middot; ` +
      `<strong>${inactiveCount}</strong> deactivated.`;
  }

  const search = (document.getElementById('complianceSearchInput')?.value || '').toLowerCase().trim();
  const statusFilter = document.getElementById('complianceFilterStatus')?.value || 'all';

  const filtered = products.filter((p) => {
    const isAct = p.isActive !== false && p.active !== false;
    const isAppr = p.isApprovedForSale === true && p.approvalStatus !== 'rejected';
    const isRej = p.approvalStatus === 'rejected';
    const statusMatch =
      statusFilter === 'all' ||
      (statusFilter === 'verified' && isAppr && isAct) ||
      (statusFilter === 'pending' && !isAppr && !isRej) ||
      (statusFilter === 'rejected' && isRej) ||
      (statusFilter === 'inactive' && !isAct);

    const text = ((p.code || '') + ' ' + (p.productName || p.name || '') + ' ' + (p.manufacturer || '')).toLowerCase();
    return statusMatch && (!search || text.includes(search));
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#777;padding:24px">No matching products found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((p) => {
    const isAct = p.isActive !== false && p.active !== false;
    const isAppr = p.isApprovedForSale === true && p.approvalStatus !== 'rejected';
    const isRej = p.approvalStatus === 'rejected';
    const pack = p.packSize || p.pieces || '';
    const hasSafety = Boolean(p.safetyInstructions && p.usageWarnings && pack);
    const offer = Number(p.offerPrice || p.price || 0);
    const keyEnc = encodeURIComponent(getProductKey(p));

    return `
      <tr>
        <td>
          <strong>${escapeHtml(p.productName || p.name || '')}</strong><br>
          <span style="font-size:0.76rem;color:#777;font-family:monospace">${escapeHtml(p.code)}</span>
        </td>
        <td>
          <div>Pack: <strong>${escapeHtml(pack || 'Missing')}</strong></div>
          <div style="font-size:0.78rem;color:#555">Offer ₹${offer.toLocaleString('en-IN')} / MRP ₹${Number(p.mrp || offer).toLocaleString('en-IN')}</div>
        </td>
        <td style="font-size:0.78rem">
          <div><strong>Mfr:</strong> ${escapeHtml(p.manufacturer || 'Not specified')}</div>
          <div><strong>Safety &amp; Warnings:</strong> ${hasSafety ? '<span style="color:#166534;font-weight:700">Complete</span>' : '<span style="color:#b45309;font-weight:700">Missing required fields</span>'}</div>
        </td>
        <td>
          ${getComplianceStatusPill(p)}
          ${isAct ? '<span class="compliance-pill verified">Active</span>' : '<span class="compliance-pill inactive">Inactive</span>'}
          ${isRej && p.rejectionReason ? `<div class="rejection-reason-note"><strong>Reason:</strong> ${escapeHtml(p.rejectionReason)}</div>` : ''}
        </td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="secondary" style="padding:5px 9px;font-size:0.76rem" data-key="${keyEnc}" onclick="openForm(decodeURIComponent(this.dataset.key))">Edit / Safety</button>
            ${!isAppr
              ? `<button type="button" class="success" style="padding:5px 9px;font-size:0.76rem" data-key="${keyEnc}" onclick="handleQueueVerifyClick(this)">Verify &amp; Approve</button>`
              : `<button type="button" class="warn-btn" style="padding:5px 9px;font-size:0.76rem" data-key="${keyEnc}" onclick="quickComplianceAction(decodeURIComponent(this.dataset.key), { isApprovedForSale: false, approvalStatus: 'pending_verification' }, this)">Revoke Approval</button>`}
            ${!isRej
              ? `<button type="button" class="danger-outline" style="padding:5px 9px;font-size:0.76rem" data-key="${keyEnc}" onclick="openComplianceActionModal(decodeURIComponent(this.dataset.key), 'reject')">Reject</button>`
              : ''}
            <button type="button" class="secondary" style="padding:5px 9px;font-size:0.76rem" data-key="${keyEnc}" onclick="quickComplianceAction(decodeURIComponent(this.dataset.key), { isActive: ${!isAct} }, this)">${isAct ? 'Deactivate' : 'Activate'}</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function handleQueueVerifyClick(btnEl) {
  const key = decodeURIComponent(btnEl?.dataset?.key || '');
  const prod = findProductByKey(key);
  if (!prod) return;
  const missing = getMissingComplianceFields(prod);
  if (missing.length > 0) {
    openComplianceActionModal(key, 'approve', missing);
    return;
  }
  quickComplianceAction(key, {
    isApprovedForSale: true,
    isActive: true,
    approvalStatus: 'verified',
    reason: 'Verified product safety and compliance details'
  }, btnEl);
}

function openComplianceActionModal(key, mode, missingFields) {
  const prod = findProductByKey(key);
  if (!prod) return;

  const backdrop = document.getElementById('complianceActionModalBackdrop');
  const errEl = document.getElementById('camError');
  const titleEl = document.getElementById('camTitle');
  const subEl = document.getElementById('camSubtitle');
  const approveFields = document.getElementById('camApproveFields');
  const reasonLabel = document.getElementById('camReasonLabel');
  const reasonInput = document.getElementById('cam_reason');
  const submitBtn = document.getElementById('camSubmitBtn');

  if (!backdrop) return;
  errEl.style.display = 'none';
  document.getElementById('camProductKey').value = getProductKey(prod);
  document.getElementById('camMode').value = mode;

  if (mode === 'reject') {
    titleEl.textContent = `Reject Product: ${prod.productName || prod.name || prod.code}`;
    subEl.textContent = 'Rejected products are immediately blocked from customer listings, cart additions, and checkout.';
    approveFields.style.display = 'none';
    reasonLabel.textContent = 'Rejection Reason * (required)';
    reasonInput.value = prod.rejectionReason || '';
    reasonInput.placeholder = 'Enter clear reason for rejection (e.g. missing PESO/manufacturer label, prohibited firework type)...';
    submitBtn.className = 'danger';
    submitBtn.textContent = 'Confirm Rejection';
  } else {
    const missingText = Array.isArray(missingFields) && missingFields.length > 0
      ? 'Required compliance details missing before approval: ' + missingFields.join(', ') + '.'
      : 'Confirm product compliance information and approve for public sale.';
    titleEl.textContent = `Verify & Approve: ${prod.productName || prod.name || prod.code}`;
    subEl.textContent = missingText;
    approveFields.style.display = 'block';
    document.getElementById('cam_packSize').value = prod.packSize || prod.pieces || '';
    document.getElementById('cam_manufacturer').value = prod.manufacturer || '';
    document.getElementById('cam_safetyInstructions').value = prod.safetyInstructions || '';
    document.getElementById('cam_usageWarnings').value = prod.usageWarnings || '';
    reasonLabel.textContent = 'Verification / Audit Note (optional)';
    reasonInput.value = 'Verified product safety and pack details';
    reasonInput.placeholder = 'Audit note recorded in product compliance trail...';
    submitBtn.className = 'success';
    submitBtn.textContent = 'Verify & Approve Product';
  }

  backdrop.style.display = 'flex';
}

function closeComplianceActionModal() {
  const backdrop = document.getElementById('complianceActionModalBackdrop');
  if (backdrop) backdrop.style.display = 'none';
}

async function submitComplianceActionModal(e) {
  e.preventDefault();
  const key = document.getElementById('camProductKey').value;
  const mode = document.getElementById('camMode').value;
  const errEl = document.getElementById('camError');
  const submitBtn = document.getElementById('camSubmitBtn');
  errEl.style.display = 'none';

  const reason = document.getElementById('cam_reason').value.trim();
  const payload = { reason };

  if (mode === 'reject') {
    if (!reason) {
      errEl.textContent = 'Please enter a rejection reason.';
      errEl.style.display = 'block';
      return false;
    }
    payload.action = 'reject';
    payload.approvalStatus = 'rejected';
    payload.rejected = true;
    payload.rejectionReason = reason;
    payload.isApprovedForSale = false;
    payload.isActive = false;
  } else {
    const packSize = document.getElementById('cam_packSize').value.trim();
    const manufacturer = document.getElementById('cam_manufacturer').value.trim();
    const safetyInstructions = document.getElementById('cam_safetyInstructions').value.trim();
    const usageWarnings = document.getElementById('cam_usageWarnings').value.trim();
    const missing = [];
    if (!packSize) missing.push('Quantity / Pack Size');
    if (!safetyInstructions) missing.push('Applicable Safety Instructions');
    if (!usageWarnings) missing.push('Usage Warnings');
    if (missing.length > 0) {
      errEl.textContent = 'Please provide: ' + missing.join(', ') + '.';
      errEl.style.display = 'block';
      return false;
    }
    payload.packSize = packSize;
    payload.manufacturer = manufacturer;
    payload.safetyInstructions = safetyInstructions;
    payload.usageWarnings = usageWarnings;
    payload.isApprovedForSale = true;
    payload.isActive = true;
    payload.approvalStatus = 'verified';
    payload.reason = reason || 'Verified product safety and compliance details';
  }

  const origText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Updating...';
  try {
    const ok = await quickComplianceAction(key, payload, null, errEl);
    if (ok) closeComplianceActionModal();
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = origText;
  }
  return false;
}

async function quickComplianceAction(codeOrKey, changes, triggerBtn, modalErrEl) {
  const prod = findProductByKey(codeOrKey);
  if (!prod) {
    const msg = `Could not find product "${codeOrKey}" in loaded catalog. Click Sync & Refresh and retry.`;
    if (modalErrEl) {
      modalErrEl.textContent = msg;
      modalErrEl.style.display = 'block';
    } else {
      showComplianceFeedback(msg, 'err');
      alert(msg);
    }
    return false;
  }

  const isReject = changes.action === 'reject' || changes.approvalStatus === 'rejected' || changes.rejected === true;
  let reason = changes.reason !== undefined ? changes.reason : undefined;
  if (reason === undefined) {
    reason = prompt(
      isReject ? 'Reason for rejecting this product:' : 'Optional audit note for this compliance change:',
      changes.isApprovedForSale
        ? 'Verified product safety and pack details'
        : isReject
        ? 'Does not meet verification requirements'
        : 'Compliance status updated'
    );
    if (reason === null) return false;
  }

  const origBtnText = triggerBtn ? triggerBtn.textContent : '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'Processing...';
  }

  try {
    const productSnapshot = Object.assign({}, prod);
    delete productSnapshot._id;
    delete productSnapshot.createdAt;
    delete productSnapshot.updatedAt;

    const reqBody = Object.assign(
      {
        code: prod.code || codeOrKey,
        id: prod.id || '',
        firestoreId: getFirestoreDocId(prod),
        product: productSnapshot,
        reason
      },
      changes
    );

    const res = await adminFetch('/api/admin/products/compliance', {
      method: 'POST',
      body: JSON.stringify(reqBody)
    });
    const data = await safeParseApiJson(res, '/api/admin/products/compliance');
    if (!res.ok || !data.success) {
      if (data.code === 'MISSING_COMPLIANCE_FIELDS' && !modalErrEl) {
        openComplianceActionModal(getProductKey(prod), 'approve', data.missingFields);
        return false;
      }
      const errMsg = data.error || `Could not update product compliance status (HTTP ${res.status}).`;
      if (modalErrEl) {
        modalErrEl.textContent = errMsg;
        modalErrEl.style.display = 'block';
      } else {
        showComplianceFeedback(errMsg, 'err');
        alert(errMsg);
      }
      return false;
    }

    await mirrorComplianceToFirestore(prod, data.product);
    await loadProducts();
    await loadAuditLogs();

    const pName = data.product.productName || data.product.name || prod.code;
    const statusLabel =
      data.product.approvalStatus === 'rejected'
        ? 'Rejected'
        : data.product.isApprovedForSale
        ? 'Verified & Approved for Sale'
        : data.product.isActive === false
        ? 'Deactivated'
        : 'Pending Verification';
    showComplianceFeedback(`Updated "${pName}": ${statusLabel}.`, 'ok');
    return true;
  } catch (err) {
    console.error('Error updating product compliance:', err);
    const errMsg = 'Error updating product compliance: ' + err.message;
    if (modalErrEl) {
      modalErrEl.textContent = errMsg;
      modalErrEl.style.display = 'block';
    } else {
      showComplianceFeedback(errMsg, 'err');
      alert(errMsg);
    }
    return false;
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origBtnText;
    }
  }
}

async function loadAuditLogs() {
  const tbody = document.getElementById('auditLogsBody');
  if (!tbody) return;
  try {
    const res = await adminFetch('/api/admin/products/audit');
    const data = await safeParseApiJson(res, '/api/admin/products/audit');
    if (!res.ok || !data.success) {
      tbody.innerHTML = `<tr><td colspan="6" style="color:#991b1b">${escapeHtml(data.error || 'Could not load audit trail.')}</td></tr>`;
      return;
    }
    auditLogs = data.logs || [];
    if (auditLogs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#777;padding:18px">No product compliance changes logged yet.</td></tr>';
      return;
    }
    tbody.innerHTML = auditLogs.map((log) => {
      const ts = log.changedAt ? new Date(log.changedAt).toLocaleString('en-IN') : '—';
      const prevStr = log.previousState
        ? `Active: ${log.previousState.isActive}, Status: ${log.previousState.approvalStatus || (log.previousState.isApprovedForSale ? 'verified' : 'pending')}`
        : 'New';
      const newStr = log.newState
        ? `Active: ${log.newState.isActive}, Status: ${log.newState.approvalStatus || (log.newState.isApprovedForSale ? 'verified' : 'pending')}`
        : 'Deleted';
      const act = String(log.action || '');
      const actCls = (act.includes('reject') || act.includes('delete'))
        ? 'rejected'
        : (act.includes('approv') || act.includes('activ'))
        ? 'verified'
        : 'pending';
      return `
        <tr>
          <td style="white-space:nowrap">${escapeHtml(ts)}</td>
          <td><strong>${escapeHtml(log.productName || '')}</strong><br><small style="font-family:monospace;color:#777">${escapeHtml(log.productCode || '')}</small></td>
          <td><span class="compliance-pill ${actCls}">${escapeHtml(act)}</span></td>
          <td style="font-size:0.78rem">${escapeHtml(prevStr)} &rarr; <strong>${escapeHtml(newStr)}</strong></td>
          <td>${escapeHtml(log.reason || '—')}</td>
          <td>${escapeHtml(log.changedBy || 'Admin')}</td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">${escapeHtml(err.message)}</td></tr>`;
  }
}

/* ═══════════════════════════════════════
   LICENCE MANAGEMENT (PESO)
═══════════════════════════════════════ */
async function loadLicenceAdmin() {
  try {
    const res = await adminFetch('/api/admin/licence');
    const data = await safeParseApiJson(res, '/api/admin/licence');
    if (res.ok && data.success && data.licence) {
      currentLicenceData = data.licence;
      const l = data.licence;
      if (document.getElementById('lic_entity')) document.getElementById('lic_entity').value = l.licensedEntity || 'M/s. VEL AGENCIES';
      if (document.getElementById('lic_number')) document.getElementById('lic_number').value = l.licenceNumber || 'E/SC/TN/24/717';
      if (document.getElementById('lic_reference')) document.getElementById('lic_reference').value = l.licenceReference || 'E60760';
      if (document.getElementById('lic_authority')) document.getElementById('lic_authority').value = l.issuingAuthority || '';
      if (document.getElementById('lic_verificationStatus')) document.getElementById('lic_verificationStatus').value = l.verificationStatus || 'pending_verification';
      if (document.getElementById('lic_showPublic')) document.getElementById('lic_showPublic').checked = Boolean(l.showDocumentPublicly);
      if (document.getElementById('lic_notes')) document.getElementById('lic_notes').value = l.verificationNotes || '';

      const infoEl = document.getElementById('licDocStatusInfo');
      if (infoEl) {
        if (l.documentId) {
          infoEl.innerHTML = `<strong>Uploaded File:</strong> ${escapeHtml(l.documentName || 'Licence Document')} (${Math.round((l.documentSize || 0) / 1024)} KB)<br><strong>Status:</strong> ${escapeHtml(l.verificationStatus)}`;
          loadAdminLicencePreview(l.documentMimeType);
        } else {
          infoEl.innerHTML = '<em>No original licence document uploaded yet.</em>';
          const prevWrap = document.getElementById('licAdminPreviewWrap');
          if (prevWrap) prevWrap.innerHTML = '';
        }
      }
    }
  } catch (err) {
    console.warn('Could not load licence settings:', err.message);
  }
}

async function loadAdminLicencePreview(mimeType) {
  const wrap = document.getElementById('licAdminPreviewWrap');
  if (!wrap) return;
  try {
    const res = await adminFetch('/api/admin/licence/document');
    if (!res.ok) return;
    const ct = (res.headers && res.headers.get('content-type') ? res.headers.get('content-type') : '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const isPdf = (mimeType || '').includes('pdf');
    wrap.innerHTML = isPdf
      ? `<a href="${url}" target="_blank" class="btn-view-order">📄 Open Uploaded PDF in New Tab</a>`
      : `<img src="${url}" alt="Uploaded PESO Licence Preview" style="max-width:100%;max-height:260px;border-radius:6px;border:1px solid #ddd">`;
  } catch (e) {}
}

async function saveLicenceSettings(e) {
  e.preventDefault();
  const alertEl = document.getElementById('licenceAlert');
  try {
    const payload = {
      licensedEntity: document.getElementById('lic_entity').value.trim(),
      licenceNumber: document.getElementById('lic_number').value.trim(),
      licenceReference: document.getElementById('lic_reference').value.trim(),
      issuingAuthority: document.getElementById('lic_authority').value.trim(),
      verificationStatus: document.getElementById('lic_verificationStatus').value,
      showDocumentPublicly: document.getElementById('lic_showPublic').checked,
      verificationNotes: document.getElementById('lic_notes').value.trim()
    };
    const res = await adminFetch('/api/admin/licence', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await safeParseApiJson(res, '/api/admin/licence');
    if (!res.ok || !data.success) {
      alertEl.className = 'alert-banner err';
      alertEl.textContent = data.error || 'Could not save licence settings.';
      alertEl.style.display = 'block';
      return false;
    }
    currentLicenceData = data.licence;
    alertEl.className = 'alert-banner ok';
    alertEl.textContent = 'Licence settings saved successfully.';
    alertEl.style.display = 'block';
    loadLicenceAdmin();
  } catch (err) {
    alertEl.className = 'alert-banner err';
    alertEl.textContent = err.message;
    alertEl.style.display = 'block';
  }
  return false;
}

async function uploadLicenceDocument() {
  const input = document.getElementById('lic_docFile');
  const alertEl = document.getElementById('licenceAlert');
  const file = input && input.files ? input.files[0] : null;
  if (!file) {
    alert('Please select a PDF, PNG, JPG, or WEBP licence document first.');
    return;
  }
  try {
    const dataUrl = await fileToBase64(file);
    const res = await adminFetch('/api/admin/licence/document', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type,
        dataBase64: dataUrl
      })
    });
    const data = await safeParseApiJson(res, '/api/admin/licence/document');
    if (!res.ok || !data.success) {
      alertEl.className = 'alert-banner err';
      alertEl.textContent = data.error || 'Document upload failed.';
      alertEl.style.display = 'block';
      return;
    }
    alertEl.className = 'alert-banner warn';
    alertEl.textContent = 'Document uploaded! Verify details against the original document and set status to Verified before enabling public display.';
    alertEl.style.display = 'block';
    input.value = '';
    loadLicenceAdmin();
  } catch (err) {
    alertEl.className = 'alert-banner err';
    alertEl.textContent = err.message;
    alertEl.style.display = 'block';
  }
}

/* ═══════════════════════════════════════
   POLICY MANAGEMENT
═══════════════════════════════════════ */
async function loadPoliciesAdmin() {
  try {
    const res = await adminFetch('/api/admin/policies');
    const data = await safeParseApiJson(res, '/api/admin/policies');
    if (!res.ok || !data.success || !data.policies) return;
    currentPoliciesData = data.policies;
    const p = data.policies;

    if (document.getElementById('adminPolicyVersion')) document.getElementById('adminPolicyVersion').textContent = p.version || 1;
    if (document.getElementById('pol_legalNotice')) document.getElementById('pol_legalNotice').value = p.legalSalesNotice || '';
    if (document.getElementById('pol_safetyDisclaimer')) document.getElementById('pol_safetyDisclaimer').value = p.safetyDisclaimer || '';
    if (document.getElementById('pol_terms')) document.getElementById('pol_terms').value = p.termsConditions || '';
    if (document.getElementById('pol_delivery')) document.getElementById('pol_delivery').value = p.deliveryPolicy || '';
    if (document.getElementById('pol_privacy')) document.getElementById('pol_privacy').value = p.privacyPolicy || '';
    if (document.getElementById('pol_safetyGuide')) document.getElementById('pol_safetyGuide').value = p.safetyGuide || '';

    const rc = p.refundCancellation || {};
    if (document.getElementById('pol_refundTimelineNote')) {
      document.getElementById('pol_refundTimelineNote').value = rc.operationalTimelineNote || '';
    }
    const secContainer = document.getElementById('refundSectionsEditor');
    if (secContainer && Array.isArray(rc.sections)) {
      secContainer.innerHTML = rc.sections.map((s, idx) => `
        <div class="policy-section-editor">
          <div class="field">
            <label>Section Title</label>
            <input type="text" class="js-refund-sec-title" data-idx="${idx}" data-id="${escapeHtml(s.id || 'sec-' + idx)}" value="${escapeHtml(s.title)}">
          </div>
          <div class="field" style="margin-bottom:0">
            <label>Section Body</label>
            <textarea class="js-refund-sec-body" data-idx="${idx}">${escapeHtml(s.body)}</textarea>
          </div>
        </div>
      `).join('');
    }
  } catch (err) {
    console.warn('Could not load policies:', err.message);
  }
}

async function savePoliciesSettings() {
  const alertEl = document.getElementById('policySaveAlert');
  try {
    const titles = document.querySelectorAll('.js-refund-sec-title');
    const bodies = document.querySelectorAll('.js-refund-sec-body');
    const sections = [];
    titles.forEach((tEl, i) => {
      sections.push({
        id: tEl.dataset.id || 'section-' + i,
        title: tEl.value.trim(),
        body: bodies[i] ? bodies[i].value.trim() : ''
      });
    });

    const payload = {
      legalSalesNotice: document.getElementById('pol_legalNotice').value.trim(),
      safetyDisclaimer: document.getElementById('pol_safetyDisclaimer').value.trim(),
      termsConditions: document.getElementById('pol_terms').value.trim(),
      deliveryPolicy: document.getElementById('pol_delivery').value.trim(),
      privacyPolicy: document.getElementById('pol_privacy').value.trim(),
      safetyGuide: document.getElementById('pol_safetyGuide').value.trim(),
      refundCancellation: {
        introNote: (currentPoliciesData && currentPoliciesData.refundCancellation && currentPoliciesData.refundCancellation.introNote) || 'Please read this policy carefully before confirming an order.',
        operationalTimelineNote: document.getElementById('pol_refundTimelineNote').value.trim(),
        sections
      }
    };

    const res = await adminFetch('/api/admin/policies', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await safeParseApiJson(res, '/api/admin/policies');
    if (!res.ok || !data.success) {
      alertEl.className = 'alert-banner err';
      alertEl.textContent = data.error || 'Could not save policies.';
      alertEl.style.display = 'block';
      return;
    }
    currentPoliciesData = data.policies;
    if (document.getElementById('adminPolicyVersion')) {
      document.getElementById('adminPolicyVersion').textContent = data.policies.version;
    }
    alertEl.className = 'alert-banner ok';
    alertEl.textContent = `Policies saved! Policy version bumped to v${data.policies.version}.`;
    alertEl.style.display = 'block';
  } catch (err) {
    alertEl.className = 'alert-banner err';
    alertEl.textContent = err.message;
    alertEl.style.display = 'block';
  }
}

/* ═══════════════════════════════════════
   DELIVERY & TAX MANAGEMENT
═══════════════════════════════════════ */
async function loadDeliveryAdmin() {
  try {
    const res = await adminFetch('/api/admin/delivery');
    const data = await safeParseApiJson(res, '/api/admin/delivery');
    if (!res.ok || !data.success) return;
    const d = data.delivery || {};
    const t = data.tax || {};

    if (document.getElementById('del_mode')) document.getElementById('del_mode').value = d.restrictionMode || 'allow_list';
    if (document.getElementById('del_permittedStates')) document.getElementById('del_permittedStates').value = (d.permittedStates || []).join(', ');
    if (document.getElementById('del_permittedDistricts')) document.getElementById('del_permittedDistricts').value = (d.permittedDistricts || []).join(', ');
    if (document.getElementById('del_permittedPincodes')) document.getElementById('del_permittedPincodes').value = (d.permittedPincodes || []).join(', ');
    if (document.getElementById('del_restrictedStates')) document.getElementById('del_restrictedStates').value = (d.restrictedStates || []).join(', ');
    if (document.getElementById('del_restrictedDistricts')) document.getElementById('del_restrictedDistricts').value = (d.restrictedDistricts || []).join(', ');
    if (document.getElementById('del_restrictedPincodes')) document.getElementById('del_restrictedPincodes').value = (d.restrictedPincodes || []).join(', ');
    if (document.getElementById('del_shippingCharge')) document.getElementById('del_shippingCharge').value = d.defaultShippingCharge || 0;
    if (document.getElementById('del_freeThreshold')) document.getElementById('del_freeThreshold').value = d.freeShippingThreshold || 0;
    if (document.getElementById('del_stateOverrides')) document.getElementById('del_stateOverrides').value = JSON.stringify(d.stateShippingOverrides || {}, null, 2);
    if (document.getElementById('del_notice')) document.getElementById('del_notice').value = d.restrictionNotice || '';

    if (document.getElementById('tax_enabled')) document.getElementById('tax_enabled').checked = Boolean(t.taxEnabled);
    if (document.getElementById('tax_label')) document.getElementById('tax_label').value = t.taxLabel || 'Applicable Taxes (GST)';
    if (document.getElementById('tax_rate')) document.getElementById('tax_rate').value = t.taxRate || 0;
    if (document.getElementById('tax_notes')) document.getElementById('tax_notes').value = t.taxNotes || '';
  } catch (err) {
    console.warn('Could not load delivery settings:', err.message);
  }
}

async function saveDeliverySettings(e) {
  e.preventDefault();
  const alertEl = document.getElementById('deliverySaveAlert');
  try {
    let overrides = {};
    const rawOverrides = document.getElementById('del_stateOverrides').value.trim();
    if (rawOverrides) {
      try {
        overrides = JSON.parse(rawOverrides);
      } catch (err) {
        alertEl.className = 'alert-banner err';
        alertEl.textContent = 'Invalid JSON in Per-State Shipping Overrides.';
        alertEl.style.display = 'block';
        return false;
      }
    }

    const payload = {
      restrictionMode: document.getElementById('del_mode').value,
      permittedStates: document.getElementById('del_permittedStates').value,
      permittedDistricts: document.getElementById('del_permittedDistricts').value,
      permittedPincodes: document.getElementById('del_permittedPincodes').value,
      restrictedStates: document.getElementById('del_restrictedStates').value,
      restrictedDistricts: document.getElementById('del_restrictedDistricts').value,
      restrictedPincodes: document.getElementById('del_restrictedPincodes').value,
      defaultShippingCharge: parseFloat(document.getElementById('del_shippingCharge').value) || 0,
      freeShippingThreshold: parseFloat(document.getElementById('del_freeThreshold').value) || 0,
      stateShippingOverrides: overrides,
      restrictionNotice: document.getElementById('del_notice').value.trim(),
      taxEnabled: document.getElementById('tax_enabled').checked,
      taxLabel: document.getElementById('tax_label').value.trim(),
      taxRate: parseFloat(document.getElementById('tax_rate').value) || 0,
      taxNotes: document.getElementById('tax_notes').value.trim()
    };

    const res = await adminFetch('/api/admin/delivery', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await safeParseApiJson(res, '/api/admin/delivery');
    if (!res.ok || !data.success) {
      alertEl.className = 'alert-banner err';
      alertEl.textContent = data.error || 'Could not save delivery settings.';
      alertEl.style.display = 'block';
      return false;
    }
    alertEl.className = 'alert-banner ok';
    alertEl.textContent = 'Delivery restrictions, shipping charges, and tax settings saved!';
    alertEl.style.display = 'block';
  } catch (err) {
    alertEl.className = 'alert-banner err';
    alertEl.textContent = err.message;
    alertEl.style.display = 'block';
  }
  return false;
}

/* ═══════════════════════════════════════
   ENQUIRIES & NEWSLETTER
═══════════════════════════════════════ */
function formatTimestamp(ts) {
  if (!ts || !ts.toDate) return '—';
  return ts.toDate().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

async function loadEnquiries() {
  try {
    const snapshot = await db.collection('enquiries').orderBy('createdAt', 'desc').get();
    enquiries = snapshot.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
    renderEnquiries();
  } catch (err) {
    console.error('Failed to load enquiries:', err);
    document.getElementById('enquiryList').innerHTML = '<div class="empty">Could not load enquiries.</div>';
  }
}

function renderEnquiries() {
  const list = document.getElementById('enquiryList');
  if (!list) return;
  const typeFilter = document.getElementById('enquiryTypeFilter').value;
  const filtered = enquiries.filter((e) => typeFilter === 'all' || e.type === typeFilter);
  document.getElementById('enquiryCount').textContent = `${filtered.length} enquiries`;

  if (filtered.length === 0) {
    list.innerHTML = '<div class="empty">No enquiries yet.</div>';
    return;
  }

  list.innerHTML = filtered.map((e) => {
    const productLine = e.type === 'product'
      ? `<div class="row-meta"><strong>Product:</strong> ${escapeHtml(e.productName || '')} (${escapeHtml(e.productCode || '')})</div>`
      : '';
    const phoneLine = e.phone ? `<div class="row-meta"><strong>Phone:</strong> <a href="tel:${escapeHtml(e.phone)}">${escapeHtml(e.phone)}</a></div>` : '';
    const emailLine = e.email ? `<div class="row-meta"><strong>Email:</strong> <a href="mailto:${escapeHtml(e.email)}">${escapeHtml(e.email)}</a></div>` : '';
    const msgLine = e.message ? `<div class="row-meta"><strong>Message:</strong> ${escapeHtml(e.message)}</div>` : '';
    return `
      <div class="data-row">
        <div class="row-head">
          <span class="row-type">${escapeHtml(e.type || 'enquiry')}</span>
          <span class="row-date">${formatTimestamp(e.createdAt)}</span>
        </div>
        <div class="row-name">${escapeHtml(e.name || e.customerName || 'Anonymous')}</div>
        ${productLine}${phoneLine}${emailLine}${msgLine}
      </div>
    `;
  }).join('');
}

async function loadNewsletter() {
  try {
    const snapshot = await db.collection('newsletter').orderBy('createdAt', 'desc').get();
    newsletterEntries = snapshot.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
    renderNewsletter();
  } catch (err) {
    console.error('Failed to load newsletter:', err);
    document.getElementById('newsletterList').innerHTML = '<div class="empty">Could not load newsletter sign-ups.</div>';
  }
}

function renderNewsletter() {
  const list = document.getElementById('newsletterList');
  if (!list) return;
  document.getElementById('newsletterCount').textContent = `${newsletterEntries.length} subscribers`;

  if (newsletterEntries.length === 0) {
    list.innerHTML = '<div class="empty">No newsletter sign-ups yet.</div>';
    return;
  }

  list.innerHTML = newsletterEntries.map((e) => `
    <div class="data-row">
      <div class="row-head">
        <span class="row-type">Subscriber</span>
        <span class="row-date">${formatTimestamp(e.createdAt)}</span>
      </div>
      <div class="row-name"><a href="mailto:${escapeHtml(e.email)}">${escapeHtml(e.email)}</a></div>
    </div>
  `).join('');
}

/* ═══════════════════════════════════════
   MONGODB ORDERS MANAGEMENT (PROTECTED)
═══════════════════════════════════════ */
let activeModalOrderId = null;

async function loadOrders() {
  try {
    adminFetch('/api/orders/stats')
      .then((r) => safeParseApiJson(r, '/api/orders/stats'))
      .then((data) => {
        if (data.success && data.stats) {
          const s = data.stats;
          if (document.getElementById('statTotalOrders')) document.getElementById('statTotalOrders').textContent = s.totalOrders || 0;
          if (document.getElementById('statTotalRevenue')) document.getElementById('statTotalRevenue').textContent = '₹' + (s.totalRevenue || 0).toLocaleString('en-IN');
          if (document.getElementById('statPendingOrders')) document.getElementById('statPendingOrders').textContent = s.pendingOrders || 0;
          if (document.getElementById('statConfirmedOrders')) document.getElementById('statConfirmedOrders').textContent = s.confirmedOrders || 0;
          if (document.getElementById('statProcessingOrders')) document.getElementById('statProcessingOrders').textContent = s.processingOrders || 0;
          if (document.getElementById('statDeliveredOrders')) document.getElementById('statDeliveredOrders').textContent = s.deliveredOrders || 0;
          if (document.getElementById('statCancelledOrders')) document.getElementById('statCancelledOrders').textContent = s.cancelledOrders || 0;
        }
      })
      .catch((err) => console.warn('Could not fetch order stats:', err));

    const res = await adminFetch('/api/orders?limit=150');
    const data = await safeParseApiJson(res, '/api/orders');
    if (res.ok && data.success) {
      orders = data.orders || [];
      renderOrders();
    } else {
      document.getElementById('ordersList').innerHTML = `<div class="empty">${escapeHtml(data.error || 'Failed to load orders from MongoDB.')}</div>`;
    }
  } catch (err) {
    console.error('Failed to load orders from MongoDB:', err);
    document.getElementById('ordersList').innerHTML = `<div class="empty">${escapeHtml(err.message || 'Backend server unreachable.')}</div>`;
  }
}

function filterOrders() {
  renderOrders();
}

function renderOrders() {
  const container = document.getElementById('ordersList');
  if (!container) return;

  const search = (document.getElementById('orderSearchInput')?.value || '').toLowerCase().trim();
  const status = document.getElementById('orderStatusFilter')?.value || 'all';
  const dateVal = document.getElementById('orderDateFilter')?.value || 'all';
  const countLabel = document.getElementById('orderCountLabel');

  const now = new Date();
  const todayStr = now.toDateString();

  const filtered = orders.filter((o) => {
    const statusMatch = status === 'all' || (o.status || '').toLowerCase() === status.toLowerCase();
    const cust = o.shippingAddress || {};
    const textSearch = (
      (o.orderNumber || '') + ' ' +
      (cust.name || '') + ' ' +
      (cust.phone || '') + ' ' +
      (cust.city || '') + ' ' +
      (cust.district || '') + ' ' +
      (cust.pincode || '')
    ).toLowerCase();
    const searchMatch = !search || textSearch.includes(search);

    let dateMatch = true;
    if (dateVal !== 'all' && o.createdAt) {
      const oDate = new Date(o.createdAt);
      if (dateVal === 'today') dateMatch = oDate.toDateString() === todayStr;
      else if (dateVal === '7days') dateMatch = ((now - oDate) / (1000 * 60 * 60 * 24)) <= 7;
      else if (dateVal === 'month') dateMatch = oDate.getMonth() === now.getMonth() && oDate.getFullYear() === now.getFullYear();
    }
    return statusMatch && searchMatch && dateMatch;
  });

  if (countLabel) countLabel.textContent = `${filtered.length} of ${orders.length} orders`;
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty">No orders found matching criteria.</div>';
    return;
  }

  container.innerHTML = filtered.map((order) => {
    const cust = order.shippingAddress || {};
    const orderDate = order.createdAt ? new Date(order.createdAt).toLocaleString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }) : '—';
    const currentStatus = (order.status || 'pending').toLowerCase();
    const statusClass = 'status-' + currentStatus;
    const items = order.items || [];

    const itemsTable = items.map((item) => {
      const qty = Number(item.quantity) || 1;
      const offerPrice = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
      const mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offerPrice;
      const lineTotal = qty * offerPrice;
      const imgTag = item.image ? `<img src="${escapeHtml(item.image)}" alt="" class="order-item-img" onerror="this.onerror=null;this.src='../images/placeholder.jpg'">` : '';
      return `
        <tr>
          <td>${imgTag}<strong>${escapeHtml(item.name || 'Cracker Item')}</strong> ${item.sku ? `<span style="font-size:0.75rem;color:#888">(${escapeHtml(item.sku)})</span>` : ''}</td>
          <td>${escapeHtml(item.packSize || item.pieces || '—')}</td>
          <td style="text-align:center">${qty}</td>
          <td style="text-align:right">${mrp > offerPrice ? `<span style="text-decoration:line-through;color:#888">₹${mrp.toLocaleString('en-IN')}</span>` : `₹${mrp.toLocaleString('en-IN')}`}</td>
          <td style="text-align:right"><strong>₹${offerPrice.toLocaleString('en-IN')}</strong></td>
          <td style="text-align:right"><strong>₹${lineTotal.toLocaleString('en-IN')}</strong></td>
        </tr>
      `;
    }).join('');

    const orderTotalMrp = Number(order.totalMrp) || 0;
    const orderTotalOffer = Number(order.total || order.subtotal) || 0;
    const orderSavings = Number(order.totalSavings || order.discount) || 0;
    const idStr = order._id || order.orderNumber;
    const locLine = [cust.addressLine1 || cust.address, cust.city, cust.district, cust.state].filter(Boolean).join(', ') + (cust.pincode ? ' - ' + cust.pincode : '');

    return `
      <div class="order-card" id="order-${idStr}">
        <div class="order-card-header">
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">
            <span class="order-num">#${escapeHtml(order.orderNumber || 'ORD-UNKNOWN')}</span>
            ${order.invoiceNumber ? `<span class="invoice-badge">📄 ${escapeHtml(order.invoiceNumber)}</span>` : ''}
            <span class="badge-status ${statusClass}">${escapeHtml(currentStatus.toUpperCase())}</span>
          </div>
          <div class="order-date">${orderDate}</div>
        </div>
        <div class="order-body">
          <div class="order-customer-box">
            <div>
              <div class="cust-name">👤 ${escapeHtml(cust.name || 'Customer')}</div>
              <div class="cust-detail">📞 <strong>Mobile:</strong> ${escapeHtml(cust.phone || 'N/A')} ${cust.email ? `&middot; ✉️ <strong>Email:</strong> ${escapeHtml(cust.email)}` : ''}</div>
              <div class="cust-detail">📍 <strong>Address:</strong> ${escapeHtml(locLine || 'N/A')}</div>
              <div class="cust-detail">💳 <strong>Payment:</strong> ${(order.paymentMethod || 'direct_order').toUpperCase()} &middot; <span style="text-transform:capitalize;font-weight:600">${escapeHtml(order.paymentStatus || 'pending')}</span></div>
              ${order.policyAcknowledgement ? `<div class="cust-detail" style="color:#166534">&#10003; Policy Acknowledged (v${order.policyAcknowledgement.policyVersion || 1})</div>` : ''}
            </div>
            <div>
              <button type="button" class="btn-view-order" onclick="openOrderDetails('${idStr}')">👁️ View Order</button>
            </div>
          </div>
          <table class="order-items-table">
            <thead>
              <tr><th>Cracker Item</th><th>Packing</th><th style="text-align:center">Qty</th><th style="text-align:right">MRP</th><th style="text-align:right">Offer Price</th><th style="text-align:right">Total</th></tr>
            </thead>
            <tbody>${itemsTable}</tbody>
          </table>
          <div class="order-footer">
            <div class="order-total-block">
              ${orderSavings > 0 ? `<div style="font-size:0.8rem;color:#888">Total MRP: <span style="text-decoration:line-through">₹${orderTotalMrp.toLocaleString('en-IN')}</span></div>` : ''}
              <div><span>Grand Total (incl. Tax/Shipping):</span> <span class="order-total-amount">₹${orderTotalOffer.toLocaleString('en-IN')}</span></div>
            </div>
            <div class="order-actions-block">
              <button type="button" class="btn-view-order" onclick="openOrderDetails('${idStr}')">👁️ View Details</button>
              <button type="button" class="btn-invoice-pdf" onclick="downloadInvoicePDF('${idStr}')">📄 Download PDF</button>
              <button type="button" class="btn-invoice-wa" onclick="shareInvoiceWhatsApp('${idStr}')">💬 WhatsApp Invoice</button>
              <label style="font-size:0.8rem;color:#666;margin-left:4px">Status:</label>
              <select class="status-select" onchange="updateOrderStatus('${idStr}', this.value)">
                <option value="pending" ${currentStatus === 'pending' ? 'selected' : ''}>Pending</option>
                <option value="confirmed" ${currentStatus === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                <option value="processing" ${currentStatus === 'processing' ? 'selected' : ''}>Processing</option>
                <option value="dispatched" ${currentStatus === 'dispatched' ? 'selected' : ''}>Dispatched</option>
                <option value="delivered" ${currentStatus === 'delivered' ? 'selected' : ''}>Delivered</option>
                <option value="cancelled" ${currentStatus === 'cancelled' ? 'selected' : ''}>Cancelled</option>
              </select>
              <button class="danger" style="padding:7px 12px;font-size:0.8rem" onclick="deleteOrder('${idStr}', '${escapeHtml(order.orderNumber || '')}')">🗑 Delete</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function openOrderDetails(orderId) {
  const order = orders.find((o) => (o._id === orderId || o.orderNumber === orderId));
  if (!order) { alert('Order details could not be found.'); return; }
  activeModalOrderId = orderId;
  const cust = order.shippingAddress || {};
  const orderDate = order.createdAt ? new Date(order.createdAt).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }) : '—';
  const status = (order.status || 'pending').toLowerCase();
  const paymentStatus = (order.paymentStatus || 'pending').toLowerCase();

  document.getElementById('modalOrderNumber').textContent = `Order #${order.orderNumber || 'ORD-UNKNOWN'}`;
  document.getElementById('modalOrderDate').textContent = `Submitted on: ${orderDate}`;

  const badgeEl = document.getElementById('modalOrderStatusBadge');
  if (badgeEl) {
    badgeEl.className = 'badge-status status-' + status;
    badgeEl.textContent = status.toUpperCase();
  }

  document.getElementById('modalCustName').textContent = cust.name || 'N/A';
  document.getElementById('modalCustPhone').textContent = cust.phone || 'N/A';
  document.getElementById('modalCustEmail').textContent = cust.email || '—';
  document.getElementById('modalCustAddress').textContent = cust.addressLine1 || cust.address || '—';
  document.getElementById('modalCustCity').textContent = cust.city || '—';
  document.getElementById('modalCustDistrict').textContent = cust.district || '—';
  document.getElementById('modalCustState').textContent = cust.state || '—';
  document.getElementById('modalCustPincode').textContent = cust.pincode || '—';

  const notesWrap = document.getElementById('modalNotesWrap');
  const notesEl = document.getElementById('modalCustNotes');
  const notesText = cust.instructions || order.notes || '';
  if (notesText) {
    if (notesWrap) notesWrap.style.display = 'block';
    if (notesEl) notesEl.textContent = notesText;
  } else if (notesWrap) {
    notesWrap.style.display = 'none';
  }

  const ackEl = document.getElementById('modalPolicyAckInfo');
  if (ackEl) {
    if (order.policyAcknowledgement && order.policyAcknowledgement.accepted) {
      const ackAt = order.policyAcknowledgement.acceptedAt ? new Date(order.policyAcknowledgement.acceptedAt).toLocaleString('en-IN') : 'recorded';
      ackEl.textContent = `✓ Policy & Safety Disclaimer acknowledged (Version ${order.policyAcknowledgement.policyVersion || 1} at ${ackAt})`;
    } else {
      ackEl.textContent = 'Policy acknowledgement not recorded (legacy order).';
    }
  }

  const tbody = document.getElementById('modalItemsTableBody');
  const items = order.items || [];
  let modalMrpCalc = 0;
  let modalOfferCalc = 0;

  if (tbody) {
    tbody.innerHTML = items.map((item) => {
      const q = Number(item.quantity) || 1;
      const offer = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
      const mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offer;
      const sub = q * offer;
      modalMrpCalc += (q * mrp);
      modalOfferCalc += sub;
      const imgTag = item.image ? `<img src="${escapeHtml(item.image)}" alt="" class="order-item-img" onerror="this.onerror=null;this.src='../images/placeholder.jpg'">` : '';
      return `
        <tr>
          <td>${imgTag}<strong>${escapeHtml(item.name || 'Cracker Item')}</strong> ${item.sku ? `<span style="font-size:0.75rem;color:#888">(${escapeHtml(item.sku)})</span>` : ''}</td>
          <td>${escapeHtml(item.category || item.type || 'Firecracker')}</td>
          <td>${escapeHtml(item.packSize || item.pieces || '—')}</td>
          <td style="text-align:center"><strong>${q}</strong></td>
          <td style="text-align:right">₹${mrp.toLocaleString('en-IN')}</td>
          <td style="text-align:right"><strong>₹${offer.toLocaleString('en-IN')}</strong></td>
          <td style="text-align:right"><strong>₹${sub.toLocaleString('en-IN')}</strong></td>
        </tr>
      `;
    }).join('');
  }

  const modalTotalMrp = Number(order.totalMrp) || modalMrpCalc;
  const modalSubtotal = Number(order.subtotal) || modalOfferCalc;
  const modalSavings = Number(order.totalSavings || order.discount) || Math.max(0, modalTotalMrp - modalSubtotal);
  const modalTax = Number(order.tax) || 0;
  const modalShipping = Number(order.shippingCharge) || 0;
  const modalTotal = Number(order.total) || (modalSubtotal + modalTax + modalShipping);

  document.getElementById('modalPaymentStatus').textContent = paymentStatus.toUpperCase();
  document.getElementById('modalPaymentMethod').textContent = (order.paymentMethod || 'direct_order').toUpperCase();
  document.getElementById('modalInvoiceNumber').textContent = order.invoiceNumber || 'Not Generated Yet';

  if (document.getElementById('modalTotalMrp')) document.getElementById('modalTotalMrp').textContent = '₹' + modalTotalMrp.toLocaleString('en-IN');
  if (document.getElementById('modalTotalSavings')) document.getElementById('modalTotalSavings').textContent = '₹' + modalSavings.toLocaleString('en-IN');
  if (document.getElementById('modalSubtotal')) document.getElementById('modalSubtotal').textContent = '₹' + modalSubtotal.toLocaleString('en-IN');
  if (document.getElementById('modalTaxLine')) document.getElementById('modalTaxLine').textContent = `${order.taxLabel || 'Applicable Taxes'}: ₹${modalTax.toLocaleString('en-IN')}`;
  if (document.getElementById('modalShippingLine')) document.getElementById('modalShippingLine').textContent = `Shipping Charges: ₹${modalShipping.toLocaleString('en-IN')}`;
  document.getElementById('modalGrandTotal').textContent = '₹' + modalTotal.toLocaleString('en-IN');

  if (document.getElementById('modalStatusSelect')) document.getElementById('modalStatusSelect').value = status;
  if (document.getElementById('modalPaymentSelect')) document.getElementById('modalPaymentSelect').value = paymentStatus;
  document.getElementById('orderDetailsModalBackdrop').style.display = 'flex';
}

function closeOrderDetailsModal() {
  const modal = document.getElementById('orderDetailsModalBackdrop');
  if (modal) modal.style.display = 'none';
  activeModalOrderId = null;
}

async function modalUpdateOrderStatus() {
  if (!activeModalOrderId) return;
  const newStatus = document.getElementById('modalStatusSelect').value;
  await updateOrderStatus(activeModalOrderId, newStatus);
  const badgeEl = document.getElementById('modalOrderStatusBadge');
  if (badgeEl) {
    badgeEl.className = 'badge-status status-' + newStatus.toLowerCase();
    badgeEl.textContent = newStatus.toUpperCase();
  }
  const ord = orders.find((o) => (o._id === activeModalOrderId || o.orderNumber === activeModalOrderId));
  if (ord && ord.invoiceNumber) {
    document.getElementById('modalInvoiceNumber').textContent = ord.invoiceNumber;
  }
}

async function modalUpdatePaymentStatus() {
  if (!activeModalOrderId) return;
  const newPayStatus = document.getElementById('modalPaymentSelect').value;
  await updateOrderPaymentStatus(activeModalOrderId, newPayStatus);
  document.getElementById('modalPaymentStatus').textContent = newPayStatus.toUpperCase();
}

function modalDownloadPDF() {
  if (!activeModalOrderId) return;
  downloadInvoicePDF(activeModalOrderId);
}

function modalDeleteOrder() {
  if (!activeModalOrderId) return;
  const ord = orders.find((o) => (o._id === activeModalOrderId || o.orderNumber === activeModalOrderId));
  const num = ord ? ord.orderNumber : activeModalOrderId;
  closeOrderDetailsModal();
  deleteOrder(activeModalOrderId, num);
}

async function updateOrderPaymentStatus(orderId, newPaymentStatus) {
  try {
    const res = await adminFetch('/api/orders/update-payment-status', {
      method: 'POST',
      body: JSON.stringify({ id: orderId, paymentStatus: newPaymentStatus })
    });
    const data = await safeParseApiJson(res, '/api/orders/update-payment-status');
    if (res.ok && data.success) {
      const ord = orders.find((o) => (o._id === orderId || o.orderNumber === orderId));
      if (ord) ord.paymentStatus = newPaymentStatus;
      renderOrders();
    } else {
      alert('Failed to update payment status: ' + (data.error || 'Server error'));
    }
  } catch (err) {
    alert('Failed to update payment status: ' + err.message);
  }
}

async function updateOrderStatus(orderId, newStatus) {
  try {
    const res = await adminFetch('/api/orders/update-status', {
      method: 'POST',
      body: JSON.stringify({ id: orderId, status: newStatus })
    });
    const data = await safeParseApiJson(res, '/api/orders/update-status');
    if (res.ok && data.success) {
      const ord = orders.find((o) => (o._id === orderId || o.orderNumber === orderId));
      if (ord) {
        ord.status = newStatus;
        if (data.invoiceNumber) ord.invoiceNumber = data.invoiceNumber;
        if (data.invoiceDate) ord.invoiceDate = data.invoiceDate;
      }
      renderOrders();
      loadOrders();
    } else {
      alert('Failed to update status: ' + (data.error || 'Server error'));
    }
  } catch (err) {
    alert('Failed to update status: ' + err.message);
  }
}

async function deleteOrder(orderId, orderNum) {
  if (!confirm(`Are you sure you want to permanently delete order #${orderNum}? This cannot be undone.`)) return;
  try {
    const res = await adminFetch('/api/orders/delete', {
      method: 'POST',
      body: JSON.stringify({ id: orderId })
    });
    const data = await safeParseApiJson(res, '/api/orders/delete');
    if (res.ok && data.success) {
      orders = orders.filter((o) => (o._id !== orderId && o.orderNumber !== orderId));
      renderOrders();
      loadOrders();
    } else {
      alert('Failed to delete order: ' + (data.error || 'Server error'));
    }
  } catch (err) {
    alert('Failed to delete order: ' + err.message);
  }
}

async function deleteAllOrders() {
  if (!orders || orders.length === 0) { alert('No orders to delete.'); return; }
  if (!confirm(`Are you sure you want to permanently delete ALL ${orders.length} orders from MongoDB?`)) return;
  try {
    const res = await adminFetch('/api/orders/delete-all', { method: 'POST' });
    const data = await safeParseApiJson(res, '/api/orders/delete-all');
    if (res.ok && data.success) {
      alert(`Successfully deleted ${data.deleted} orders.`);
      orders = [];
      renderOrders();
      loadOrders();
    } else {
      alert('Failed to delete orders: ' + (data.error || 'Server error'));
    }
  } catch (err) {
    alert('Error clearing orders: ' + err.message);
  }
}

async function deleteAllEnquiries() {
  if (!enquiries || enquiries.length === 0) { alert('No enquiries to delete.'); return; }
  if (!confirm(`Delete ALL ${enquiries.length} enquiries?`)) return;
  try {
    const snap = await db.collection('enquiries').get();
    const batch = db.batch ? db.batch() : null;
    if (batch) {
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    } else {
      await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    }
    enquiries = [];
    renderEnquiries();
    alert('All enquiries cleared.');
  } catch (err) {
    alert('Error deleting enquiries: ' + err.message);
  }
}

/* ═══════════════════════════════════════════════════════════════
   AUTOMATIC PDF INVOICE GENERATION
═══════════════════════════════════════════════════════════════ */
async function ensureInvoiceNumber(order) {
  if (order.invoiceNumber) return order.invoiceNumber;
  try {
    const id = order._id || order.orderNumber;
    const res = await adminFetch('/api/orders/generate-invoice', {
      method: 'POST',
      body: JSON.stringify({ id })
    });
    const data = await safeParseApiJson(res, '/api/orders/generate-invoice');
    if (res.ok && data.success && data.order) {
      order.invoiceNumber = data.order.invoiceNumber;
      order.invoiceDate = data.order.invoiceDate;
      renderOrders();
      return order.invoiceNumber;
    }
  } catch (e) {}
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  order.invoiceNumber = `INV-${dateStr}-${rand}`;
  order.invoiceDate = new Date();
  return order.invoiceNumber;
}

async function downloadInvoicePDF(orderId) {
  const order = orders.find((o) => (o._id === orderId || o.orderNumber === orderId));
  if (!order) { alert('Order not found.'); return null; }

  await ensureInvoiceNumber(order);
  const jsPdfLib = (window.jspdf && window.jspdf.jsPDF) ? window.jspdf.jsPDF : window.jsPDF;
  if (!jsPdfLib) { alert('PDF generator library is still loading.'); return null; }

  const doc = new jsPdfLib({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `Invoice #${order.invoiceNumber || order.orderNumber}`,
    subject: 'Order Invoice - M/s. VEL AGENCIES',
    author: 'M/s. VEL AGENCIES'
  });

  const cust = order.shippingAddress || {};
  const orderDate = order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : new Date().toLocaleDateString('en-IN');
  const invoiceDate = order.invoiceDate ? new Date(order.invoiceDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : orderDate;

  doc.setFillColor(26, 18, 8);
  doc.rect(0, 0, 210, 38, 'F');
  doc.setFillColor(184, 147, 58);
  doc.rect(0, 38, 210, 2, 'F');

  const licNo = currentLicenceData.licenceNumber || 'E/SC/TN/24/717';
  const licRef = currentLicenceData.licenceReference || 'E60760';
  const entityName = currentLicenceData.licensedEntity || 'M/s. VEL AGENCIES';

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(entityName.toUpperCase(), 14, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(220, 215, 205);
  doc.text('No.41, Parameswara Building, Bagalur Road, HOSUR - 635 109, Tamil Nadu', 14, 21);
  doc.text('Phone: +91 9443430634 | Email: hsr.velagencies@gmail.com', 14, 26);
  doc.text(`PESO Licence: ${licNo} (Ref: ${licRef})`, 14, 31);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(235, 190, 80);
  doc.text('INVOICE', 196, 17, { align: 'right' });
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('CUSTOMER BILL / RECEIPT', 196, 23, { align: 'right' });

  const boxTop = 46;
  const boxHeight = 36;
  const colWidth = 88;

  doc.setFillColor(248, 246, 240);
  doc.setDrawColor(226, 221, 210);
  doc.roundedRect(14, boxTop, colWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(184, 147, 58);
  doc.text('BILLED & DELIVERED TO:', 18, boxTop + 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(26, 18, 8);
  doc.text(cust.name || 'Customer', 18, boxTop + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(70, 70, 70);
  doc.text(`Mobile: ${cust.phone || 'N/A'}${cust.email ? ' | Email: ' + cust.email : ''}`, 18, boxTop + 18, { maxWidth: 80 });
  doc.text(`Address: ${cust.addressLine1 || cust.address || ''}`, 18, boxTop + 23, { maxWidth: 80 });
  const locLine = [cust.city, cust.district, cust.state].filter(Boolean).join(', ') + (cust.pincode ? ' - ' + cust.pincode : '');
  doc.text(locLine, 18, boxTop + 29, { maxWidth: 80 });

  const rightX = 108;
  doc.setFillColor(248, 246, 240);
  doc.roundedRect(rightX, boxTop, colWidth, boxHeight, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(184, 147, 58);
  doc.text('INVOICE INFORMATION:', rightX + 4, boxTop + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 70);
  doc.text('Invoice No:', rightX + 4, boxTop + 13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(26, 18, 8);
  doc.text(order.invoiceNumber || 'INV-PENDING', rightX + 32, boxTop + 13);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(70, 70, 70);
  doc.text('Invoice Date:', rightX + 4, boxTop + 18);
  doc.text(invoiceDate, rightX + 32, boxTop + 18);
  doc.text('Order ID:', rightX + 4, boxTop + 23);
  doc.text(`#${order.orderNumber || '—'}`, rightX + 32, boxTop + 23);
  doc.text('Order Status:', rightX + 4, boxTop + 28);
  doc.text((order.status || 'Pending').toUpperCase(), rightX + 32, boxTop + 28);
  doc.text('Payment Status:', rightX + 4, boxTop + 33);
  doc.text((order.paymentStatus || 'Pending').toUpperCase(), rightX + 32, boxTop + 33);

  const items = order.items || [];
  let totalMrpCalc = 0;
  let totalOfferCalc = 0;
  const tableRows = items.map((item, index) => {
    const qty = Number(item.quantity) || 1;
    const offer = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
    const mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offer;
    const total = qty * offer;
    totalMrpCalc += (qty * mrp);
    totalOfferCalc += total;
    return [
      String(index + 1),
      `${item.name || 'Cracker Item'}${item.sku ? ` (${item.sku})` : ''}`,
      item.category || 'Fireworks',
      item.packSize || item.pieces || '—',
      String(qty),
      `Rs. ${mrp.toLocaleString('en-IN')}`,
      `Rs. ${offer.toLocaleString('en-IN')}`,
      `Rs. ${total.toLocaleString('en-IN')}`
    ];
  });

  if (doc.autoTable) {
    doc.autoTable({
      startY: 86,
      head: [['#', 'Item Description', 'Category', 'Pack Size', 'Qty', 'MRP', 'Offer Rate', 'Amount']],
      body: tableRows,
      theme: 'grid',
      margin: { left: 14, right: 14, top: 42, bottom: 20 },
      tableWidth: 182,
      styles: { fontSize: 8, cellPadding: 2.6, textColor: [30, 30, 30], lineColor: [226, 221, 210] },
      headStyles: { fillColor: [26, 18, 8], textColor: [255, 255, 255], fontStyle: 'bold' }
    });
  }

  let currentY = doc.lastAutoTable ? doc.lastAutoTable.finalY + 6 : 140;
  if (currentY + 70 > 280) {
    doc.addPage('a4', 'portrait');
    currentY = 20;
  }

  const totalMrp = Number(order.totalMrp) || totalMrpCalc;
  const subtotal = Number(order.subtotal) || totalOfferCalc;
  const savings = Number(order.totalSavings || order.discount) || Math.max(0, totalMrp - subtotal);
  const tax = Number(order.tax) || 0;
  const ship = Number(order.shippingCharge) || 0;
  const grandTotal = Number(order.total) || (subtotal + tax + ship);

  const sumBoxX = 114;
  const sumBoxY = currentY;
  const sumBoxW = 82;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 221, 210);
  doc.roundedRect(sumBoxX, sumBoxY, sumBoxW, 48, 2, 2, 'FD');

  doc.setFontSize(8.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(90, 90, 90);
  doc.text('Total MRP Value:', sumBoxX + 6, sumBoxY + 7);
  doc.text(`Rs. ${totalMrp.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 7, { align: 'right' });
  doc.setTextColor(22, 101, 52);
  doc.text('Discount / Savings:', sumBoxX + 6, sumBoxY + 13);
  doc.text(`- Rs. ${savings.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 13, { align: 'right' });
  doc.setTextColor(70, 70, 70);
  doc.text('Subtotal:', sumBoxX + 6, sumBoxY + 19);
  doc.text(`Rs. ${subtotal.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 19, { align: 'right' });
  doc.text(`${order.taxLabel || 'Applicable Taxes'}:`, sumBoxX + 6, sumBoxY + 25);
  doc.text(`Rs. ${tax.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 25, { align: 'right' });
  doc.text('Shipping Charges:', sumBoxX + 6, sumBoxY + 31);
  doc.text(`Rs. ${ship.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 31, { align: 'right' });

  doc.setDrawColor(184, 147, 58);
  doc.line(sumBoxX + 4, sumBoxY + 35, sumBoxX + sumBoxW - 4, sumBoxY + 35);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.setTextColor(184, 147, 58);
  doc.text('Final Total:', sumBoxX + 6, sumBoxY + 42);
  doc.text(`Rs. ${grandTotal.toLocaleString('en-IN')}`, sumBoxX + sumBoxW - 6, sumBoxY + 42, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(26, 18, 8);
  doc.text('Safety & Compliance Guidelines:', 14, sumBoxY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(90, 90, 90);
  [
    '• Handle & ignite fireworks strictly per manufacturer instructions.',
    '• Use outdoors only under adult supervision; keep water & sand nearby.',
    '• Store in a cool, dry place away from children and heat sources.',
    '• Fulfillment is subject to applicable Central, State & PESO rules.'
  ].forEach((n, idx) => doc.text(n, 14, sumBoxY + 14 + (idx * 4.8)));

  const filename = `Invoice_${order.invoiceNumber || order.orderNumber}.pdf`;
  doc.save(filename);
  return { doc, filename, order };
}

async function shareInvoiceWhatsApp(orderId) {
  const order = orders.find((o) => (o._id === orderId || o.orderNumber === orderId));
  if (!order) { alert('Order not found.'); return; }
  const result = await downloadInvoicePDF(orderId);
  const cust = order.shippingAddress || {};
  const rawPhone = (cust.phone || '').replace(/[^0-9]/g, '');
  const cleanPhone = rawPhone.length === 10 ? '91' + rawPhone : rawPhone;
  if (!cleanPhone) { alert('No valid phone number found for this customer.'); return; }

  const grandTotal = Number(order.total || order.subtotal) || 0;
  const invoiceNum = order.invoiceNumber || 'INV-PENDING';
  const msg = [
    `🎆 *M/s. VEL AGENCIES - ORDER DETAILS* 🎆`,
    `*Invoice No:* ${invoiceNum}`,
    `*Order ID:* #${order.orderNumber || ''}`,
    `*Total Value:* ₹${grandTotal.toLocaleString('en-IN')}`,
    `*Status:* ${(order.status || 'Pending').toUpperCase()}`,
    `📄 PDF Invoice (*${result ? result.filename : 'Invoice.pdf'}*) generated.`
  ].join('\n');

  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
}

/* ═══════════════════════════════════════
   CATEGORY & CRACKER TYPE MANAGEMENT
═══════════════════════════════════════ */
async function loadCategories() {
  try {
    const res = await publicApiFetch('/api/categories');
    const data = await safeParseApiJson(res, '/api/categories');
    if (res.ok && data.success && Array.isArray(data.categories)) {
      categories = data.categories;
      renderCategories();
      populateCategoryAndTypeSelects();
    }
  } catch (err) {
    console.warn('Could not load categories:', err);
  }
}

function renderCategories() {
  const container = document.getElementById('categoriesList');
  if (!container) return;
  const search = (document.getElementById('categorySearchInput')?.value || '').toLowerCase().trim();
  const label = document.getElementById('categoryCountLabel');
  const filtered = categories.filter((c) => !search || (c.name || '').toLowerCase().includes(search) || (c.slug || '').toLowerCase().includes(search));
  if (label) label.textContent = `${filtered.length} of ${categories.length} categories`;
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty" style="grid-column:1/-1">No categories found.</div>';
    return;
  }
  container.innerHTML = filtered.map((c) => {
    const catId = c._id || c.slug;
    const typeCount = crackerTypes.filter((t) => t.categorySlug === c.slug).length;
    return `
      <div class="item-manage-card">
        <div>
          <div class="item-manage-head"><h3 class="item-manage-title">📁 ${escapeHtml(c.name)}</h3><span class="item-slug-pill">${escapeHtml(c.slug)}</span></div>
          <span class="item-category-pill">${typeCount} Cracker Types</span>
          <p class="item-desc">${escapeHtml(c.description || 'No description provided.')}</p>
        </div>
        <div class="item-actions">
          <button type="button" class="secondary" onclick="openCategoryModal('${catId}')">✏️ Edit</button>
          <button type="button" class="danger" onclick="deleteCategory('${catId}', '${escapeHtml(c.name)}')">🗑 Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

function autoSlugCategory() {
  const name = document.getElementById('cat_name').value;
  const slugInput = document.getElementById('cat_slug');
  if (slugInput && !slugInput.dataset.manual) {
    slugInput.value = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }
}

function openCategoryModal(catId) {
  const modal = document.getElementById('categoryModalBackdrop');
  const title = document.getElementById('categoryModalTitle');
  const form = document.getElementById('categoryForm');
  const idInput = document.getElementById('categoryId');
  const nameInput = document.getElementById('cat_name');
  const slugInput = document.getElementById('cat_slug');
  const descInput = document.getElementById('cat_description');
  document.getElementById('categoryFormError').textContent = '';
  form.reset();
  slugInput.dataset.manual = '';

  if (catId) {
    const cat = categories.find((c) => c._id === catId || c.slug === catId);
    if (cat) {
      title.textContent = 'Edit Product Category';
      idInput.value = cat._id || cat.slug;
      nameInput.value = cat.name || '';
      slugInput.value = cat.slug || '';
      slugInput.dataset.manual = 'true';
      descInput.value = cat.description || '';
    }
  } else {
    title.textContent = 'Add Product Category';
    idInput.value = '';
  }
  modal.style.display = 'flex';
}

function closeCategoryModal() {
  const modal = document.getElementById('categoryModalBackdrop');
  if (modal) modal.style.display = 'none';
}

async function saveCategory(event) {
  event.preventDefault();
  const id = document.getElementById('categoryId').value.trim();
  const name = document.getElementById('cat_name').value.trim();
  const slug = document.getElementById('cat_slug').value.trim().toLowerCase();
  const description = document.getElementById('cat_description').value.trim();
  const errEl = document.getElementById('categoryFormError');
  const btn = document.getElementById('saveCategoryBtn');

  if (!name || !slug) { errEl.textContent = 'Category name and slug are required.'; return false; }
  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    const endpoint = id ? '/api/categories/update' : '/api/categories';
    const payload = id ? { id, name, slug, description } : { name, slug, description };
    const res = await adminFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
    const data = await safeParseApiJson(res, endpoint);
    if (res.ok && data.success) {
      closeCategoryModal();
      await loadCategories();
    } else {
      errEl.textContent = data.error || 'Failed to save category.';
    }
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save Category';
  }
  return false;
}

async function deleteCategory(id, name) {
  if (!confirm(`Delete category "${name}"?`)) return;
  try {
    const res = await adminFetch('/api/categories/delete', { method: 'POST', body: JSON.stringify({ id }) });
    const data = await safeParseApiJson(res, '/api/categories/delete');
    if (res.ok && data.success) await loadCategories();
    else alert(data.error || 'Failed to delete category');
  } catch (err) {
    alert(err.message);
  }
}

async function loadTypes() {
  try {
    const res = await publicApiFetch('/api/types');
    const data = await safeParseApiJson(res, '/api/types');
    if (res.ok && data.success && Array.isArray(data.types)) {
      crackerTypes = data.types;
      renderTypes();
      populateCategoryAndTypeSelects();
    }
  } catch (err) {
    console.warn('Could not load cracker types:', err);
  }
}

function renderTypes() {
  const container = document.getElementById('typesList');
  if (!container) return;
  const search = (document.getElementById('typeSearchInput')?.value || '').toLowerCase().trim();
  const catFilter = document.getElementById('typeCategoryFilter')?.value || 'all';
  const label = document.getElementById('typeCountLabel');

  const filtered = crackerTypes.filter((t) => {
    const catMatch = catFilter === 'all' || t.categorySlug === catFilter;
    const textMatch = !search || (t.name || '').toLowerCase().includes(search) || (t.slug || '').toLowerCase().includes(search);
    return catMatch && textMatch;
  });

  if (label) label.textContent = `${filtered.length} of ${crackerTypes.length} cracker types`;
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty" style="grid-column:1/-1">No cracker types found.</div>';
    return;
  }
  container.innerHTML = filtered.map((t) => {
    const typeId = t._id || t.slug;
    const parentCat = categories.find((c) => c.slug === t.categorySlug);
    return `
      <div class="item-manage-card">
        <div>
          <div class="item-manage-head"><h3 class="item-manage-title">🏷️ ${escapeHtml(t.name)}</h3><span class="item-slug-pill">${escapeHtml(t.slug)}</span></div>
          <span class="item-category-pill">📁 ${escapeHtml(parentCat ? parentCat.name : (t.categorySlug || 'General'))}</span>
          <p class="item-desc">${escapeHtml(t.description || 'No description provided.')}</p>
        </div>
        <div class="item-actions">
          <button type="button" class="secondary" onclick="openTypeModal('${typeId}')">✏️ Edit</button>
          <button type="button" class="danger" onclick="deleteType('${typeId}', '${escapeHtml(t.name)}')">🗑 Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

function autoSlugType() {
  const name = document.getElementById('typ_name').value;
  const slugInput = document.getElementById('typ_slug');
  if (slugInput && !slugInput.dataset.manual) {
    slugInput.value = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }
}

function openTypeModal(typeId) {
  const modal = document.getElementById('typeModalBackdrop');
  const title = document.getElementById('typeModalTitle');
  const form = document.getElementById('typeForm');
  const idInput = document.getElementById('typeId');
  const nameInput = document.getElementById('typ_name');
  const slugInput = document.getElementById('typ_slug');
  const catSelect = document.getElementById('typ_category');
  const descInput = document.getElementById('typ_description');
  document.getElementById('typeFormError').textContent = '';
  form.reset();
  slugInput.dataset.manual = '';

  catSelect.innerHTML = '<option value="">Select Category</option>' + categories.map((c) => `
    <option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>
  `).join('');

  if (typeId) {
    const t = crackerTypes.find((it) => it._id === typeId || it.slug === typeId);
    if (t) {
      title.textContent = 'Edit Cracker Type';
      idInput.value = t._id || t.slug;
      nameInput.value = t.name || '';
      slugInput.value = t.slug || '';
      slugInput.dataset.manual = 'true';
      catSelect.value = t.categorySlug || '';
      descInput.value = t.description || '';
    }
  } else {
    title.textContent = 'Add Cracker Type';
    idInput.value = '';
  }
  modal.style.display = 'flex';
}

function closeTypeModal() {
  const modal = document.getElementById('typeModalBackdrop');
  if (modal) modal.style.display = 'none';
}

async function saveType(event) {
  event.preventDefault();
  const id = document.getElementById('typeId').value.trim();
  const name = document.getElementById('typ_name').value.trim();
  const slug = document.getElementById('typ_slug').value.trim().toLowerCase();
  const categorySlug = document.getElementById('typ_category').value.trim();
  const description = document.getElementById('typ_description').value.trim();
  const errEl = document.getElementById('typeFormError');
  const btn = document.getElementById('saveTypeBtn');

  if (!name || !slug || !categorySlug) { errEl.textContent = 'Name, slug, and parent category are required.'; return false; }
  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    const endpoint = id ? '/api/types/update' : '/api/types';
    const payload = id ? { id, name, slug, categorySlug, description } : { name, slug, categorySlug, description };
    const res = await adminFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
    const data = await safeParseApiJson(res, endpoint);
    if (res.ok && data.success) {
      closeTypeModal();
      await loadTypes();
    } else {
      errEl.textContent = data.error || 'Failed to save cracker type.';
    }
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save Cracker Type';
  }
  return false;
}

async function deleteType(id, name) {
  if (!confirm(`Delete cracker type "${name}"?`)) return;
  try {
    const res = await adminFetch('/api/types/delete', { method: 'POST', body: JSON.stringify({ id }) });
    const data = await safeParseApiJson(res, '/api/types/delete');
    if (res.ok && data.success) await loadTypes();
    else alert(data.error || 'Failed to delete cracker type');
  } catch (err) {
    alert(err.message);
  }
}

function populateCategoryAndTypeSelects() {
  const fMaterial = document.getElementById('f_material');
  if (fMaterial && categories.length > 0) {
    const cur = fMaterial.value;
    fMaterial.innerHTML = categories.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('');
    if (cur && categories.some((c) => c.slug === cur)) fMaterial.value = cur;
  }
  const fType = document.getElementById('f_type');
  if (fType && crackerTypes.length > 0) {
    const cur = fType.value;
    fType.innerHTML = crackerTypes.map((t) => `<option value="${escapeHtml(t.slug)}">${escapeHtml(t.name)}</option>`).join('');
    if (cur && crackerTypes.some((t) => t.slug === cur)) fType.value = cur;
  }
  const matFilter = document.getElementById('materialFilterAdmin');
  if (matFilter && categories.length > 0) {
    const cur = matFilter.value;
    matFilter.innerHTML = '<option value="all">All Categories</option>' + categories.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('');
    if (cur) matFilter.value = cur;
  }
  const typFilter = document.getElementById('typeFilterAdmin');
  if (typFilter && crackerTypes.length > 0) {
    const cur = typFilter.value;
    typFilter.innerHTML = '<option value="all">All Types</option>' + crackerTypes.map((t) => `<option value="${escapeHtml(t.slug)}">${escapeHtml(t.name)}</option>`).join('');
    if (cur) typFilter.value = cur;
  }
  const tCatFilter = document.getElementById('typeCategoryFilter');
  if (tCatFilter && categories.length > 0) {
    const cur = tCatFilter.value;
    tCatFilter.innerHTML = '<option value="all">All Categories</option>' + categories.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('');
    if (cur) tCatFilter.value = cur;
  }
}

loadCategories();
loadTypes();

/* ═══════════════════════════════════════
   GLOBAL STOREWIDE OFFER MANAGEMENT
═══════════════════════════════════════ */
let currentOfferData = {
  enabled: true,
  percentage: 80,
  title: 'Diwali Mega Bumper Offer',
  banner: '💥 Diwali Mega Bumper Sale: Flat 80% OFF on all crackers! Factory Direct Prices.'
};

async function loadOfferSettings() {
  try {
    const res = await publicApiFetch('/api/settings/offer');
    const data = await safeParseApiJson(res, '/api/settings/offer');
    if (res.ok && data.success && data.offer) {
      currentOfferData = data.offer;
      if (document.getElementById('offerEnabled')) document.getElementById('offerEnabled').checked = Boolean(data.offer.enabled);
      if (document.getElementById('offerPercentInput')) document.getElementById('offerPercentInput').value = data.offer.percentage !== undefined ? data.offer.percentage : 80;
      if (document.getElementById('offerBannerInput')) document.getElementById('offerBannerInput').value = data.offer.banner || '';
      updateOfferPreview();
    }
  } catch (err) {
    console.warn('Could not load offer settings:', err);
  }
}

function setOfferPreset(pct) {
  const pctEl = document.getElementById('offerPercentInput');
  if (pctEl) {
    pctEl.value = pct;
    updateOfferPreview();
  }
}

function updateOfferPreview() {
  const enabled = document.getElementById('offerEnabled')?.checked ?? true;
  const pct = parseInt(document.getElementById('offerPercentInput')?.value, 10) || 0;
  const badgeEl = document.getElementById('previewBadge');
  const offerPriceEl = document.getElementById('previewOfferPrice');
  const origPriceEl = document.getElementById('previewOriginalPrice');
  const savingsTextEl = document.getElementById('previewSavingsText');
  const sampleMrp = 1460;

  if (enabled && pct > 0) {
    const offerPrice = Math.round(sampleMrp * (1 - (pct / 100)));
    const savings = sampleMrp - offerPrice;
    if (badgeEl) { badgeEl.style.display = 'block'; badgeEl.textContent = `${pct}% off`; }
    if (offerPriceEl) offerPriceEl.textContent = `₹${offerPrice.toLocaleString('en-IN')}`;
    if (origPriceEl) { origPriceEl.style.display = 'inline'; origPriceEl.textContent = `₹${sampleMrp.toLocaleString('en-IN')}`; }
    if (savingsTextEl) { savingsTextEl.style.display = 'block'; savingsTextEl.textContent = `Customer Saves ₹${savings.toLocaleString('en-IN')} (${pct}% OFF)`; }
  } else {
    if (badgeEl) badgeEl.style.display = 'none';
    if (offerPriceEl) offerPriceEl.textContent = `₹${sampleMrp.toLocaleString('en-IN')}`;
    if (origPriceEl) origPriceEl.style.display = 'none';
    if (savingsTextEl) { savingsTextEl.style.display = 'block'; savingsTextEl.textContent = `Standard Pricing (Storewide discount disabled)`; }
  }
}

async function saveOfferSettings() {
  const enabled = document.getElementById('offerEnabled')?.checked ?? true;
  const percentage = parseInt(document.getElementById('offerPercentInput')?.value, 10) || 80;
  const banner = document.getElementById('offerBannerInput')?.value.trim() || '';
  const alertEl = document.getElementById('offerSaveAlert');

  if (percentage <= 0 || percentage >= 100) {
    if (alertEl) {
      alertEl.style.display = 'block';
      alertEl.textContent = 'Please enter a valid discount percentage between 1% and 99%.';
    }
    return;
  }

  try {
    const res = await adminFetch('/api/settings/offer', {
      method: 'POST',
      body: JSON.stringify({ enabled, percentage, banner })
    });
    const data = await safeParseApiJson(res, '/api/settings/offer');
    if (res.ok && data.success) {
      currentOfferData = data.offer || { enabled, percentage, banner };
      if (alertEl) {
        alertEl.style.display = 'block';
        alertEl.style.background = '#f0fdf4';
        alertEl.style.color = '#166534';
        alertEl.style.border = '1px solid #bbf7d0';
        alertEl.innerHTML = `✅ <strong>Success!</strong> Storewide discount set to <strong>${percentage}% OFF</strong>.`;
      }
    } else if (alertEl) {
      alertEl.style.display = 'block';
      alertEl.textContent = 'Failed to save offer: ' + (data.error || 'Server error');
    }
  } catch (err) {
    if (alertEl) {
      alertEl.style.display = 'block';
      alertEl.textContent = 'Error saving offer: ' + err.message;
    }
  }
}
