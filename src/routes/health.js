import { checkUrl } from '../services/health-client.js';

export async function healthRoutes(app, config) {
  app.get('/health/live', async () => ({
    status: 'ok',
    service: 'tavrixmap-api-gateway'
  }));

  app.get('/health/ready', async () => {
    const routing = await checkRouting(config);
    const geocoder = await checkUrl(`${config.geocoderBaseUrl}/health/ready`, config.requestTimeoutMs);
    const tiles = config.tilesBaseUrl
      ? await checkUrl(`${config.tilesBaseUrl}/health`, config.requestTimeoutMs)
      : { ok: false, status: 'disabled' };

    return {
      status: routing.ok && (geocoder.ok || geocoder.status) ? 'ok' : routing.ok ? 'degraded' : 'degraded',
      checks: { routing, geocoder, tiles }
    };
  });
}

async function checkRouting(config) {
  const ready = await checkUrl(`${config.routingBaseUrl}/health/ready`, config.requestTimeoutMs);
  if (ready.ok) return ready;
  const graphs = await checkUrl(`${config.routingBaseUrl}/api/routing/graphs`, config.requestTimeoutMs);
  return graphs.ok ? graphs : ready;
}
