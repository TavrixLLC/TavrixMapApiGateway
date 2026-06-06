import { sendError } from '../errors.js';
import { proxyRequest } from '../services/proxy-client.js';

const blocked = [
  /^\/api\/routing\/health(?:\/.*)?$/,
  /^\/api\/routing\/builds(?:\/.*)?$/,
  /^\/api\/routing\/reload$/,
  /^\/api\/routing\/internal(?:\/.*)?$/,
  /^\/metrics$/
];

export async function routingProxyRoutes(app, config) {
  app.all('/api/routing/*', async (request, reply) => {
    const path = request.url.split('?')[0];
    if (blocked.some((pattern) => pattern.test(path))) {
      return sendError(reply, 404, 'not_found', 'Route not found');
    }
    return proxyRequest({
      request,
      reply,
      baseUrl: config.routingBaseUrl,
      upstreamPath: path,
      service: 'routing',
      timeoutMs: config.requestTimeoutMs
    });
  });
}
