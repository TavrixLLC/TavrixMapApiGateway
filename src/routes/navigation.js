import { GatewayError } from '../errors.js';
import { callJson } from '../services/proxy-client.js';

export async function navigationRoutes(app, config) {
  app.post('/api/navigation/route-to-search-result', async (request) => {
    const body = request.body || {};
    if (!validPoint(body.from) || typeof body.query !== 'string' || !body.query.trim()) {
      throw new GatewayError('validation_error', 'from and query are required', 400);
    }

    let geocoder;
    try {
      const query = new URLSearchParams({ text: body.query });
      if (body.lang) query.set('lang', body.lang);
      if (body.boundary_country) query.set('boundary.country', body.boundary_country);
      if (validPoint(body.focus)) {
        query.set('focus.point.lat', body.focus.lat);
        query.set('focus.point.lon', body.focus.lon);
      }
      geocoder = await callJson({
        baseUrl: config.geocoderBaseUrl,
        path: `/v1/search?${query}`,
        requestId: request.requestId,
        timeoutMs: config.requestTimeoutMs
      });
    } catch (err) {
      throw new GatewayError('geocoder_unavailable', 'Geocoder is unavailable', 503, { reason: err.message }, true);
    }

    const selected = (geocoder.features || []).find((feature) => Array.isArray(feature?.properties?.routable_point));
    if (!selected) throw new GatewayError('no_routable_point', 'No geocoder result contained properties.routable_point', 422);
    const [lon, lat] = selected.properties.routable_point;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new GatewayError('no_routable_point', 'routable_point must be [lon, lat]', 422);

    let route;
    try {
      route = await callJson({
        baseUrl: config.routingBaseUrl,
        path: '/api/routing/route',
        method: 'POST',
        body: {
          locations: [body.from, { lat, lon }],
          costing: body.costing || 'auto',
          engine: body.engine || 'auto'
        },
        requestId: request.requestId,
        timeoutMs: config.requestTimeoutMs
      });
    } catch (err) {
      throw new GatewayError('routing_unavailable', 'Routing is unavailable', 503, { reason: err.message }, true);
    }

    return { selected_feature: selected, route };
  });
}

function validPoint(value) {
  return Number.isFinite(value?.lat) && Number.isFinite(value?.lon);
}
