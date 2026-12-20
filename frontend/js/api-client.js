/* ═══════════════════════════════════════════════════════════════
   VEL AGENCIES — SHARED API CLIENT & ERROR HANDLER
   - Resolves the local backend or production API
     (https://api.velagencies.in) from one shared browser client
   - Supports optional override via window.VEL_API_BASE or <meta name="vel-api-base">
   - Validates Content-Type and prevents HTML responses from being parsed as JSON
   - Normalizes network and backend unreachable errors with clear user-facing messages
═══════════════════════════════════════════════════════════════ */
(function (global) {
  var DEFAULT_PRODUCTION_API_BASE = 'https://api.velagencies.in';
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

  function isLocalOrigin() {
    if (typeof window === 'undefined' || !window.location) return true;
    var host = String(window.location.hostname || '').toLowerCase();
    return !host || host === 'localhost' || host === '127.0.0.1' || host === '::1';
  }

  function isApiHost() {
    if (typeof window === 'undefined' || !window.location) return false;
    var host = String(window.location.hostname || '').toLowerCase();
    return host === 'api.velagencies.in' || host.indexOf('api.') === 0;
  }

  function getLocalApiBaseUrl() {
    if (typeof window === 'undefined' || !window.location || !isLocalOrigin()) return '';
    return String(window.location.port || '') === '3456' ? '' : 'http://localhost:3456';
  }

  function resolveImmediateBaseUrl() {
    var explicit = getConfiguredOverride();
    if (explicit !== null) return explicit;
    if (_resolvedBase !== null) return _resolvedBase;
    if (isLocalOrigin()) return getLocalApiBaseUrl();
    if (isApiHost()) return '';
    return DEFAULT_PRODUCTION_API_BASE;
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
        }, timeoutMs || 5000)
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
      if (res.ok && parsed && typeof parsed === 'object' && (parsed.success === true || parsed.status === 'success')) {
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
    return probeJsonEndpoint(baseUrl, '/api/health', timeoutMs);
  }

  async function resolveBaseUrl() {
    var explicit = getConfiguredOverride();
    if (explicit !== null) {
      _resolvedBase = explicit;
      return explicit;
    }
    if (_resolvedBase !== null) return _resolvedBase;
    if (isLocalOrigin()) {
      _resolvedBase = getLocalApiBaseUrl();
      return _resolvedBase;
    }
    if (isApiHost()) {
      _resolvedBase = '';
      return _resolvedBase;
    }
    if (_resolvePromise) return _resolvePromise;

    _resolvePromise = (async function () {
      _resolvedBase = DEFAULT_PRODUCTION_API_BASE;
      return _resolvedBase;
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
      var base = resolveImmediateBaseUrl();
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
          '. Check API routing or Hostinger backend deployment.'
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
      return await fetch(targetUrl, opts);
    } catch (fetchErr) {
      var err = new Error(
        'Unable to reach the backend at ' +
          targetUrl +
          '. Check DNS, HTTPS, CORS allowlisting, and backend availability; browsers do not identify which network check failed' +
          (fetchErr.message ? ' (' + fetchErr.message + ').' : '.')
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
    var res = await requestRaw('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    return parseResponse(res, '/api/health');
  }

  global.VelApi = {
    DEFAULT_PRODUCTION_API_BASE: DEFAULT_PRODUCTION_API_BASE,
    setBaseUrl: function (url) {
      _overrideBase = url === null ? null : trimTrailingSlash(url);
      _resolvedBase = _overrideBase;
      _resolvePromise = null;
    },
    getResolvedBaseUrl: function () {
      return resolveImmediateBaseUrl();
    },
    resolveBaseUrl: resolveBaseUrl,
    buildUrl: buildUrl,
    buildMediaUrl: buildMediaUrl,
    parseResponse: parseResponse,
    requestRaw: requestRaw,
    requestJson: requestJson,
    healthCheck: healthCheck,
    probeHealth: probeHealth
  };
})(typeof window !== 'undefined' ? window : globalThis);
