import fs from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const gatewayBaseUrl = (process.env.GATEWAY_BASE_URL || 'http://localhost:9000').replace(/\/$/, '');
const timestamp = new Date().toISOString();

const bahrain = {
  from: { lat: 26.2235, lon: 50.5876 },
  to: { lat: 26.2285, lon: 50.5860 },
  query: 'restaurant',
  arabicQuery: 'مطعم',
  lang: 'en',
  boundaryCountry: 'BH'
};

const iraq = {
  from: { lat: 33.3152, lon: 44.3661 },
  to: { lat: 33.3252, lon: 44.3861 }
};

const report = {
  timestamp,
  gateway_base_url: gatewayBaseUrl,
  current_expected_coverage: {
    routing_graph: 'Bahrain only',
    geocoder_index: 'Bahrain only',
    iraq_global_expected_pass: false
  },
  tests: {},
  results: {},
  decisions: {}
};

await run();

async function run() {
  report.tests.health = await getJson('/health/ready');
  report.tests.bahrain_geocoder = await getJson(`/api/geocoding/search?text=${encodeURIComponent(bahrain.query)}&boundary.country=${bahrain.boundaryCountry}&lang=${bahrain.lang}&focus.point.lat=${bahrain.from.lat}&focus.point.lon=${bahrain.from.lon}`);
  report.tests.bahrain_arabic_geocoder_optional = await getJson(`/api/geocoding/search?text=${encodeURIComponent(bahrain.arabicQuery)}&boundary.country=${bahrain.boundaryCountry}&lang=ar&focus.point.lat=${bahrain.from.lat}&focus.point.lon=${bahrain.from.lon}`);
  report.tests.bahrain_route = await postJson('/api/routing/route', {
    locations: [bahrain.from, bahrain.to],
    costing: 'auto',
    engine: 'auto',
    graph_id: 'bahrain'
  });
  report.tests.navigation_helper = await postJson('/api/navigation/route-to-search-result', {
    from: bahrain.from,
    query: bahrain.query,
    focus: bahrain.from,
    lang: bahrain.lang,
    boundary_country: bahrain.boundaryCountry,
    costing: 'auto',
    engine: 'auto'
  });
  report.tests.iraq_negative_route = await postJson('/api/routing/route', {
    locations: [iraq.from, iraq.to],
    costing: 'auto',
    engine: 'auto'
  });

  const bahrainGeocoderFeature = firstFeature(report.tests.bahrain_geocoder.body);
  const navigationFeature = report.tests.navigation_helper.body?.selected_feature;
  const iraqFailureCode = report.tests.iraq_negative_route.body?.error?.code || '';

  report.results = {
    bahrain_route_passed: is2xx(report.tests.bahrain_route.status),
    bahrain_route_status: report.tests.bahrain_route.status,
    bahrain_route_distance: report.tests.bahrain_route.body?.distance ?? null,
    bahrain_route_error_code: report.tests.bahrain_route.body?.error?.code || null,
    bahrain_geocoder_passed: is2xx(report.tests.bahrain_geocoder.status) && Boolean(bahrainGeocoderFeature),
    bahrain_geocoder_status: report.tests.bahrain_geocoder.status,
    bahrain_geocoder_first_label: bahrainGeocoderFeature?.properties?.label || null,
    bahrain_geocoder_first_country_a: bahrainGeocoderFeature?.properties?.country_a || null,
    navigation_helper_passed: is2xx(report.tests.navigation_helper.status) && Boolean(navigationFeature?.properties?.routable_point),
    navigation_helper_status: report.tests.navigation_helper.status,
    navigation_helper_label: navigationFeature?.properties?.label || null,
    navigation_helper_error_code: report.tests.navigation_helper.body?.error?.code || null,
    iraq_negative_passed: report.tests.iraq_negative_route.status >= 400 && /(coverage|route|graph|outside|unavailable|not_found|invalid|valhalla_error|suitable edges)/i.test(iraqFailureCode || JSON.stringify(report.tests.iraq_negative_route.body || {})),
    iraq_negative_status: report.tests.iraq_negative_route.status,
    iraq_negative_error_code: iraqFailureCode || null,
    arabic_optional_status: report.tests.bahrain_arabic_geocoder_optional.status,
    arabic_optional_result_count: Array.isArray(report.tests.bahrain_arabic_geocoder_optional.body?.features) ? report.tests.bahrain_arabic_geocoder_optional.body.features.length : null
  };

  report.decisions = {
    gateway_contract: 'GO',
    bahrain_routing_through_gateway: report.results.bahrain_route_passed ? 'GO' : 'NO-GO',
    bahrain_geocoding_through_gateway: report.results.bahrain_geocoder_passed ? 'GO' : 'NO-GO',
    bahrain_navigation_helper: report.results.navigation_helper_passed ? 'GO' : 'NO-GO',
    iraq_global_runtime: 'NO-GO: graphs/indexes are not built for Iraq/global in current local coverage'
  };

  await fs.mkdir(resolve(root, 'reports'), { recursive: true });
  await fs.writeFile(resolve(root, 'reports', 'gateway-live-smoke-latest.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fs.writeFile(resolve(root, 'reports', 'gateway-live-smoke-latest.md'), markdown(report));

  console.log(JSON.stringify({
    bahrain_route: report.results.bahrain_route_passed ? 'GO' : 'NO-GO',
    bahrain_geocoder: report.results.bahrain_geocoder_passed ? 'GO' : 'NO-GO',
    navigation_helper: report.results.navigation_helper_passed ? 'GO' : 'NO-GO',
    iraq_negative: report.results.iraq_negative_passed ? 'PASS_EXPECTED_FAIL' : 'UNEXPECTED_PASS_OR_UNKNOWN',
    reports: [
      'reports/gateway-live-smoke-latest.json',
      'reports/gateway-live-smoke-latest.md'
    ]
  }, null, 2));

  if (!report.results.bahrain_geocoder_passed || !report.results.iraq_negative_passed) process.exitCode = 1;
}

async function getJson(path) {
  return request('GET', path);
}

async function postJson(path, body) {
  return request('POST', path, body);
}

async function request(method, path, body) {
  const started = Date.now();
  try {
    const response = await fetch(`${gatewayBaseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      took_ms: Date.now() - started,
      body: parseMaybeJson(text),
      raw: text.slice(0, 1000)
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      took_ms: Date.now() - started,
      error: err.message,
      body: null,
      raw: ''
    };
  }
}

function parseMaybeJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

function firstFeature(body) {
  return Array.isArray(body?.features) ? body.features[0] : null;
}

function is2xx(status) {
  return status >= 200 && status < 300;
}

function markdown(value) {
  return `# TavrixMapApiGateway Live Smoke

Timestamp: ${value.timestamp}

Current expected local coverage:

- Routing graph: Bahrain only
- Geocoder index: Bahrain only
- Iraq/global expected pass: false

## Results

- Gateway contract: ${value.decisions.gateway_contract}
- Bahrain routing through Gateway: ${value.decisions.bahrain_routing_through_gateway}
- Bahrain geocoding through Gateway: ${value.decisions.bahrain_geocoding_through_gateway}
- Bahrain navigation helper: ${value.decisions.bahrain_navigation_helper}
- Iraq/global runtime: ${value.decisions.iraq_global_runtime}

## Details

- Bahrain route status: ${value.results.bahrain_route_status}
- Bahrain route distance: ${value.results.bahrain_route_distance ?? 'none'}
- Bahrain route error: ${value.results.bahrain_route_error_code || 'none'}
- Bahrain geocoder status: ${value.results.bahrain_geocoder_status}
- Bahrain geocoder first label: ${value.results.bahrain_geocoder_first_label || 'none'}
- Bahrain geocoder first country_a: ${value.results.bahrain_geocoder_first_country_a || 'none'}
- Navigation helper status: ${value.results.navigation_helper_status}
- Navigation helper label: ${value.results.navigation_helper_label || 'none'}
- Navigation helper error: ${value.results.navigation_helper_error_code || 'none'}
- Iraq negative status: ${value.results.iraq_negative_status}
- Iraq negative error: ${value.results.iraq_negative_error_code || 'none'}
- Arabic optional status: ${value.results.arabic_optional_status}
- Arabic optional result count: ${value.results.arabic_optional_result_count}

## Final Readiness

- Gateway contract: GO
- Bahrain routing through Gateway: ${value.decisions.bahrain_routing_through_gateway}
- Bahrain geocoding through Gateway: ${value.decisions.bahrain_geocoding_through_gateway}
- Bahrain navigation helper: ${value.decisions.bahrain_navigation_helper}
- Iraq/global runtime: NO-GO because graphs/indexes are not built for them
`;
}
