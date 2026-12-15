/* ═══════════════════════════════════════════════════════════════
   VEL AGENCIES — SHARED API CLIENT & ERROR HANDLER
   - Resolves backend API base URL across localhost, Vercel, and static domains (e.g. velagencies.in)
   - Validates Content-Type and prevents HTML responses from being parsed as JSON
   - Normalizes network and backend unreachable errors with clear user-facing messages
═══════════════════════════════════════════════════════════════ */
(function (global) {
  var DEFAULT_REMOTE_API_BASE = 'https://firecracker-five.vercel.app';
  var _overrideBase = null;
  var _resolvedBase = null;
  var _resolvePromise = null;

  function trimTrailingSlash(url) {
    return String(url || '').replace(/\/+$/, '');
  }

  function getConfiguredOverride() {
    if (_overrideBase !== null) return trimTrailingSlash(_overrideBase);
    if (typeof global.VEL_API_BASE === 'string' && global.VEL_API_BASE.trim()) {
      return trimTrailingSlash(global.VEL_API_BASE.trim());
    }
    if (typeof document !== 'undefined' && document.querySelector) {
      var meta = document.querySelector('meta[name="vel-api-base"]');
      if (meta) {
        var content = meta.getAttribute('content');
        if (content && content.trim()) return trimTrailingSlash(content.trim());
      }
    }
    return null;
  }

  function isLocalOrVercelOrigin() {
    if (typeof window === 'undefined' || !window.location) return true;
    var host = String(window.location.hostname || '').toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.slice(-11) === '.vercel.app') return true;
    return false;
  }

  function looksLikeHtml(text) {
    var trimmed = String(text || '').trim().toLowerCase();
    return (
      trimmed.indexOf('<!doctype') === 0 ||
      trimmed.indexOf('<html') === 0 ||
      trimmed.indexOf('<head') === 0 ||
      trimmed.indexOf('<body') === 0
    );
  }

  async function probeJsonEndpoint(baseUrl, path, timeoutMs) {
    var target = trimTrailingSlash(baseUrl) + path;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, timeoutMs || 3500)
      : null;

    try {
      var res = await fetch(target, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller ? controller.signal : undefined
      });
      var raw = await res.text();
      var ct = res.headers && res.headers.get('content-type')
        ? String(res.headers.get('content-type')).toLowerCase()
        : '';
      if (looksLikeHtml(raw) || ct.indexOf('text/html') !== -1) {
        return { ok: false, reason: 'html_response', status: res.status };
      }
      var parsed = raw ? JSON.parse(raw) : null;
      if (res.ok && parsed && typeof parsed === 'object' && parsed.success === true) {
        return { ok: true, status: res.status, health: parsed };
      }
      return { ok: false, reason: 'unexpected_payload', status: res.status, parsed: parsed };
    } catch (err) {
      return { ok: false, reason: 'network_error', error: err.message || 'Unreachable' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function probeHealth(baseUrl, timeoutMs) {
    var result = await probeJsonEndpoint(baseUrl, '/api/health', timeoutMs);
    if (result.ok) return result;
    // Compatibility fallback if remote backend hasn't yet redeployed /api/health but responds JSON on /api/settings/offer
    if (result.reason === 'unexpected_payload' && result.status === 404 && result.parsed && typeof result.parsed.success === 'boolean') {
      return probeJsonEndpoint(baseUrl, '/api/settings/offer', timeoutMs);
    }
    return result;
  }

  async function resolveBaseUrl() {
    var explicit = getConfiguredOverride();
    if (explicit !== null) {
      _resolvedBase = explicit;
      return explicit;
    }
    if (_resolvedBase !== null) return _resolvedBase;
    if (isLocalOrVercelOrigin()) {
      _resolvedBase = '';
      return _resolvedBase;
    }
    if (_resolvePromise) return _resolvePromise;

    _resolvePromise = (async function () {
      // Probe same-origin first in case custom domain DNS/reverse-proxy serves Node backend directly
      var sameOrigin = await probeHealth('', 3000);
      if (sameOrigin.ok) {
        _resolvedBase = '';
        return _resolvedBase;
      }

      // Fall back to Vercel Node/MongoDB backend when served from static hosting (e.g. Hostinger)
      var remote = await probeHealth(DEFAULT_REMOTE_API_BASE, 6000);
      if (remote.ok) {
        _resolvedBase = DEFAULT_REMOTE_API_BASE;
        return _resolvedBase;
      }

      _resolvePromise = null;
      var netErr = new Error('Backend server unreachable. Unable to connect to API server or database service.');
      netErr.isNetworkError = true;
      throw netErr;
    })();

    return _resolvePromise;
  }

  function isAbsoluteUrl(url) {
    return /^https?:\/\//i.test(String(url || ''));
  }

  async function buildUrl(path) {
    var p = String(path || '');
    if (isAbsoluteUrl(p)) return p;
    var base = await resolveBaseUrl();
    if (!base) return p;
    return base + (p.charAt(0) === '/' ? p : '/' + p);
  }

  function buildMediaUrl(pathOrUrl) {
    var val = String(pathOrUrl || '').trim();
    if (!val || isAbsoluteUrl(val) || val.indexOf('data:') === 0 || val.indexOf('blob:') === 0) {
      return val;
    }
    if (val.indexOf('/api/') === 0) {
      var base = _resolvedBase !== null
        ? _resolvedBase
        : (getConfiguredOverride() !== null
          ? getConfiguredOverride()
          : (isLocalOrVercelOrigin() ? '' : DEFAULT_REMOTE_API_BASE));
      return base ? base + val : val;
    }
    return val;
  }

  async function parseResponse(res, endpointLabel) {
    var endpoint = endpointLabel || (res && res.url) || 'API endpoint';
    var contentType = res && res.headers && res.headers.get('content-type')
      ? String(res.headers.get('content-type')).toLowerCase()
      : '';
    var rawText = '';

    try {
      rawText = await res.text();
    } catch (readErr) {
      throw new Error('Failed to read backend response from ' + endpoint + ': ' + readErr.message);
    }

    if (looksLikeHtml(rawText) || contentType.indexOf('text/html') !== -1) {
      var htmlErr = new Error(
        'Backend API returned HTML instead of JSON (HTTP ' +
          res.status +
          ') for ' +
          endpoint +
          '. Check API routing or server deployment.'
      );
      htmlErr.status = res.status;
      htmlErr.isHtmlResponse = true;
      throw htmlErr;
    }

    if (!rawText || !rawText.trim()) {
      return {};
    }

    if (contentType && contentType.indexOf('application/json') === -1 && contentType.indexOf('+json') === -1) {
      try {
        return JSON.parse(rawText);
      } catch (notJsonErr) {
        var textErr = new Error(
          rawText.trim().slice(0, 180) ||
            'Backend returned non-JSON response (HTTP ' + res.status + ') for ' + endpoint
        );
        textErr.status = res.status;
        throw textErr;
      }
    }

    try {
      return JSON.parse(rawText);
    } catch (parseErr) {
      var jsonErr = new Error(
        'Invalid JSON response received from ' + endpoint + ' (HTTP ' + res.status + ').'
      );
      jsonErr.status = res.status;
      throw jsonErr;
    }
  }

  async function requestRaw(path, options) {
    var opts = Object.assign({}, options || {});
    var targetUrl = await buildUrl(path);
    try {
      var res = await fetch(targetUrl, opts);
      // If a stale same-origin hit returned an HTML 404 before remote fallback resolved on custom domains, retry remote once
      var ct = res.headers && res.headers.get('content-type')
        ? String(res.headers.get('content-type')).toLowerCase()
        : '';
      if (
        !isAbsoluteUrl(path) &&
        !isLocalOrVercelOrigin() &&
        getConfiguredOverride() === null &&
        _resolvedBase === '' &&
        res.status === 404 &&
        ct.indexOf('text/html') !== -1
      ) {
        _resolvedBase = DEFAULT_REMOTE_API_BASE;
        var retryUrl = DEFAULT_REMOTE_API_BASE + (String(path).charAt(0) === '/' ? path : '/' + path);
        return await fetch(retryUrl, opts);
      }
      return res;
    } catch (fetchErr) {
      var err = new Error(
        'Backend server unreachable. Unable to reach ' + path + ' (' + (fetchErr.message || 'network error') + ').'
      );
      err.isNetworkError = true;
      err.cause = fetchErr;
      throw err;
    }
  }

  async function requestJson(path, options) {
    var res = await requestRaw(path, options);
    var data = await parseResponse(res, path);
    if (!res.ok || (data && data.success === false)) {
      var msg = (data && (data.error || data.message)) || ('Request failed with HTTP ' + res.status);
      var apiErr = new Error(msg);
      apiErr.status = res.status;
      apiErr.data = data;
      apiErr.code = data && data.code;
      throw apiErr;
    }
    return data;
  }

  async function healthCheck() {
    var base = await resolveBaseUrl();
    var res = await fetch(trimTrailingSlash(base) + '/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    return parseResponse(res, '/api/health');
  }

  global.VelApi = {
    DEFAULT_REMOTE_API_BASE: DEFAULT_REMOTE_API_BASE,
    setBaseUrl: function (url) {
      _overrideBase = url === null ? null : trimTrailingSlash(url);
      _resolvedBase = _overrideBase;
      _resolvePromise = null;
    },
    getResolvedBaseUrl: function () {
      return _resolvedBase;
    },
    resolveBaseUrl: resolveBaseUrl,
    buildUrl: buildUrl,
    buildMediaUrl: buildMediaUrl,
    parseResponse: parseResponse,
    requestRaw: requestRaw,
    requestJson: requestJson,
    healthCheck: healthCheck
  };
})(typeof window !== 'undefined' ? window : globalThis);
