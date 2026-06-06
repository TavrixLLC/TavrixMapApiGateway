import { GatewayError } from '../errors.js';
import { proxyRequest } from '../services/proxy-client.js';

const routeMap = [
  ['GET', '/api/geocoding/search', '/v1/search'],
  ['GET', '/api/geocoding/autocomplete', '/v1/autocomplete'],
  ['GET', '/api/geocoding/suggest', '/v1/suggest'],
  ['GET', '/api/geocoding/reverse', '/v1/reverse'],
  ['GET', '/api/geocoding/place', '/v1/place'],
  ['GET', '/api/geocoding/structured', '/v1/search/structured'],
  ['GET', '/api/geocoding/nearby', '/v1/nearby'],
  ['GET', '/api/geocoding/categories', '/v1/categories'],
  ['POST', '/api/geocoding/batch/search', '/v1/batch/search'],
  ['POST', '/api/geocoding/batch/reverse', '/v1/batch/reverse']
];

export async function geocoderProxyRoutes(app, config) {
  for (const [method, gatewayPath, upstreamPath] of routeMap) {
    app.route({
      method,
      url: gatewayPath,
      handler: async (request, reply) => proxyRequest({
        request,
        reply,
        baseUrl: config.geocoderBaseUrl,
        upstreamPath,
        service: 'geocoder',
        timeoutMs: config.requestTimeoutMs
      })
    });
  }

  app.all('/api/geocoding/*', async () => {
    throw new GatewayError('not_found', 'Route not found', 404);
  });
}
