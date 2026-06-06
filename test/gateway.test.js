import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { buildApp } from '../src/server.js';

const baseConfig = {
  port: 9000,
  nodeEnv: 'test',
  routingBaseUrl: 'http://127.0.0.1:1',
  geocoderBaseUrl: 'http://127.0.0.1:1',
  tilesBaseUrl: '',
  requestTimeoutMs: 500,
  proxyBodyLimit: 1024 * 1024,
  corsOrigins: '*',
  apiKeyRequired: false,
  apiKeys: [],
  rateLimitEnabled: false,
  rateLimitMax: 300,
  rateLimitWindowMs: 60_000,
  logLevel: 'silent'
};

test('/health/live returns ok', async () => {
  const app = await makeApp();
  const res = await app.inject('/health/live');
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().service, 'tavrixmap-api-gateway');
  assert.ok(res.headers['x-request-id']);
});

test('/health/ready reports routing, geocoder, and disabled tiles', async () => {
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ routingBaseUrl: url, geocoderBaseUrl: url });
    const res = await app.inject('/health/ready');
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().checks.routing.ok, true);
    assert.equal(res.json().checks.geocoder.ok, true);
    assert.equal(res.json().checks.tiles.status, 'disabled');
  }, {
    '/health/ready': { status: 200, body: { status: 'ok' } },
    '/api/routing/graphs': { status: 200, body: { graphs: [] } }
  });
});

test('x-request-id is generated and preserved', async () => {
  const app = await makeApp();
  const generated = await app.inject('/health/live');
  assert.ok(generated.headers['x-request-id']);
  const preserved = await app.inject({ url: '/health/live', headers: { 'x-request-id': 'req-123' } });
  assert.equal(preserved.headers['x-request-id'], 'req-123');
});

test('bad JSON returns invalid_json envelope', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/navigation/route-to-search-result',
    headers: { 'content-type': 'application/json' },
    payload: '{bad'
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error.code, 'invalid_json');
});

test('unknown route returns not_found envelope', async () => {
  const app = await makeApp();
  const res = await app.inject('/nothing-here');
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, 'not_found');
});

test('routing proxy forwards method, query, body, and request id', async () => {
  let seen;
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ routingBaseUrl: url });
    const res = await app.inject({
      method: 'POST',
      url: '/api/routing/route?engine=auto',
      headers: { 'x-request-id': 'route-1', 'accept-language': 'ar' },
      payload: { locations: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().ok, true);
    assert.equal(seen.url, '/api/routing/route?engine=auto');
    assert.equal(seen.headers['x-request-id'], 'route-1');
    assert.equal(seen.headers['accept-language'], 'ar');
    assert.deepEqual(seen.body.locations[1], { lat: 3, lon: 4 });
  }, {
    '/api/routing/route': {
      status: 200,
      body: { ok: true },
      capture: (req, body) => { seen = { url: req.url, headers: req.headers, body }; }
    }
  });
});

test('routing internal endpoints are blocked', async () => {
  const app = await makeApp();
  for (const path of ['/api/routing/health', '/api/routing/builds/current', '/api/routing/internal/openapi.json']) {
    const res = await app.inject(path);
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error.code, 'not_found');
  }
});

test('geocoder proxy forwards to public upstream path and preserves routable_point', async () => {
  let seen;
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ geocoderBaseUrl: url });
    const res = await app.inject('/api/geocoding/search?text=restaurant&boundary.country=BH&lang=en&focus.point.lat=26.2235&focus.point.lon=50.5876');
    assert.equal(res.statusCode, 200);
    assert.equal(seen.url, '/v1/search?text=restaurant&boundary.country=BH&lang=en&focus.point.lat=26.2235&focus.point.lon=50.5876');
    assert.deepEqual(res.json().features[0].properties.routable_point, [50.5876, 26.2235]);
  }, {
    '/v1/search': {
      status: 200,
      body: { type: 'FeatureCollection', features: [{ properties: { routable_point: [50.5876, 26.2235], country_a: 'BHR' } }] },
      capture: (req) => { seen = { url: req.url }; }
    }
  });
});

test('geocoder unavailable returns 503 normalized error', async () => {
  const app = await makeApp({ geocoderBaseUrl: 'http://127.0.0.1:9' });
  const res = await app.inject('/api/geocoding/search?text=x');
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().error.code, 'upstream_unavailable');
});

test('tiles disabled returns 503', async () => {
  const app = await makeApp({ tilesBaseUrl: '' });
  const res = await app.inject('/api/tiles/1/2/3.pbf');
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().error.code, 'tiles_unavailable');
});

test('API key auth works when enabled', async () => {
  const app = await makeApp({ apiKeyRequired: true, apiKeys: ['secret'] });
  assert.equal((await app.inject('/health/live')).statusCode, 200);
  const denied = await app.inject('/api/geocoding/search?text=x');
  assert.equal(denied.statusCode, 401);
  const allowed = await app.inject({ url: '/api/geocoding/search?text=x', headers: { 'x-api-key': 'secret' } });
  assert.equal(allowed.statusCode, 503);
});

test('rate limit returns 429 with headers', async () => {
  const app = await makeApp({ rateLimitEnabled: true, rateLimitMax: 1, rateLimitWindowMs: 60_000 });
  await app.inject('/api/geocoding/search?text=x');
  const res = await app.inject('/api/geocoding/search?text=x');
  assert.equal(res.statusCode, 429);
  assert.equal(res.json().error.code, 'rate_limited');
  assert.equal(res.headers['x-ratelimit-limit'], '1');
  assert.ok(res.headers['retry-after']);
});

test('upstream HTML error is normalized', async () => {
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ routingBaseUrl: url });
    const res = await app.inject('/api/routing/graphs');
    assert.equal(res.statusCode, 502);
    assert.equal(res.json().error.code, 'upstream_error');
    assert.match(res.json().error.details.body, /html/);
  }, {
    '/api/routing/graphs': {
      status: 502,
      contentType: 'text/html',
      rawBody: '<html>bad</html>'
    }
  });
});

test('navigation helper converts routable_point [lon, lat] to routing {lat, lon}', async () => {
  let routeBody;
  let geocoderUrl;
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ routingBaseUrl: url, geocoderBaseUrl: url });
    const res = await app.inject({
      method: 'POST',
      url: '/api/navigation/route-to-search-result',
      payload: {
        from: { lat: 26.2235, lon: 50.5876 },
        query: 'restaurant',
        focus: { lat: 26.2235, lon: 50.5876 },
        lang: 'en',
        boundary_country: 'BH',
        costing: 'auto',
        engine: 'auto'
      }
    });
    assert.equal(res.statusCode, 200);
    assert.match(geocoderUrl, /boundary\.country=BH/);
    assert.match(geocoderUrl, /lang=en/);
    assert.equal(routeBody.locations[0].lat, 26.2235);
    assert.equal(routeBody.locations[0].lon, 50.5876);
    assert.equal(routeBody.locations[1].lat, 26.2285);
    assert.equal(routeBody.locations[1].lon, 50.586);
    assert.ok(res.json().selected_feature);
  }, {
    '/v1/search': {
      status: 200,
      body: { features: [{ properties: { label: 'Manama restaurant', routable_point: [50.586, 26.2285], country_a: 'BHR' } }] },
      capture: (req) => { geocoderUrl = req.url; }
    },
    '/api/routing/route': {
      status: 200,
      body: { distance: 1 },
      capture: (_req, body) => { routeBody = body; }
    }
  });
});

test('Iraq coordinates through Bahrain-only verification must fail, not pass', async () => {
  await withUpstream(async ({ url }) => {
    const app = await makeApp({ routingBaseUrl: url });
    const res = await app.inject({
      method: 'POST',
      url: '/api/routing/route',
      payload: {
        locations: [
          { lat: 33.3152, lon: 44.3661 },
          { lat: 33.3252, lon: 44.3861 }
        ],
        costing: 'auto',
        engine: 'auto'
      }
    });
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error.code, 'point_outside_available_graph_coverage');
  }, {
    '/api/routing/route': {
      status: 422,
      body: {
        error: {
          code: 'point_outside_available_graph_coverage',
          message: 'Request is outside Bahrain graph coverage',
          request_id: 'test',
          details: { graph_id: 'bahrain' },
          retryable: false,
          docs_url: null
        }
      }
    }
  });
});

test('public OpenAPI does not expose internal upstream endpoints', () => {
  const spec = JSON.parse(fs.readFileSync(new URL('../openapi.public.json', import.meta.url), 'utf8'));
  const text = JSON.stringify(spec);
  assert.equal(spec.openapi, '3.0.3');
  for (const forbidden of ['/v1/debug', '/worker/', '/metrics', '/health/dependencies', '/api/routing/health', '/api/routing/builds', '/api/routing/internal']) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
  assert.ok(spec.components.securitySchemes.ApiKeyAuth);
  assert.ok(spec.components.schemas.ErrorResponse);
  assert.ok(spec.components.schemas.RateLimitResponse);
  assert.match(spec.info.description, /routable_point/);
});

async function makeApp(overrides = {}) {
  return buildApp({ config: { ...baseConfig, ...overrides }, logger: false });
}

async function withUpstream(fn, routes) {
  const server = http.createServer(async (req, res) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', async () => {
      const path = req.url.split('?')[0];
      const route = routes[path] || { status: 404, body: { error: { code: 'not_found', message: 'missing' } } };
      let body = text ? JSON.parse(text) : undefined;
      route.capture?.(req, body);
      res.statusCode = route.status;
      res.setHeader('content-type', route.contentType || 'application/json');
      res.end(route.rawBody || JSON.stringify(route.body));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    await fn({ url: `http://127.0.0.1:${port}` });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
