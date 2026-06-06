import { sendError } from '../errors.js';
import { proxyRequest } from '../services/proxy-client.js';

export async function tilesProxyRoutes(app, config) {
  for (const prefix of ['/api/tiles/*', '/api/styles/*', '/api/sprites/*', '/api/fonts/*']) {
    app.get(prefix, async (request, reply) => {
      if (!config.tilesBaseUrl) {
        return sendError(reply, 503, 'tiles_unavailable', 'Tiles upstream is not configured', { upstream_service: 'tiles' }, true);
      }
      const path = request.url.split('?')[0].replace(/^\/api/, '');
      return proxyRequest({
        request,
        reply,
        baseUrl: config.tilesBaseUrl,
        upstreamPath: path,
        service: 'tiles',
        timeoutMs: config.requestTimeoutMs
      });
    });
  }
}
