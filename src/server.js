import Fastify from 'fastify';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { GatewayError, errorEnvelope } from './errors.js';
import { requestIdPlugin } from './plugins/request-id.js';
import { corsPlugin } from './plugins/cors.js';
import { loggerPlugin } from './plugins/logger.js';
import { authPlugin } from './plugins/auth.js';
import { rateLimitPlugin } from './plugins/rate-limit.js';
import { healthRoutes } from './routes/health.js';
import { routingProxyRoutes } from './routes/routing-proxy.js';
import { geocoderProxyRoutes } from './routes/geocoder-proxy.js';
import { tilesProxyRoutes } from './routes/tiles-proxy.js';
import { navigationRoutes } from './routes/navigation.js';

export async function buildApp(options = {}) {
  const config = options.config || loadConfig(options.env || process.env);
  const app = Fastify({
    logger: options.logger ?? { level: config.logLevel },
    bodyLimit: config.proxyBodyLimit
  });
  app.decorate('config', config);

  app.setErrorHandler(async (err, request, reply) => {
    const requestId = request.requestId || request.headers['x-request-id'];
    if (err instanceof GatewayError) {
      request.errorCode = err.code;
      return reply.status(err.status).send(errorEnvelope(err.code, err.message, requestId, err.details, err.retryable));
    }
    if (err.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || (err.statusCode === 400 && /json/i.test(err.message || ''))) {
      request.errorCode = 'invalid_json';
      return reply.status(400).send(errorEnvelope('invalid_json', 'Request body must be valid JSON', requestId));
    }
    request.errorCode = 'gateway_error';
    return reply.status(500).send(errorEnvelope('gateway_error', 'Gateway error', requestId, { message: err.message }, false));
  });

  app.setNotFoundHandler(async (request, reply) => {
    request.errorCode = 'not_found';
    return reply.status(404).send(errorEnvelope('not_found', 'Route not found', request.requestId));
  });

  await requestIdPlugin(app);
  await corsPlugin(app, config);
  await loggerPlugin(app);
  await authPlugin(app, config);
  await rateLimitPlugin(app, config);
  await app.register(healthRoutes, config);
  await app.register(routingProxyRoutes, config);
  await app.register(geocoderProxyRoutes, config);
  await app.register(tilesProxyRoutes, config);
  await app.register(navigationRoutes, config);

  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const config = loadConfig();
  const app = await buildApp({ config });
  await app.listen({ port: config.port, host: '0.0.0.0' });
}
