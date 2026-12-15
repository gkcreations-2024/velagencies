const server = require('../server');

module.exports = async (req, res) => {
  try {
    // Reconstruct original /api/* path when routed via vercel.json rewrite
    if (req && req.url) {
      const parsed = new URL(req.url, `http://${(req.headers && req.headers.host) || 'localhost'}`);
      if (parsed.searchParams.has('__vercel_api_path')) {
        const subPath = String(parsed.searchParams.get('__vercel_api_path') || '').replace(/^\/+/, '');
        parsed.searchParams.delete('__vercel_api_path');
        const qs = parsed.searchParams.toString();
        req.url = '/api' + (subPath ? '/' + subPath : '') + (qs ? '?' + qs : '');
      }
    }
    return await server.handler(req, res);
  } catch (err) {
    console.error('[Vercel API Entrypoint Error]', err);
    if (!res.headersSent) {
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=UTF-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
      res.end(JSON.stringify({ success: false, error: err.message || 'Internal server error' }));
    }
  }
};
