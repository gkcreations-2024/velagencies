/* ═══════════════════════════════════════════════════════════════
   VEL AGENCIES — FRONTEND LOGIC & COMPLIANCE ENGINE
   Public catalog shows only verified & active products.
   Pricing, tax, shipping, and delivery restrictions are validated
   authoritatively on the backend (/api/checkout/calculate & /api/orders).
═══════════════════════════════════════════════════════════════ */

var DEFAULT_LEGAL_SALES_NOTICE =
  'Sale, purchase, transportation and delivery of fireworks are subject to applicable Central and State laws, local regulations, PESO requirements and other relevant statutory restrictions. Orders will only be accepted and fulfilled where legally permitted and within authorized service locations. Customers must comply with all applicable legal requirements.';

var DEFAULT_SAFETY_DISCLAIMER =
  "WARNING: Fireworks are hazardous products. They must be handled, stored and used strictly in accordance with the manufacturer's instructions, product-specific safety warnings and applicable regulatory requirements. Improper handling or use may cause serious injury, fire or property damage. Keep fireworks away from children and unauthorized persons. Follow all applicable safety precautions.";

var complianceData = {
  loaded: false,
  licence: {
    licensedEntity: 'M/s. VEL AGENCIES',
    licenceNumber: 'E/SC/TN/24/717',
    licenceReference: 'E60760',
    issuingAuthority: 'Petroleum and Explosives Safety Organisation (PESO)',
    verificationStatus: 'pending_verification',
    verificationNotes: 'Submitted licence details pending verification against the original uploaded document.',
    documentAvailable: false,
    documentUrl: null
  },
  policies: {
    version: 1,
    legalSalesNotice: DEFAULT_LEGAL_SALES_NOTICE,
    safetyDisclaimer: DEFAULT_SAFETY_DISCLAIMER,
    refundCancellation: null,
    termsConditions: '',
    deliveryPolicy: '',
    privacyPolicy: '',
    safetyGuide: ''
  },
  delivery: {
    restrictionMode: 'allow_list',
    permittedStates: ['Tamil Nadu'],
    permittedDistricts: [],
    permittedPincodes: [],
    restrictedStates: ['Delhi', 'NCT of Delhi', 'Chandigarh'],
    restrictedDistricts: [],
    restrictedPincodes: [],
    defaultShippingCharge: 0,
    freeShippingThreshold: 0,
    restrictionNotice: ''
  },
  tax: {
    taxEnabled: false,
    taxLabel: 'Applicable Taxes (GST)',
    taxRate: 0
  }
};

/* ═══════════════════════════════════════
   NAVIGATION & CLEAN URL ROUTING
═══════════════════════════════════════ */
var currentPage = 'home';
var currentProductCode = null;

var ROUTE_ALIASES = {
  '': 'home',
  'home': 'home',
  'about': 'about',
  'collections': 'collections',
  'catalog': 'catalog',
  'contact': 'contact',
  'licence-information': 'licence-information',
  'refund-cancellation-policy': 'refund-cancellation-policy',
  'safety-information': 'safety-information',
  'privacy': 'privacy',
  'privacy-policy': 'privacy',
  'terms': 'terms',
  'terms-and-conditions': 'terms',
  'shipping': 'shipping',
  'shipping-delivery-policy': 'shipping',
  'faq': 'faq',
  'product': 'product'
};

function getCleanPathForPage(pageId, param) {
  if (pageId === 'home') return '/';
  if (pageId === 'privacy') return '/privacy-policy';
  if (pageId === 'terms') return '/terms-and-conditions';
  if (pageId === 'shipping') return '/shipping-delivery-policy';
  if (pageId === 'product' && param) return '/product/' + encodeURIComponent(param);
  return '/' + pageId;
}

function navigate(page, param, skipHistory) {
  var resolved = ROUTE_ALIASES[page] || page;
  var target = document.getElementById('page-' + resolved);
  if (!target) {
    resolved = 'home';
    target = document.getElementById('page-home');
  }

  document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-links a').forEach(function (a) {
    a.classList.toggle('active', a.dataset.page === resolved);
  });

  currentPage = resolved;
  if (resolved === 'product' && param) {
    currentProductCode = param;
  }

  window.scrollTo(0, 0);
  var navLinksEl = document.getElementById('navLinks');
  if (navLinksEl) navLinksEl.classList.remove('mobile-open');

  if (!skipHistory && history.pushState) {
    var cleanPath = getCleanPathForPage(resolved, param || currentProductCode);
    if (window.location.pathname !== cleanPath) {
      history.pushState({ page: resolved, param: param || currentProductCode }, '', cleanPath);
    }
  }

  setTimeout(initFadeUps, 100);
  if ((resolved === 'catalog' || resolved === 'product') && !productsLoaded) {
    loadProductsFromFirestore().then(function () {
      if (resolved === 'product' && (param || currentProductCode)) {
        renderProductDetailPage(param || currentProductCode);
      }
    });
  } else if (resolved === 'product' && (param || currentProductCode)) {
    renderProductDetailPage(param || currentProductCode);
  }
}

function resolveRouteFromLocation() {
  var pathStr = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '');
  if (pathStr.indexOf('product/') === 0) {
    var prodCode = decodeURIComponent(pathStr.slice('product/'.length));
    return { page: 'product', param: prodCode };
  }
  if (pathStr && ROUTE_ALIASES[pathStr]) {
    return { page: ROUTE_ALIASES[pathStr], param: null };
  }
  var hash = (window.location.hash || '').replace(/^#/, '');
  if (hash.indexOf('product/') === 0) {
    return { page: 'product', param: decodeURIComponent(hash.slice('product/'.length)) };
  }
  if (hash && ROUTE_ALIASES[hash]) {
    return { page: ROUTE_ALIASES[hash], param: null };
  }
  return { page: 'home', param: null };
}

function initRouting() {
  var route = resolveRouteFromLocation();
  if (route.page && (route.page !== 'home' || route.param)) {
    navigate(route.page, route.param, true);
  }
}

window.addEventListener('popstate', function () {
  var route = resolveRouteFromLocation();
  navigate(route.page, route.param, true);
});

window.addEventListener('hashchange', function () {
  var route = resolveRouteFromLocation();
  if (route.page && (route.page !== currentPage || route.param !== currentProductCode)) {
    navigate(route.page, route.param, true);
  }
});

function toggleMobileMenu() {
  var el = document.getElementById('navLinks');
  if (el) el.classList.toggle('mobile-open');
}

window.addEventListener('scroll', function () {
  var nav = document.getElementById('nav');
  if (nav) nav.classList.toggle('scrolled', window.scrollY > 50);
});

/* ═══════════════════════════════════════
   FADE-UP ANIMATIONS
═══════════════════════════════════════ */
function initFadeUps() {
  var els = document.querySelectorAll('.page.active .fade-up');
  if ('IntersectionObserver' in window) {
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) e.target.classList.add('visible');
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    els.forEach(function (el) { obs.observe(el); });
  } else {
    els.forEach(function (el) { el.classList.add('visible'); });
  }
}
setTimeout(initFadeUps, 200);

/* ═══════════════════════════════════════
   TESTIMONIALS SLIDER
═══════════════════════════════════════ */
var testiIndex = 0;
var testiTimer;

function goTesti(i) {
  var cards = document.querySelectorAll('.testi-card');
  var dots = document.querySelectorAll('.testi-dot');
  if (!cards.length) return;
  cards.forEach(function (c) { c.classList.remove('active'); });
  dots.forEach(function (d) { d.classList.remove('active'); });
  testiIndex = i % cards.length;
  cards[testiIndex].classList.add('active');
  if (dots[testiIndex]) dots[testiIndex].classList.add('active');
  clearTimeout(testiTimer);
  testiTimer = setTimeout(function () { goTesti((testiIndex + 1) % cards.length); }, 5000);
}
testiTimer = setTimeout(function () { goTesti(1); }, 5000);

/* ═══════════════════════════════════════
   WHATSAPP ENQUIRY
═══════════════════════════════════════ */
var WHATSAPP_NUMBER = '919443430634';

function sendToWhatsApp(message) {
  window.open('https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(message), '_blank');
}

/* ═══════════════════════════════════════
   COMPLIANCE WIDGETS, LICENCE & POLICIES
═══════════════════════════════════════ */
function renderSharedFooters() {
  var homeFooter = document.querySelector('#page-home footer.site-footer');
  if (!homeFooter) return;
  var templateHtml = homeFooter.innerHTML;
  document.querySelectorAll('footer.site-footer[data-shared-footer]').forEach(function (footer) {
    var emailId = footer.getAttribute('data-shared-footer');
    if (emailId && emailId !== 'footerEmail') {
      footer.innerHTML = templateHtml.replace('id="footerEmail"', 'id="' + emailId + '"');
    }
  });
}

function renderComplianceWidgets() {
  var legalText = (complianceData.policies && complianceData.policies.legalSalesNotice) || DEFAULT_LEGAL_SALES_NOTICE;
  var safetyText = (complianceData.policies && complianceData.policies.safetyDisclaimer) || DEFAULT_SAFETY_DISCLAIMER;

  document.querySelectorAll('[data-legal-notice]').forEach(function (el) {
    var mode = el.getAttribute('data-legal-notice');
    if (mode === 'footer') {
      el.innerHTML =
        '<div class="footer-notice-card legal">' +
          '<div class="footer-notice-head">' +
            '<span class="footer-notice-badge legal">&#9878;&#65039; Legal Sales &amp; Delivery Notice</span>' +
            '<a class="footer-notice-link" onclick="navigate(\'shipping\')">Delivery Rules &rarr;</a>' +
          '</div>' +
          '<p class="footer-notice-text">' + escapeHtmlCat(legalText) + '</p>' +
        '</div>';
    } else if (mode === 'compact') {
      el.innerHTML =
        '<div class="compliance-compact-box legal">' +
          '<strong>&#9878;&#65039; Legal Sales &amp; Delivery Notice:</strong> ' + escapeHtmlCat(legalText) +
        '</div>';
    } else {
      el.innerHTML =
        '<div class="compliance-card-title">&#9878;&#65039; Legal Sales &amp; Delivery Restrictions</div>' +
        '<p style="margin:0">' + escapeHtmlCat(legalText) + '</p>';
    }
  });

  document.querySelectorAll('[data-hazard-disclaimer]').forEach(function (el) {
    var mode = el.getAttribute('data-hazard-disclaimer');
    if (mode === 'footer') {
      el.innerHTML =
        '<div class="footer-notice-card hazard">' +
          '<div class="footer-notice-head">' +
            '<span class="footer-notice-badge hazard">&#9888;&#65039; Fireworks Hazard Disclaimer</span>' +
            '<a class="footer-notice-link" onclick="navigate(\'safety-information\')">Safety Guide &rarr;</a>' +
          '</div>' +
          '<p class="footer-notice-text">' + escapeHtmlCat(safetyText) + '</p>' +
        '</div>';
    } else if (mode === 'compact') {
      el.innerHTML =
        '<div class="compliance-compact-box hazard">' +
          '<strong>&#9888;&#65039; Fireworks Hazard Disclaimer:</strong> ' + escapeHtmlCat(safetyText) +
        '</div>';
    } else {
      el.innerHTML =
        '<div class="compliance-card-title">&#9888;&#65039; Fireworks Hazard Disclaimer</div>' +
        '<p style="margin:0">' + escapeHtmlCat(safetyText) + '</p>';
    }
  });
}

function renderLicenceAndPoliciesUI() {
  var lic = complianceData.licence || {};
  var pol = complianceData.policies || {};
  var deliv = complianceData.delivery || {};
  var tax = complianceData.tax || {};

  var statusMap = {
    verified: { label: 'Verified Against Original Document', cls: 'verified' },
    rejected: { label: 'Verification Required', cls: 'rejected' },
    pending_verification: { label: 'Pending Verification', cls: 'pending' }
  };
  var st = statusMap[lic.verificationStatus] || statusMap.pending_verification;

  document.querySelectorAll('[data-licence-entity]').forEach(function (el) {
    el.textContent = lic.licensedEntity || 'M/s. VEL AGENCIES';
  });
  document.querySelectorAll('[data-licence-number]').forEach(function (el) {
    el.textContent = lic.licenceNumber || 'E/SC/TN/24/717';
  });
  document.querySelectorAll('[data-licence-ref]').forEach(function (el) {
    el.textContent = lic.licenceReference || 'E60760';
  });
  document.querySelectorAll('[data-licence-notes]').forEach(function (el) {
    el.textContent = lic.verificationNotes || 'Submitted licence details pending verification against the original document.';
  });
  document.querySelectorAll('[data-licence-status-badge]').forEach(function (el) {
    el.textContent = st.label;
    el.className = 'licence-status-pill ' + st.cls;
  });

  // Dedicated Licence Information Page
  var licEntityEl = document.getElementById('licPageEntity');
  var licNumEl = document.getElementById('licPageNumber');
  var licRefEl = document.getElementById('licPageReference');
  var licAuthEl = document.getElementById('licPageAuthority');
  var licVerInfoEl = document.getElementById('licPageVerifiedInfo');
  var licStatusBadgeEl = document.getElementById('licPageStatusBadge');
  var licNotesEl = document.getElementById('licPageNotes');
  var licDocEl = document.getElementById('licPageDocSection');

  if (licEntityEl) licEntityEl.textContent = lic.licensedEntity || 'M/s. VEL AGENCIES';
  if (licNumEl) licNumEl.textContent = lic.licenceNumber || 'E/SC/TN/24/717';
  if (licRefEl) licRefEl.textContent = lic.licenceReference || 'E60760';
  if (licAuthEl) licAuthEl.textContent = lic.issuingAuthority || 'Petroleum and Explosives Safety Organisation (PESO)';
  if (licStatusBadgeEl) {
    licStatusBadgeEl.textContent = st.label;
    licStatusBadgeEl.className = 'licence-status-pill ' + st.cls;
  }
  if (licVerInfoEl) {
    licVerInfoEl.textContent = lic.verificationStatus === 'verified' && lic.verifiedAt
      ? 'Verified on ' + new Date(lic.verifiedAt).toLocaleDateString('en-IN')
      : st.label;
  }
  if (licNotesEl) {
    licNotesEl.textContent = lic.verificationNotes || 'Submitted licence details must be verified against the original PESO document.';
  }
  if (licDocEl) {
    if (lic.documentAvailable && lic.documentUrl) {
      var resolvedDocUrl = resolveStorefrontMediaUrl(lic.documentUrl);
      var isPdf = (lic.documentMimeType || '').indexOf('pdf') !== -1 || (lic.documentName || '').toLowerCase().endsWith('.pdf');
      licDocEl.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">' +
          '<strong>Verified PESO Licence Document (' + escapeHtmlCat(lic.documentName || 'Licence Document') + ')</strong>' +
          '<a class="btn-outline-sm" href="' + escapeHtmlCat(resolvedDocUrl) + '" target="_blank" rel="noopener">Open Document in New Tab</a>' +
        '</div>' +
        (isPdf
          ? '<iframe src="' + escapeHtmlCat(resolvedDocUrl) + '" style="width:100%;height:460px;border:1px solid #e5e7eb;border-radius:6px" title="PESO Licence Document"></iframe>'
          : '<img src="' + escapeHtmlCat(resolvedDocUrl) + '" alt="Verified PESO Licence Document" class="licence-doc-preview">');
    } else {
      licDocEl.innerHTML =
        '<p style="margin:0;color:var(--mid);font-size:0.88rem">' +
          'Uploaded licence document is withheld from public display until verified by an administrator against the original PESO licence document.' +
        '</p>';
    }
  }

  // Policy versions
  document.querySelectorAll('.js-policy-version').forEach(function (el) {
    el.textContent = String(pol.version || 1);
  });

  // Refund & Cancellation Policy page
  var refVer = document.getElementById('refundPolicyVersion');
  var refUpd = document.getElementById('refundPolicyUpdated');
  var refBody = document.getElementById('refundPolicyDynamicBody');
  if (refVer) refVer.textContent = String(pol.version || 1);
  if (refUpd) {
    refUpd.textContent = pol.updatedAt
      ? 'Updated ' + new Date(pol.updatedAt).toLocaleDateString('en-IN')
      : 'Configurable by Store Administrator';
  }
  if (refBody && pol.refundCancellation && Array.isArray(pol.refundCancellation.sections)) {
    var html = pol.refundCancellation.introNote
      ? '<p>' + escapeHtmlCat(pol.refundCancellation.introNote) + '</p>'
      : '';
    pol.refundCancellation.sections.forEach(function (sec) {
      html += '<h3>' + escapeHtmlCat(sec.title) + '</h3><p>' + escapeHtmlCat(sec.body) + '</p>';
    });
    if (pol.refundCancellation.operationalTimelineNote) {
      html += '<p style="font-size:0.84rem;color:var(--mid);margin-top:14px"><em>Operational Note: ' +
        escapeHtmlCat(pol.refundCancellation.operationalTimelineNote) + '</em></p>';
    }
    refBody.innerHTML = html;
  }

  // Privacy, Terms, Delivery, Safety Guide
  var privBody = document.getElementById('privacyPolicyDynamicBody');
  if (privBody && pol.privacyPolicy) privBody.textContent = pol.privacyPolicy;

  var termsBody = document.getElementById('termsDynamicBody');
  if (termsBody && pol.termsConditions) termsBody.textContent = pol.termsConditions;

  var delivBody = document.getElementById('deliveryPolicyDynamicBody');
  if (delivBody && pol.deliveryPolicy) delivBody.textContent = pol.deliveryPolicy;

  var safeBody = document.getElementById('safetyGuideContent');
  if (safeBody && pol.safetyGuide) safeBody.textContent = pol.safetyGuide;

  var areasEl = document.getElementById('deliveryAreasSummaryContent');
  if (areasEl) {
    var permittedText = deliv.restrictionMode === 'allow_all_except_restricted'
      ? 'Permitted regions subject to restricted-area exclusions'
      : ((deliv.permittedStates && deliv.permittedStates.length) ? deliv.permittedStates.join(', ') : 'Configured by store admin');
    var restrictedList = []
      .concat(deliv.restrictedStates || [])
      .concat(deliv.restrictedDistricts || [])
      .concat(deliv.restrictedPincodes || []);
    var shipText = Number(deliv.defaultShippingCharge) > 0
      ? ('₹' + Number(deliv.defaultShippingCharge).toLocaleString('en-IN') +
         (Number(deliv.freeShippingThreshold) > 0 ? ' (Free above ₹' + Number(deliv.freeShippingThreshold).toLocaleString('en-IN') + ')' : ''))
      : 'Calculated / configured per store delivery settings';
    var taxText = tax.taxEnabled && Number(tax.taxRate) > 0
      ? (tax.taxLabel + ': ' + Number(tax.taxRate) + '%')
      : (tax.taxLabel + ': ₹0 (Disabled / As configured)');

    areasEl.innerHTML =
      '<p style="margin:6px 0"><strong>Permitted Service States:</strong> ' + escapeHtmlCat(permittedText) + '</p>' +
      (deliv.permittedDistricts && deliv.permittedDistricts.length ? '<p style="margin:6px 0"><strong>Permitted Districts:</strong> ' + escapeHtmlCat(deliv.permittedDistricts.join(', ')) + '</p>' : '') +
      (deliv.permittedPincodes && deliv.permittedPincodes.length ? '<p style="margin:6px 0"><strong>Permitted Pincodes:</strong> ' + escapeHtmlCat(deliv.permittedPincodes.join(', ')) + '</p>' : '') +
      '<p style="margin:6px 0"><strong>Restricted / Prohibited Locations:</strong> ' + escapeHtmlCat(restrictedList.length ? restrictedList.join(', ') : 'None additionally listed; statutory local bans always apply') + '</p>' +
      '<p style="margin:6px 0"><strong>Shipping Charges:</strong> ' + escapeHtmlCat(shipText) + '</p>' +
      '<p style="margin:6px 0"><strong>Tax Configuration:</strong> ' + escapeHtmlCat(taxText) + '</p>';
  }
}

function resolveStorefrontMediaUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (typeof VelApi !== 'undefined' && VelApi && VelApi.buildMediaUrl) {
    return VelApi.buildMediaUrl(url);
  }
  return url;
}

function storefrontApiFetch(path, options) {
  if (typeof VelApi !== 'undefined' && VelApi && VelApi.requestRaw) {
    return VelApi.requestRaw(path, options).then(function (res) {
      return VelApi.parseResponse(res, path).then(function (data) {
        return { res: res, data: data };
      });
    });
  }
  return fetch(path, options)
    .catch(function (err) {
      throw new Error('Backend server unreachable: ' + (err.message || 'Network error'));
    })
    .then(function (res) {
      return res.text().then(function (raw) {
        var ct = res.headers && res.headers.get('content-type')
          ? String(res.headers.get('content-type')).toLowerCase()
          : '';
        var trimmed = String(raw || '').trim().toLowerCase();
        if (trimmed.indexOf('<!doctype') === 0 || trimmed.indexOf('<html') === 0 || ct.indexOf('text/html') !== -1) {
          throw new Error('Backend API returned HTML instead of JSON (HTTP ' + res.status + ').');
        }
        return { res: res, data: raw ? JSON.parse(raw) : {} };
      });
    });
}

function loadComplianceSettings() {
  renderSharedFooters();
  renderComplianceWidgets();
  renderLicenceAndPoliciesUI();

  return storefrontApiFetch('/api/compliance/public')
    .then(function (result) {
      var data = result.data;
      if (data && data.success) {
        complianceData.loaded = true;
        if (data.licence) complianceData.licence = data.licence;
        if (data.policies) complianceData.policies = data.policies;
        if (data.delivery) complianceData.delivery = data.delivery;
        if (data.tax) complianceData.tax = data.tax;
        renderComplianceWidgets();
        renderLicenceAndPoliciesUI();
      }
    })
    .catch(function (err) {
      console.warn('Could not load compliance settings from server:', err);
    });
}

function openPolicyModal(kind) {
  var modal = document.getElementById('policyQuickModal');
  var eyEl = document.getElementById('policyQuickEyebrow');
  var titleEl = document.getElementById('policyQuickTitle');
  var bodyEl = document.getElementById('policyQuickBody');
  if (!modal || !bodyEl) return;

  var pol = complianceData.policies || {};
  if (kind === 'refund') {
    if (eyEl) eyEl.textContent = 'Policy Version ' + (pol.version || 1);
    if (titleEl) titleEl.textContent = 'Refund & Cancellation Policy';
    var sections = (pol.refundCancellation && pol.refundCancellation.sections) || [];
    if (sections.length) {
      bodyEl.innerHTML = sections.map(function (s) {
        return '<h4>' + escapeHtmlCat(s.title) + '</h4><p>' + escapeHtmlCat(s.body) + '</p>';
      }).join('');
    } else {
      bodyEl.innerHTML = document.getElementById('refundPolicyDynamicBody').innerHTML;
    }
  } else if (kind === 'delivery') {
    if (eyEl) eyEl.textContent = 'Delivery & Statutory Restrictions';
    if (titleEl) titleEl.textContent = 'Shipping & Delivery Restrictions';
    bodyEl.innerHTML =
      '<div class="compliance-compact-box legal" style="margin-bottom:12px">' + escapeHtmlCat(pol.legalSalesNotice || DEFAULT_LEGAL_SALES_NOTICE) + '</div>' +
      '<div class="policy-preformatted">' + escapeHtmlCat(pol.deliveryPolicy || '') + '</div>' +
      '<div style="margin-top:12px">' + (document.getElementById('deliveryAreasSummaryContent')?.innerHTML || '') + '</div>';
  } else {
    if (eyEl) eyEl.textContent = 'Policy Version ' + (pol.version || 1);
    if (titleEl) titleEl.textContent = 'Terms & Conditions';
    bodyEl.innerHTML = '<div class="policy-preformatted">' + escapeHtmlCat(pol.termsConditions || document.getElementById('termsDynamicBody')?.textContent || '') + '</div>';
  }
  modal.classList.add('open');
}

function closePolicyModal(e) {
  var modal = document.getElementById('policyQuickModal');
  if (!modal) return;
  if (e && e.target && e.target !== modal) return;
  modal.classList.remove('open');
}

/* ═══════════════════════════════════════
   PRODUCT CATALOG (VERIFIED & ACTIVE ONLY)
═══════════════════════════════════════ */
var allProducts = [];
var productsLoaded = false;
var PLACEHOLDER_IMG = 'images/placeholder.jpg';

function cloudinaryThumb(url, width) {
  if (!url || typeof url !== 'string') return PLACEHOLDER_IMG;
  var resolved = resolveStorefrontMediaUrl(url);
  if (resolved.indexOf('res.cloudinary.com') === -1 || resolved.indexOf('/upload/') === -1) return resolved;
  var w = width || 500;
  return resolved.replace('/upload/', '/upload/f_auto,q_auto,c_fill,w_' + w + '/');
}

function escapeHtmlCat(str) {
  var div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function normalizeStorefrontProduct(raw) {
  var name = raw.productName || raw.name || '';
  var packSize = raw.packSize || raw.pieces || '';
  var category = raw.category || raw.material || '';
  var images = Array.isArray(raw.images) && raw.images.length
    ? raw.images.filter(Boolean)
    : (raw.image ? [raw.image] : []);
  var isActive = raw.isActive !== undefined ? Boolean(raw.isActive) : (raw.active !== false);
  var isRejected = raw.approvalStatus === 'rejected';
  var isApproved = raw.isApprovedForSale === true && !isRejected;
  return Object.assign({}, raw, {
    productName: name,
    name: name,
    packSize: packSize,
    pieces: packSize,
    category: category,
    material: category,
    images: images,
    image: images[0] || raw.image || '',
    isActive: isActive,
    active: isActive,
    isApprovedForSale: isApproved
  });
}

function getEffectiveProductPricing(p) {
  var mrpNum = parseFloat(p.mrp) > 0 ? parseFloat(p.mrp) : (parseFloat(p.price) > 0 ? parseFloat(p.price) : 0);
  var offerNum = 0;
  var discPct = 0;
  if (globalStoreOffer && globalStoreOffer.enabled && globalStoreOffer.percentage > 0 && mrpNum > 0) {
    discPct = globalStoreOffer.percentage;
    offerNum = Math.round(mrpNum * (1 - (discPct / 100)));
  } else {
    offerNum = parseFloat(p.offerPrice !== undefined ? p.offerPrice : p.price) || 0;
    discPct = p.discountPercentage || ((mrpNum > offerNum && mrpNum > 0) ? Math.round(((mrpNum - offerNum) / mrpNum) * 100) : 0);
  }
  return { mrpNum: mrpNum, offerNum: offerNum, discPct: discPct };
}

var globalStoreOffer = {
  enabled: true,
  percentage: 80,
  title: 'Diwali Mega Bumper Offer',
  banner: '💥 Diwali Mega Bumper Sale: Flat 80% OFF on all crackers! Factory Direct Prices.'
};

function loadGlobalStoreOffer() {
  storefrontApiFetch('/api/settings/offer')
    .then(function(result) {
      var data = result.data;
      if (data && data.success && data.offer) {
        globalStoreOffer = data.offer;
        var bar = document.getElementById('festiveAnnouncementBar');
        var barText = document.getElementById('festiveAnnouncementText');
        if (bar && barText) {
          if (globalStoreOffer.enabled && globalStoreOffer.percentage > 0) {
            barText.textContent = globalStoreOffer.banner || ('💥 Diwali Mega Bumper Sale: Flat ' + globalStoreOffer.percentage + '% OFF on all crackers! Factory Direct Prices.');
            bar.style.display = 'flex';
          } else {
            bar.style.display = 'none';
          }
        }
        if (typeof productsLoaded !== 'undefined' && productsLoaded) {
          filterProducts();
          if (currentPage === 'product' && currentProductCode) {
            renderProductDetailPage(currentProductCode);
          }
        }
      }
    })
    .catch(function(err) {
      console.warn('Could not load global store offer settings:', err);
    });
}

function renderProductCard(p) {
  var badge = p.badge ? '<span class="product-badge">' + escapeHtmlCat(p.badge) + '</span>' : '';
  var thumb = cloudinaryThumb(p.image, 500);
  var pricing = getEffectiveProductPricing(p);
  var offerTag = pricing.discPct > 0 ? '<div class="product-offer-tag">' + pricing.discPct + '% off</div>' : '';

  var priceHtml = '';
  if (pricing.offerNum > 0) {
    if (pricing.discPct > 0 && pricing.mrpNum > pricing.offerNum) {
      priceHtml = '<div class="product-price-row">' +
        '<span class="product-offer-price">₹' + pricing.offerNum.toLocaleString('en-IN') + '</span>' +
        '<span class="product-original-price">₹' + pricing.mrpNum.toLocaleString('en-IN') + '</span>' +
      '</div>';
    } else {
      priceHtml = '<div class="product-price-row">' +
        '<span class="product-offer-price">₹' + pricing.offerNum.toLocaleString('en-IN') + '</span>' +
      '</div>';
    }
  } else {
    priceHtml = '<div class="product-price" style="font-size:0.9rem;font-weight:500;color:var(--mid);margin:4px 0">Price unavailable</div>';
  }

  var packBadge = p.packSize
    ? '<div class="product-pack-pill">Pack: ' + escapeHtmlCat(p.packSize) + '</div>'
    : '';

  var safeCode = escapeHtmlCat(p.code);
  return '' +
    '<div class="product-card" data-material="' + escapeHtmlCat(p.category || '') + '" data-type="' + escapeHtmlCat(p.type || '') + '" onclick="openProductDetail(\'' + safeCode + '\')">' +
      '<div class="product-img">' + offerTag + badge + '<img src="' + thumb + '" alt="' + escapeHtmlCat(p.productName) + '" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER_IMG + '\'"></div>' +
      '<div class="product-info">' +
        '<div class="product-code">' + safeCode + '</div>' +
        '<div class="product-name">' + escapeHtmlCat(p.productName) + '</div>' +
        priceHtml +
        packBadge +
        '<div class="product-desc">' + escapeHtmlCat(p.description || '') + '</div>' +
      '</div>' +
      '<div class="product-footer">' +
        '<div class="product-card-actions">' +
          '<button type="button" class="btn-details-link" onclick="event.stopPropagation();openProductDetail(\'' + safeCode + '\')">Details &amp; Safety</button>' +
          '<button type="button" class="btn-enquire btn-add-cart" data-code="' + safeCode + '" onclick="addToCartByCode(this.getAttribute(\'data-code\'), this, event)">' +
            '<span>&#128722;</span> Add' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function loadProductsFromFirestore() {
  var grid = document.getElementById('catGrid');
  return storefrontApiFetch('/api/products')
    .then(function (result) {
      var data = result.data;
      if (
        data &&
        data.success &&
        Array.isArray(data.products) &&
        (data.products.length > 0 || (typeof data.totalCatalogCount === 'number' && data.totalCatalogCount > 0))
      ) {
        allProducts = data.products
          .map(normalizeStorefrontProduct)
          .filter(function (p) { return p.isActive && p.active && p.isApprovedForSale === true && p.approvalStatus !== 'rejected'; });
        productsLoaded = true;
        filterProducts();
        return;
      }
      // Fallback to Firestore strictly filtered to active AND approved products
      return db.collection('products')
        .where('active', '==', true)
        .where('isApprovedForSale', '==', true)
        .get()
        .then(function (snapshot) {
          allProducts = snapshot.docs
            .map(function (doc) {
              var d = doc.data();
              d.id = doc.id;
              return normalizeStorefrontProduct(d);
            })
            .filter(function (p) { return p.isActive && p.active && p.isApprovedForSale === true && p.approvalStatus !== 'rejected'; });
          allProducts.sort(function (a, b) {
            var at = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
            var bt = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
            return bt - at;
          });
          productsLoaded = true;
          filterProducts();
        });
    })
    .catch(function (err) {
      if (grid) {
        grid.innerHTML = '<div class="cat-empty"><div class="section-title">Could not load verified products</div><p>' + escapeHtmlCat(err.message || 'Backend server unreachable. Please try again shortly.') + '</p></div>';
      }
      console.error('Failed to load verified products:', err);
    });
}

function filterProducts() {
  var grid = document.getElementById('catGrid');
  if (!grid) return;
  if (!productsLoaded) {
    loadProductsFromFirestore();
    return;
  }
  var searchEl = document.getElementById('catSearch');
  var matEl = document.getElementById('materialFilter');
  var typeEl = document.getElementById('typeFilter');
  var searchVal = searchEl ? searchEl.value.toLowerCase() : '';
  var material = matEl ? matEl.value : 'all';
  var type = typeEl ? typeEl.value : 'all';

  var filtered = allProducts.filter(function (p) {
    if (!p.isActive || !p.active || p.isApprovedForSale !== true) return false;
    var matMatch = material === 'all' || p.category === material || p.material === material;
    var typeMatch = type === 'all' || p.type === type;
    var searchMatch = !searchVal ||
      (p.productName && p.productName.toLowerCase().indexOf(searchVal) !== -1) ||
      (p.code && p.code.toLowerCase().indexOf(searchVal) !== -1);
    return matMatch && typeMatch && searchMatch;
  });

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div class="cat-empty" id="catEmptyMsg">' +
        '<div class="section-title">No Verified Products Found</div>' +
        '<p>Only administrator-verified and active products are published here. Try clearing your filters or check back once products are verified in the Admin Panel.</p>' +
      '</div>';
  } else {
    grid.innerHTML = filtered.map(renderProductCard).join('');
  }
}

function filterCatalog(category) {
  navigate('catalog');
  setTimeout(function () {
    var sel = document.getElementById('materialFilter');
    if (sel) sel.value = category;
    filterProducts();
  }, 100);
}

/* ═══════════════════════════════════════
   PRODUCT DETAIL PAGE (COMPLIANCE VIEW)
═══════════════════════════════════════ */
var pdQty = 1;

function openProductDetail(code) {
  if (!code) return;
  pdQty = 1;
  navigate('product', code);
}

function selectProductGalleryImage(thumbEl, url) {
  var mainImg = document.getElementById('pdMainImg');
  if (mainImg) mainImg.src = url;
  document.querySelectorAll('.pd-thumb').forEach(function (t) { t.classList.remove('active'); });
  if (thumbEl) thumbEl.classList.add('active');
}

function updatePdQty(delta) {
  pdQty = Math.max(1, Math.min(100, pdQty + delta));
  var el = document.getElementById('pdQtyVal');
  if (el) el.textContent = String(pdQty);
}

function addProductDetailToCart(code, btnEl) {
  var p = (allProducts || []).find(function (item) { return item.code === code; });
  if (!p || !p.isActive || p.isApprovedForSale !== true) {
    alert('This product is currently not verified or active for sale.');
    return;
  }
  var pricing = getEffectiveProductPricing(p);
  for (var i = 0; i < pdQty; i++) {
    addToCart(p.code, p.productName, pricing.offerNum, p.image || PLACEHOLDER_IMG, p.packSize || '', i === pdQty - 1 ? btnEl : null, null, pricing.mrpNum, pricing.discPct, p.category || '', p.type || '');
  }
}

function renderProductDetailPage(code) {
  var container = document.getElementById('productDetailContent');
  var crumbEl = document.getElementById('pdBreadcrumbCat');
  if (!container) return;

  var prod = (allProducts || []).find(function (p) { return p.code === code || p.firestoreId === code; });
  if (!prod) {
    storefrontApiFetch('/api/products/' + encodeURIComponent(code))
      .then(function (result) {
        var data = result.data;
        if (result.res.ok && data && data.success && data.product) {
          var normalized = normalizeStorefrontProduct(data.product);
          allProducts.push(normalized);
          renderProductDetailHtml(normalized, container, crumbEl);
        } else {
          container.innerHTML =
            '<div style="grid-column:1/-1;text-align:center;padding:48px 20px">' +
              '<h2 class="section-title" style="font-size:1.8rem;margin-bottom:10px">Product Not Available for Sale</h2>' +
              '<p style="color:var(--mid);margin-bottom:20px">' + escapeHtmlCat((data && data.error) || 'This product does not exist, has been deactivated, or is pending compliance verification.') + '</p>' +
              '<button class="btn-primary" onclick="navigate(\'catalog\')">Return to Verified Catalog</button>' +
            '</div>';
        }
      })
      .catch(function (err) {
        container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:48px">' + escapeHtmlCat((err && err.message) || 'Unable to load product details.') + '</div>';
      });
    return;
  }

  renderProductDetailHtml(prod, container, crumbEl);
}

function renderProductDetailHtml(p, container, crumbEl) {
  if (!p.isActive || !p.active || p.isApprovedForSale !== true) {
    container.innerHTML =
      '<div style="grid-column:1/-1;text-align:center;padding:48px 20px">' +
        '<h2 class="section-title">Product Pending Verification</h2>' +
        '<p style="color:var(--mid)">Unverified or inactive products cannot be viewed or purchased.</p>' +
        '<button class="btn-primary" onclick="navigate(\'catalog\')">Browse Verified Products</button>' +
      '</div>';
    return;
  }

  if (crumbEl) {
    crumbEl.textContent = (p.category || 'Fireworks') + (p.type ? ' / ' + p.type : '') + ' / ' + p.code;
  }

  var pricing = getEffectiveProductPricing(p);
  var images = Array.isArray(p.images) && p.images.length ? p.images : [p.image || PLACEHOLDER_IMG];
  var mainUrl = cloudinaryThumb(images[0], 900);

  var thumbsHtml = images.length > 1
    ? '<div class="pd-thumbs">' + images.map(function (imgUrl, idx) {
        var thumbSrc = cloudinaryThumb(imgUrl, 200);
        var largeSrc = cloudinaryThumb(imgUrl, 900);
        return '<img src="' + thumbSrc + '" class="pd-thumb ' + (idx === 0 ? 'active' : '') + '" alt="' + escapeHtmlCat(p.productName) + '" onclick="selectProductGalleryImage(this, \'' + escapeHtmlCat(largeSrc) + '\')" onerror="this.src=\'' + PLACEHOLDER_IMG + '\'">';
      }).join('') + '</div>'
    : '';

  var safetyText = p.safetyInstructions
    ? escapeHtmlCat(p.safetyInstructions)
    : 'Product-specific safety instructions have not yet been supplied.';
  var warningsText = p.usageWarnings
    ? escapeHtmlCat(p.usageWarnings)
    : 'Product-specific usage warnings have not yet been supplied.';
  var manufacturerText = p.manufacturer
    ? escapeHtmlCat(p.manufacturer)
    : 'Manufacturer details not supplied / pending verification.';

  var safeCode = escapeHtmlCat(p.code);

  container.innerHTML =
    '<div>' +
      '<div class="pd-gallery-main product-img">' +
        (pricing.discPct > 0 ? '<div class="product-offer-tag">' + pricing.discPct + '% off</div>' : '') +
        (p.badge ? '<span class="product-badge">' + escapeHtmlCat(p.badge) + '</span>' : '') +
        '<img id="pdMainImg" src="' + mainUrl + '" alt="' + escapeHtmlCat(p.productName) + '" onclick="openImagePreview(this)" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER_IMG + '\'">' +
      '</div>' +
      thumbsHtml +
    '</div>' +
    '<div>' +
      '<div class="pd-meta-badges">' +
        '<span class="pd-badge-item pd-badge-verified">&#10003; Verified for Sale</span>' +
        '<span class="pd-badge-item">Code: ' + safeCode + '</span>' +
        '<span class="pd-badge-item">Category: ' + escapeHtmlCat(p.category || 'Fireworks') + '</span>' +
        (p.type ? '<span class="pd-badge-item">Type: ' + escapeHtmlCat(p.type) + '</span>' : '') +
      '</div>' +
      '<h1 class="pd-title">' + escapeHtmlCat(p.productName) + '</h1>' +
      '<div class="pd-price-box">' +
        '<div class="product-price-row">' +
          '<span class="product-offer-price" style="font-size:1.7rem">₹' + pricing.offerNum.toLocaleString('en-IN') + '</span>' +
          (pricing.discPct > 0 && pricing.mrpNum > pricing.offerNum
            ? '<span class="product-original-price">MRP ₹' + pricing.mrpNum.toLocaleString('en-IN') + '</span>'
            : '') +
        '</div>' +
        '<div class="pd-pack-row"><strong>Quantity / Pack Size:</strong> ' + escapeHtmlCat(p.packSize || 'Not specified') + '</div>' +
      '</div>' +
      '<p class="pd-desc">' + escapeHtmlCat(p.description || 'No additional description provided.') + '</p>' +
      '<div class="pd-info-box pd-info-safety">' +
        '<h4>&#128737;&#65039; Applicable Safety Instructions</h4>' +
        '<div>' + safetyText + '</div>' +
      '</div>' +
      '<div class="pd-info-box pd-info-warnings">' +
        '<h4>&#9888;&#65039; Usage Warnings</h4>' +
        '<div>' + warningsText + '</div>' +
      '</div>' +
      '<div class="pd-info-box pd-info-manufacturer">' +
        '<h4>&#127981; Manufacturer Information</h4>' +
        '<div>' + manufacturerText + '</div>' +
      '</div>' +
      '<div class="pd-buy-row">' +
        '<div class="pd-qty-box">' +
          '<button type="button" onclick="updatePdQty(-1)" aria-label="Decrease quantity">&minus;</button>' +
          '<span id="pdQtyVal">1</span>' +
          '<button type="button" onclick="updatePdQty(1)" aria-label="Increase quantity">&plus;</button>' +
        '</div>' +
        '<button type="button" class="btn-add-cart" onclick="addProductDetailToCart(\'' + safeCode + '\', this)">&#128722; Add to Cart</button>' +
      '</div>' +
    '</div>';
}

/* ═══════════════════════════════════════
   DYNAMIC CATEGORIES & TYPES SYNC
═══════════════════════════════════════ */
function loadDynamicCategoriesAndTypes() {
  storefrontApiFetch('/api/categories')
    .then(function (result) {
      var data = result.data;
      if (data && data.success && Array.isArray(data.categories) && data.categories.length > 0) {
        var matSelect = document.getElementById('materialFilter');
        if (matSelect) {
          var curVal = matSelect.value;
          var html = '<option value="all">All Categories</option>';
          data.categories.forEach(function (c) {
            html += '<option value="' + escapeHtmlCat(c.slug) + '">' + escapeHtmlCat(c.name) + '</option>';
          });
          matSelect.innerHTML = html;
          if (curVal && data.categories.some(function (c) { return c.slug === curVal; })) {
            matSelect.value = curVal;
          }
        }
      }
    })
    .catch(function (e) { console.warn('Categories API offline:', e); });

  storefrontApiFetch('/api/types')
    .then(function (result) {
      var data = result.data;
      if (data && data.success && Array.isArray(data.types) && data.types.length > 0) {
        var typSelect = document.getElementById('typeFilter');
        if (typSelect) {
          var curVal = typSelect.value;
          var html = '<option value="all">All Types</option>';
          data.types.forEach(function (t) {
            html += '<option value="' + escapeHtmlCat(t.slug) + '">' + escapeHtmlCat(t.name) + '</option>';
          });
          typSelect.innerHTML = html;
          if (curVal && data.types.some(function (t) { return t.slug === curVal; })) {
            typSelect.value = curVal;
          }
        }
      }
    })
    .catch(function (e) { console.warn('Types API offline:', e); });
}

/* ═══════════════════════════════════════
   ENQUIRY MODAL
═══════════════════════════════════════ */
function openEnquiry(btn, e) {
  var code = btn.dataset.code;
  var name = btn.dataset.name;
  var img = btn.dataset.img;
  document.getElementById('modalName').textContent = name;
  document.getElementById('modalCode').textContent = code;
  document.getElementById('modalThumb').src = cloudinaryThumb(img, 300);
  document.getElementById('modalThumb').alt = name;
  document.getElementById('m-name').value = '';
  document.getElementById('m-phone').value = '';
  document.getElementById('m-email').value = '';
  document.getElementById('m-msg').value = '';
  document.getElementById('modalSuccess').classList.remove('show');
  document.getElementById('enquiryModal').classList.add('open');
  document.body.style.overflow = 'hidden';
  if (e) e.stopPropagation();
}

function closeEnquiryModal() {
  document.getElementById('enquiryModal').classList.remove('open');
  document.body.style.overflow = '';
}

function closeModal(e) {
  if (e.target === document.getElementById('enquiryModal')) {
    closeEnquiryModal();
  }
}

/* ═══════════════════════════════════════
   IMAGE PREVIEW (CATALOG / DETAIL)
═══════════════════════════════════════ */
function openImagePreview(imgEl) {
  var card = imgEl.closest('.product-card');
  var name = card ? card.querySelector('.product-name') : null;
  document.getElementById('imgPreviewSrc').src = imgEl.src;
  document.getElementById('imgPreviewSrc').alt = imgEl.alt;
  document.getElementById('imgPreviewCaption').textContent = name ? name.textContent : imgEl.alt;
  document.getElementById('imgPreviewModal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeImagePreview(e) {
  if (e && e.target !== document.getElementById('imgPreviewModal')) return;
  document.getElementById('imgPreviewModal').classList.remove('open');
  document.body.style.overflow = '';
}

function submitEnquiry() {
  var name = document.getElementById('m-name').value.trim();
  var phone = document.getElementById('m-phone').value.trim();
  var email = document.getElementById('m-email').value.trim();
  var msg = document.getElementById('m-msg').value.trim();
  if (!name || !phone) { alert('Please enter your name and phone number.'); return; }
  var productName = document.getElementById('modalName').textContent;
  var productCode = document.getElementById('modalCode').textContent;

  db.collection('enquiries').add({
    type: 'product',
    productName: productName,
    productCode: productCode,
    name: name,
    phone: phone,
    email: email,
    message: msg,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).catch(function (err) { console.error('Could not save enquiry:', err); });

  var waMessage = 'New Enquiry — Vel Agencies\n\n' +
    'Product: ' + productName + ' (' + productCode + ')\n' +
    'Name: ' + name + '\n' +
    'Phone: ' + phone + '\n' +
    (email ? 'Email: ' + email + '\n' : '') +
    (msg ? 'Message: ' + msg : '');
  sendToWhatsApp(waMessage);
  document.getElementById('modalSuccess').classList.add('show');
  setTimeout(function () { closeEnquiryModal(); }, 2500);
}

/* ═══════════════════════════════════════
   CONTACT FORM & NEWSLETTER
═══════════════════════════════════════ */
function submitContactForm() {
  var name = document.getElementById('cf-name').value.trim();
  var email = document.getElementById('cf-email').value.trim();
  var phone = document.getElementById('cf-phone').value.trim();
  var msg = document.getElementById('cf-msg').value.trim();
  if (!name || !email) { alert('Please enter your name and email address.'); return; }

  db.collection('enquiries').add({
    type: 'contact',
    name: name,
    email: email,
    phone: phone,
    message: msg,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).catch(function (err) { console.error('Could not save enquiry:', err); });

  var waMessage = 'New Enquiry — Vel Agencies (Contact Page)\n\n' +
    'Name: ' + name + '\n' +
    'Email: ' + email + '\n' +
    (phone ? 'Phone: ' + phone + '\n' : '') +
    (msg ? 'Message: ' + msg : '');
  sendToWhatsApp(waMessage);
  document.getElementById('formSuccess').classList.add('show');
  document.getElementById('cf-name').value = '';
  document.getElementById('cf-email').value = '';
  document.getElementById('cf-phone').value = '';
  document.getElementById('cf-msg').value = '';
}

function subscribeNewsletter() {
  var fields = ['footerEmail', 'aboutEmail', 'collEmail', 'catEmail', 'pdEmail', 'licEmail', 'refEmail', 'safeEmail', 'ctEmail', 'privEmail', 'termsEmail', 'shipEmail', 'faqEmail'];
  var email = '';
  for (var i = 0; i < fields.length; i++) {
    var el = document.getElementById(fields[i]);
    if (el && el.value.trim()) { email = el.value.trim(); break; }
  }
  if (!email) { alert('Please enter your email address.'); return; }

  db.collection('newsletter').add({
    email: email,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function () {
    alert('Thank you for subscribing to Vel Agencies!');
  }).catch(function (err) {
    console.error('Could not save subscription:', err);
    alert('Thank you for subscribing to Vel Agencies!');
  });

  fields.forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.value = '';
  });
}

/* ═══════════════════════════════════════
   SHOPPING CART & COMPLIANCE VALIDATION
═══════════════════════════════════════ */
var cart = [];
var lastRejectedCartItems = [];
var lastCheckoutQuote = null;
var quoteDebounceTimer = null;

function loadCartFromStorage() {
  try {
    var saved = localStorage.getItem('sivakasi_cart');
    cart = saved ? JSON.parse(saved) : [];
  } catch (e) {
    cart = [];
  }
  updateCartUI();
}

function saveCartToStorage() {
  try {
    localStorage.setItem('sivakasi_cart', JSON.stringify(cart));
  } catch (e) {}
  updateCartUI();
}

function addToCartByCode(code, btnEl, e) {
  if (e && e.stopPropagation) e.stopPropagation();
  var p = (allProducts || []).find(function (item) { return item.code === code; });
  if (!p || !p.isActive || !p.active || p.isApprovedForSale !== true) {
    alert('This product is currently not approved or active for sale and cannot be added to the cart.');
    return;
  }
  var pricing = getEffectiveProductPricing(p);
  var full = p.image || PLACEHOLDER_IMG;
  addToCart(p.code, p.productName || p.name, pricing.offerNum, full, p.packSize || p.pieces || '', btnEl, e, pricing.mrpNum, pricing.discPct, p.category || '', p.type || '');
}

function addToCart(code, name, price, img, pieces, btnEl, e, mrp, discountPercentage, category, type) {
  if (e && e.stopPropagation) e.stopPropagation();
  // Guard: only allow verified & active products if catalog is loaded
  var catalogMatch = (allProducts || []).find(function (item) { return item.code === code; });
  if (productsLoaded && (!catalogMatch || !catalogMatch.isActive || catalogMatch.isApprovedForSale !== true)) {
    alert('Unverified or deactivated products cannot be added to the cart.');
    return;
  }

  var offerPrice = parseFloat(price) || 0;
  var mrpVal = parseFloat(mrp) > 0 ? parseFloat(mrp) : offerPrice;
  var disc = discountPercentage !== undefined ? discountPercentage : ((mrpVal > offerPrice && mrpVal > 0) ? Math.round(((mrpVal - offerPrice) / mrpVal) * 100) : 0);

  var existing = cart.find(function (item) { return item.code === code; });
  if (existing) {
    existing.qty += 1;
    existing.price = offerPrice;
    existing.offerPrice = offerPrice;
    existing.mrp = mrpVal;
    existing.discountPercentage = disc;
    if (pieces) existing.pieces = pieces;
  } else {
    cart.push({
      code: code,
      name: name,
      price: offerPrice,
      offerPrice: offerPrice,
      mrp: mrpVal,
      discountPercentage: disc,
      category: category || '',
      type: type || '',
      img: img || '',
      pieces: pieces || '',
      qty: 1
    });
  }
  saveCartToStorage();

  if (btnEl) {
    var originalHtml = btnEl.innerHTML;
    btnEl.classList.add('added');
    btnEl.innerHTML = '&#10003; Added!';
    setTimeout(function () {
      btnEl.classList.remove('added');
      btnEl.innerHTML = originalHtml;
    }, 1200);
  }
}

function updateCartQty(code, delta) {
  var item = cart.find(function (x) { return x.code === code; });
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) {
    removeFromCart(code);
    return;
  }
  saveCartToStorage();
}

function removeFromCart(code) {
  cart = cart.filter(function (x) { return x.code !== code; });
  lastRejectedCartItems = lastRejectedCartItems.filter(function (r) { return r.code !== code; });
  renderCartComplianceAlert();
  saveCartToStorage();
}

function removeRejectedCartItems() {
  if (!lastRejectedCartItems.length) return;
  var badCodes = {};
  lastRejectedCartItems.forEach(function (r) { badCodes[r.code] = true; });
  cart = cart.filter(function (item) { return !badCodes[item.code]; });
  lastRejectedCartItems = [];
  renderCartComplianceAlert();
  saveCartToStorage();
}

function clearCart() {
  if (cart.length === 0) return;
  if (!confirm('Clear all items from your cart?')) return;
  cart = [];
  lastRejectedCartItems = [];
  renderCartComplianceAlert();
  saveCartToStorage();
}

function renderCartComplianceAlert() {
  var alertBox = document.getElementById('cartComplianceAlert');
  var btnProceed = document.getElementById('btnProceedCheckout');
  if (!alertBox) return;

  if (!lastRejectedCartItems || lastRejectedCartItems.length === 0) {
    alertBox.style.display = 'none';
    alertBox.innerHTML = '';
    if (btnProceed) btnProceed.disabled = false;
    return;
  }

  var listHtml = lastRejectedCartItems.map(function (r) {
    return '<li><strong>' + escapeHtmlCat(r.name || r.code) + '</strong>: ' + escapeHtmlCat(r.reason) + '</li>';
  }).join('');

  alertBox.style.display = 'block';
  alertBox.innerHTML =
    '<strong>&#9888;&#65039; Unverified or Unavailable Cart Items Detected</strong>' +
    '<ul style="margin:6px 0 8px 16px;padding:0">' + listHtml + '</ul>' +
    '<button type="button" class="btn-outline-sm" onclick="removeRejectedCartItems()">Remove Unverified Items</button>';
  if (btnProceed) btnProceed.disabled = true;
}

function validateCartAgainstBackend() {
  if (!cart || cart.length === 0) {
    lastRejectedCartItems = [];
    renderCartComplianceAlert();
    return Promise.resolve({ valid: true, rejectedItems: [] });
  }
  return storefrontApiFetch('/api/products/validate-cart', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: cart })
  })
    .then(function (result) {
      var data = result.data;
      lastRejectedCartItems = (data && Array.isArray(data.rejectedItems)) ? data.rejectedItems : [];
      renderCartComplianceAlert();
      return data;
    })
    .catch(function (err) {
      console.warn('Cart validation offline:', err);
      return { valid: true, rejectedItems: [] };
    });
}

function updateCartUI() {
  var totalItems = 0;
  var totalOfferPrice = 0;
  var totalMrp = 0;

  cart.forEach(function (item) {
    var q = item.qty || 1;
    var offer = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
    var mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offer;
    totalItems += q;
    totalOfferPrice += (offer * q);
    totalMrp += (mrp * q);
  });

  var totalSavings = Math.max(0, totalMrp - totalOfferPrice);

  var badgeEl = document.getElementById('cartBadge');
  if (badgeEl) badgeEl.textContent = totalItems;

  var headerCountEl = document.getElementById('cartHeaderCount');
  if (headerCountEl) headerCountEl.textContent = '(' + totalItems + (totalItems === 1 ? ' item' : ' items') + ')';

  var pillEl = document.getElementById('floatingCartPill');
  var pillText = document.getElementById('floatingCartText');
  var pillPrice = document.getElementById('floatingCartPrice');
  if (pillEl && pillText && pillPrice) {
    if (totalItems > 0) {
      pillEl.classList.add('show');
      pillText.textContent = totalItems + (totalItems === 1 ? ' item' : ' items');
      pillPrice.textContent = '₹' + totalOfferPrice.toLocaleString('en-IN');
    } else {
      pillEl.classList.remove('show');
    }
  }

  var bodyEl = document.getElementById('cartBody');
  var footerEl = document.getElementById('cartFooter');
  var complianceSec = document.getElementById('cartComplianceSection');
  var totalEl = document.getElementById('cartTotalPrice');
  var subtotalEl = document.getElementById('cartSubtotalPrice');
  var mrpEl = document.getElementById('cartTotalMrp');
  var savingsEl = document.getElementById('cartTotalSavings');
  var savingsRow = document.getElementById('cartSavingsRow');

  if (!bodyEl) return;

  if (cart.length === 0) {
    bodyEl.innerHTML = '' +
      '<div class="cart-empty">' +
        '<div style="font-size:2.5rem;margin-bottom:12px">&#128722;</div>' +
        '<p style="font-weight:600;font-size:1.1rem">Your cart is empty.</p>' +
        '<p style="font-size:0.85rem;margin-top:6px;color:#999">Add verified crackers from our catalog to build your Diwali order!</p>' +
        '<button class="btn-primary" style="margin-top:20px;display:inline-flex" onclick="closeCart();navigate(\'catalog\')">Browse Catalog</button>' +
      '</div>';
    if (footerEl) footerEl.style.display = 'none';
    if (complianceSec) complianceSec.style.display = 'none';
  } else {
    var itemsHtml = cart.map(function (item) {
      var thumb = cloudinaryThumb(item.img, 150);
      var offer = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
      var mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offer;
      var itemLineTotal = offer * item.qty;
      var itemSavings = Math.max(0, (mrp * item.qty) - itemLineTotal);

      var priceDetail = mrp > offer
        ? '<div class="cart-item-price">' +
            '<span class="cart-item-mrp">₹' + mrp.toLocaleString('en-IN') + '</span>' +
            '<span class="cart-item-offer">₹' + offer.toLocaleString('en-IN') + ' each</span>' +
            (itemSavings > 0 ? '<span class="cart-item-savings-tag"> (Save ₹' + itemSavings.toLocaleString('en-IN') + ')</span>' : '') +
          '</div>'
        : '<div class="cart-item-price"><span class="cart-item-offer">₹' + offer.toLocaleString('en-IN') + ' each</span></div>';

      return '' +
        '<div class="cart-item">' +
          '<img src="' + thumb + '" alt="' + escapeHtmlCat(item.name) + '" class="cart-item-img" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER_IMG + '\'">' +
          '<div class="cart-item-info">' +
            '<div class="cart-item-title">' + escapeHtmlCat(item.name) + '</div>' +
            '<div class="cart-item-code">' + escapeHtmlCat(item.code) + (item.pieces ? ' &middot; Pack: ' + escapeHtmlCat(item.pieces) : '') + '</div>' +
            priceDetail +
            '<div class="cart-qty-ctrl">' +
              '<button class="cart-qty-btn" onclick="updateCartQty(\'' + escapeHtmlCat(item.code) + '\', -1)">&minus;</button>' +
              '<span style="font-weight:600;min-width:20px;text-align:center">' + item.qty + '</span>' +
              '<button class="cart-qty-btn" onclick="updateCartQty(\'' + escapeHtmlCat(item.code) + '\', 1)">&plus;</button>' +
              '<span style="margin-left:8px;font-weight:700;color:var(--gold)">₹' + itemLineTotal.toLocaleString('en-IN') + '</span>' +
              '<button class="cart-item-del" onclick="removeFromCart(\'' + escapeHtmlCat(item.code) + '\')" title="Remove item">&#128465;</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    }).join('');

    bodyEl.innerHTML = itemsHtml;
    if (footerEl) footerEl.style.display = 'block';
    if (complianceSec) complianceSec.style.display = 'block';
    if (totalEl) totalEl.textContent = '₹' + totalOfferPrice.toLocaleString('en-IN');
    if (subtotalEl) subtotalEl.textContent = '₹' + totalOfferPrice.toLocaleString('en-IN');
    if (mrpEl) mrpEl.textContent = '₹' + totalMrp.toLocaleString('en-IN');
    if (savingsEl) savingsEl.textContent = '₹' + totalSavings.toLocaleString('en-IN');
    if (savingsRow) savingsRow.style.display = totalSavings > 0 ? 'flex' : 'none';
  }
}

function openCart() {
  var overlay = document.getElementById('cartOverlay');
  if (overlay) overlay.classList.add('open');
  document.body.style.overflow = 'hidden';
  renderComplianceWidgets();
  validateCartAgainstBackend();
}

function closeCart() {
  var overlay = document.getElementById('cartOverlay');
  if (overlay) overlay.classList.remove('open');
  document.body.style.overflow = '';
}

function closeCartOnOverlay(e) {
  if (e && e.target === document.getElementById('cartOverlay')) {
    closeCart();
  }
}

/* ═══════════════════════════════════════
   2-STEP COMPLIANT CHECKOUT & BACKEND VERIFICATION
═══════════════════════════════════════ */
function goToCheckout() {
  if (!cart || cart.length === 0) {
    alert('Your cart is empty. Please add verified items to your cart before proceeding to checkout.');
    return;
  }

  validateCartAgainstBackend().then(function (validation) {
    if (validation && validation.rejectedItems && validation.rejectedItems.length > 0) {
      alert('One or more items in your cart are unverified or unavailable. Please remove them before checkout.');
      return;
    }

    var step1 = document.getElementById('cartStep1');
    var step2 = document.getElementById('cartStep2');
    var headerTitle = document.getElementById('cartHeaderTitle');

    if (step1) step1.style.display = 'none';
    if (step2) {
      step2.style.display = 'flex';
      var checkoutBody = step2.querySelector('.cart-checkout-body');
      if (checkoutBody) checkoutBody.scrollTop = 0;
    }
    if (headerTitle) {
      headerTitle.innerHTML = '&#128221; Complete Your Order';
    }

    var errEl = document.getElementById('checkoutFormError');
    if (errEl) errEl.style.display = 'none';

    renderComplianceWidgets();
    renderCheckoutSummary();
    refreshCheckoutQuote();
  });
}

function backToCart() {
  var step1 = document.getElementById('cartStep1');
  var step2 = document.getElementById('cartStep2');
  var headerTitle = document.getElementById('cartHeaderTitle');

  if (step2) step2.style.display = 'none';
  if (step1) step1.style.display = 'flex';
  if (headerTitle) {
    var count = cart.reduce(function (acc, it) { return acc + it.qty; }, 0);
    headerTitle.innerHTML = '&#128722; Your Cracker Cart <span id="cartHeaderCount" style="font-size:0.85rem;color:var(--mid);font-weight:normal">(' + count + ' items)</span>';
  }
}

function scheduleCheckoutQuote() {
  clearTimeout(quoteDebounceTimer);
  quoteDebounceTimer = setTimeout(refreshCheckoutQuote, 350);
}

function refreshCheckoutQuote() {
  if (!cart || cart.length === 0) return;
  var state = (document.getElementById('custState')?.value || '').trim();
  var district = (document.getElementById('custDistrict')?.value || '').trim();
  var city = (document.getElementById('custCity')?.value || '').trim();
  var pincode = (document.getElementById('custPincode')?.value || '').trim();

  var locStatusEl = document.getElementById('checkoutLocationStatus');
  var submitBtn = document.getElementById('btnSubmitOrder');

  storefrontApiFetch('/api/checkout/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: cart,
      shippingAddress: { state: state, district: district, city: city, pincode: pincode }
    })
  })
    .then(function (result) {
      var data = result.data;
      lastCheckoutQuote = data;

      if (data.rejectedItems && data.rejectedItems.length > 0) {
        lastRejectedCartItems = data.rejectedItems;
        renderCartComplianceAlert();
        showCheckoutError('One or more cart items are unverified or unavailable. Return to cart to remove them.');
        if (submitBtn) submitBtn.disabled = true;
        return;
      }

      if (data.locationEligibility && locStatusEl) {
        if (data.locationEligibility.allowed === true) {
          locStatusEl.className = 'checkout-location-status allowed';
          locStatusEl.textContent = '✓ ' + data.locationEligibility.reason;
          if (submitBtn) submitBtn.disabled = false;
        } else if (data.locationEligibility.allowed === false) {
          locStatusEl.className = 'checkout-location-status blocked';
          locStatusEl.textContent = '✕ ' + data.locationEligibility.reason;
          if (submitBtn) submitBtn.disabled = true;
        } else {
          locStatusEl.className = 'checkout-location-status neutral';
          locStatusEl.textContent = data.locationEligibility.reason;
          if (submitBtn) submitBtn.disabled = false;
        }
      }

      if (data.pricing && Array.isArray(data.items)) {
        renderCheckoutSummary(data.items, data.pricing);
      }
    })
    .catch(function (err) {
      console.warn('Checkout quote check failed:', err);
      if (locStatusEl) {
        locStatusEl.className = 'checkout-location-status blocked';
        locStatusEl.textContent = '✕ ' + ((err && err.message) || 'Backend server unreachable.');
      }
    });
}

function renderCheckoutSummary(verifiedItems, backendPricing) {
  var container = document.getElementById('checkoutSummaryItems');
  var totalEl = document.getElementById('checkoutSummaryTotal');
  var subtotalEl = document.getElementById('checkoutSummarySubtotal');
  var mrpEl = document.getElementById('checkoutSummaryMrp');
  var savingsEl = document.getElementById('checkoutSummarySavings');
  var savingsRow = document.getElementById('checkoutSavingsRow');
  var taxLabelEl = document.getElementById('checkoutSummaryTaxLabel');
  var taxEl = document.getElementById('checkoutSummaryTax');
  var shipEl = document.getElementById('checkoutSummaryShipping');
  if (!container) return;

  var list = Array.isArray(verifiedItems) && verifiedItems.length ? verifiedItems : cart;
  var totalOfferPrice = 0;
  var totalMrp = 0;
  var html = '';

  list.forEach(function (item) {
    var q = item.quantity || item.qty || 1;
    var offer = Number(item.offerPrice !== undefined ? item.offerPrice : item.price) || 0;
    var mrp = Number(item.mrp) > 0 ? Number(item.mrp) : offer;
    var lineTotal = item.subtotal !== undefined ? Number(item.subtotal) : (offer * q);
    totalOfferPrice += lineTotal;
    totalMrp += (mrp * q);

    var packTxt = item.packSize || item.pieces || '';
    var priceCol = mrp > offer
      ? '<span><small style="text-decoration:line-through;color:#888;margin-right:6px">₹' + (mrp * q).toLocaleString('en-IN') + '</small><strong>₹' + lineTotal.toLocaleString('en-IN') + '</strong></span>'
      : '<span><strong>₹' + lineTotal.toLocaleString('en-IN') + '</strong></span>';

    html += '<div class="checkout-summary-row">' +
              '<span><strong>' + escapeHtmlCat(item.name) + '</strong> &times; ' + q +
                ' @ ₹' + offer.toLocaleString('en-IN') +
                (packTxt ? ' <small style="color:#888">(' + escapeHtmlCat(packTxt) + ')</small>' : '') +
              '</span>' +
              priceCol +
            '</div>';
  });

  var p = backendPricing || {};
  var subtotal = p.subtotal !== undefined ? Number(p.subtotal) : totalOfferPrice;
  var mrpTotal = p.totalMrp !== undefined ? Number(p.totalMrp) : totalMrp;
  var savings = p.totalSavings !== undefined ? Number(p.totalSavings) : Math.max(0, mrpTotal - subtotal);
  var taxAmount = p.taxAmount !== undefined ? Number(p.taxAmount) : 0;
  var taxRate = p.taxRate !== undefined ? Number(p.taxRate) : 0;
  var taxLabel = p.taxLabel || (complianceData.tax && complianceData.tax.taxLabel) || 'Applicable Taxes';
  var shippingCharge = p.shippingCharge !== undefined ? Number(p.shippingCharge) : 0;
  var finalTotal = p.finalTotal !== undefined ? Number(p.finalTotal) : (subtotal + taxAmount + shippingCharge);

  container.innerHTML = html;
  if (mrpEl) mrpEl.textContent = '₹' + mrpTotal.toLocaleString('en-IN');
  if (savingsEl) savingsEl.textContent = '₹' + savings.toLocaleString('en-IN');
  if (savingsRow) savingsRow.style.display = savings > 0 ? 'flex' : 'none';
  if (subtotalEl) subtotalEl.textContent = '₹' + subtotal.toLocaleString('en-IN');
  if (taxLabelEl) {
    taxLabelEl.textContent = (taxRate > 0 ? taxLabel + ' (' + taxRate + '%):' : taxLabel + ':');
  }
  if (taxEl) taxEl.textContent = '₹' + taxAmount.toLocaleString('en-IN');
  if (shipEl) {
    shipEl.textContent = shippingCharge > 0 ? '₹' + shippingCharge.toLocaleString('en-IN') : '₹0 (Free / Configured)';
  }
  if (totalEl) totalEl.textContent = '₹' + finalTotal.toLocaleString('en-IN');
}

function handleOrderSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();

  if (!cart || cart.length === 0) {
    alert('Your cart is empty.');
    backToCart();
    return false;
  }

  var errEl = document.getElementById('checkoutFormError');
  var btn = document.getElementById('btnSubmitOrder');

  var name = (document.getElementById('custName')?.value || '').trim();
  var phone = (document.getElementById('custPhone')?.value || '').trim();
  var email = (document.getElementById('custEmail')?.value || '').trim();
  var address = (document.getElementById('custAddress')?.value || '').trim();
  var city = (document.getElementById('custCity')?.value || '').trim();
  var district = (document.getElementById('custDistrict')?.value || '').trim();
  var state = (document.getElementById('custState')?.value || '').trim();
  var pincode = (document.getElementById('custPincode')?.value || '').trim();
  var notes = (document.getElementById('custNotes')?.value || '').trim();
  var policyAck = document.getElementById('checkoutPolicyAck')?.checked === true;

  if (!name) { showCheckoutError('Please enter your full name.'); return false; }
  var cleanPhone = phone.replace(/[^0-9]/g, '');
  if (cleanPhone.length !== 10) { showCheckoutError('Please enter a valid 10-digit mobile number.'); return false; }
  if (!address) { showCheckoutError('Please enter your complete delivery address.'); return false; }
  if (!city) { showCheckoutError('Please enter your city / town.'); return false; }
  if (!district) { showCheckoutError('Please enter your district.'); return false; }
  if (!state) { showCheckoutError('Please enter your state.'); return false; }
  var cleanPin = pincode.replace(/[^0-9]/g, '');
  if (cleanPin.length !== 6) { showCheckoutError('Please enter a valid 6-digit postal pincode.'); return false; }
  if (!policyAck) {
    showCheckoutError('Please acknowledge the Refund & Cancellation Policy, Delivery Restrictions, and Fireworks Safety Disclaimer before proceeding.');
    return false;
  }
  if (lastCheckoutQuote && lastCheckoutQuote.locationEligibility && lastCheckoutQuote.locationEligibility.allowed === false) {
    showCheckoutError(lastCheckoutQuote.locationEligibility.reason || 'Delivery location is restricted.');
    return false;
  }

  if (errEl) errEl.style.display = 'none';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Validating & Submitting Order...';
  }

  var itemsPayload = cart.map(function (item) {
    return { code: item.code, qty: item.qty || 1 };
  });

  var orderPayload = {
    customer: {
      name: name,
      phone: cleanPhone,
      email: email,
      address: address,
      city: city,
      district: district,
      state: state,
      pincode: cleanPin,
      instructions: notes
    },
    items: itemsPayload,
    policyAcknowledgement: {
      accepted: true,
      policyVersion: (complianceData.policies && complianceData.policies.version) || 1
    },
    paymentMethod: 'direct_order'
  };

  storefrontApiFetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(orderPayload)
  })
    .then(function (result) {
      var res = result.res;
      var data = result.data;
      if (!res.ok || !data.success) {
        if (data && data.rejectedItems && data.rejectedItems.length > 0) {
          lastRejectedCartItems = data.rejectedItems;
          renderCartComplianceAlert();
        }
        throw new Error((data && data.error) || 'Order validation failed on server.');
      }
      return data;
    })
    .then(function (data) {
      var orderData = data.order || {};
      var orderNumber = data.orderNumber || orderData.orderNumber || 'ORD-' + Date.now();
      var verifiedTotal = Number(orderData.total) || 0;
      var totalItems = (orderData.items || []).reduce(function (acc, it) { return acc + (it.quantity || 1); }, 0);

      try {
        if (typeof db !== 'undefined' && db && db.collection) {
          db.collection('enquiries').add({
            type: 'cart_order',
            orderNumber: orderNumber,
            customerName: name,
            phone: cleanPhone,
            city: city,
            district: district,
            state: state,
            pincode: cleanPin,
            items: orderData.items || cart,
            totalItems: totalItems,
            totalPrice: verifiedTotal,
            policyVersion: orderData.policyAcknowledgement ? orderData.policyAcknowledgement.policyVersion : 1,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          }).catch(function (e) { console.warn('Firestore backup note:', e); });
        }
      } catch (e) {}

      cart = [];
      lastRejectedCartItems = [];
      saveCartToStorage();

      var form = document.getElementById('orderCustomerForm');
      if (form) form.reset();
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Submit Order Request (Pending Confirmation)';
      }

      backToCart();
      closeCart();

      openOrderSuccessModal({
        orderNumber: orderNumber,
        customerName: name,
        orderDate: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        productCount: totalItems,
        totalAmount: verifiedTotal,
        status: orderData.status || 'pending'
      });
    })
    .catch(function (err) {
      console.error('Order submission error:', err);
      showCheckoutError(err.message || 'Could not validate or submit order.');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Submit Order Request (Pending Confirmation)';
      }
    });

  return false;
}

function showCheckoutError(msg) {
  var errEl = document.getElementById('checkoutFormError');
  if (errEl) {
    errEl.textContent = msg;
    errEl.style.display = 'block';
    errEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } else {
    alert(msg);
  }
}

function openOrderSuccessModal(details) {
  var modal = document.getElementById('orderSuccessModal');
  if (!modal) return;

  var idEl = document.getElementById('successOrderId');
  var nameEl = document.getElementById('successCustName');
  var dateEl = document.getElementById('successOrderDate');
  var countEl = document.getElementById('successProductCount');
  var totalEl = document.getElementById('successTotalAmount');
  var statusEl = document.getElementById('successOrderStatus');

  if (idEl) idEl.textContent = '#' + (details.orderNumber || 'ORD-PENDING');
  if (nameEl) nameEl.textContent = details.customerName || 'Valued Customer';
  if (dateEl) dateEl.textContent = details.orderDate || new Date().toLocaleDateString('en-IN');
  if (countEl) countEl.textContent = details.productCount + ' item(s)';
  if (totalEl) totalEl.textContent = '₹' + (details.totalAmount || 0).toLocaleString('en-IN');
  if (statusEl) statusEl.textContent = (details.status || 'Pending').toUpperCase();

  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeOrderSuccessModal(page) {
  var modal = document.getElementById('orderSuccessModal');
  if (modal) modal.style.display = 'none';
  document.body.style.overflow = '';
  if (page) {
    navigate(page);
  }
}

function checkoutWhatsApp() {
  goToCheckout();
}

window.addEventListener('load', function () {
  loadComplianceSettings();
  initRouting();
  initFadeUps();
  loadCartFromStorage();
  loadDynamicCategoriesAndTypes();
  loadGlobalStoreOffer();
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    closeCart();
    closeEnquiryModal();
    closePolicyModal();
    closeImagePreview({ target: document.getElementById('imgPreviewModal') });
  }
});
