# TavrixMapApiGateway

TavrixMapApiGateway is the public entry point for TavrixMap clients. It proxies public requests to Routing, Geocoder, and Tiles, and includes one small navigation orchestration helper.

The gateway does not implement routing, geocoding, or tile business logic.

## Local Verification Coverage

Current live verification fixtures target Bahrain/Manama only:

- Origin: `lat=26.2235`, `lon=50.5876`
- Destination: `lat=26.2285`, `lon=50.5860`
- Geocoder query: `restaurant`
- Geocoder boundary: `boundary.country=BH`
- Language: `lang=en`

The Arabic query `مطعم` is treated as an optional localization check. Iraq/global runtime checks are expected to fail in this local setup because the current graphs and indexes are not built for them.

## What It Does Not Do

- Does not build Valhalla graphs.
- Does not read PostGIS.
- Does not query Elasticsearch directly.
- Does not generate PMTiles.
- Does not read OSM PBF.
- Does not read Valhalla graph files.
- Does not expose upstream internal endpoints.

## Architecture

- Routing: `ROUTING_BASE_URL`, default `http://localhost:8080`, base path `/api/routing`.
- Geocoder: `GEOCODER_BASE_URL`, default `http://localhost:4000`.
- Tiles: `TILES_BASE_URL`, optional. Tile requests return `503 tiles_unavailable` when empty.

Routing remains independent from PostGIS, Geocoder, and PMTiles. Geocoder reads Elasticsearch only at request time; PostGIS is used only by the Geocoder sync worker.

## Run Locally

```powershell
npm install
npm test
npm run test:live-smoke
npm start
```

Gateway listens on `PORT`, default `9000`.

## Environment

See [.env.example](.env.example).

Key variables:

- `PORT=9000`
- `ROUTING_BASE_URL=http://localhost:8080`
- `GEOCODER_BASE_URL=http://localhost:4000`
- `TILES_BASE_URL=`
- `REQUEST_TIMEOUT_MS=10000`
- `PROXY_BODY_LIMIT=1mb`
- `API_KEY_REQUIRED=false`
- `API_KEYS=key1,key2`
- `RATE_LIMIT_ENABLED=true`
- `RATE_LIMIT_MAX=300`
- `RATE_LIMIT_WINDOW=1 minute`

## Routes

Health:

- `GET /health/live`
- `GET /health/ready`

Routing passthrough:

- `GET/POST /api/routing/*`
- Blocks routing health, builds, reload, internal OpenAPI, and metrics.

Geocoder:

- `GET /api/geocoding/search`
- `GET /api/geocoding/autocomplete`
- `GET /api/geocoding/suggest`
- `GET /api/geocoding/reverse`
- `GET /api/geocoding/place`
- `GET /api/geocoding/structured`
- `GET /api/geocoding/nearby`
- `GET /api/geocoding/categories`
- `POST /api/geocoding/batch/search`
- `POST /api/geocoding/batch/reverse`

Tiles:

- `GET /api/tiles/:z/:x/:y.pbf`
- `GET /api/styles/:style.json`
- `GET /api/sprites/*`
- `GET /api/fonts/*`

Navigation helper:

- `POST /api/navigation/route-to-search-result`

The helper uses Geocoder `properties.routable_point` only. It converts `[lon, lat]` to routing `{ lat, lon }` and does not fall back to feature center.

## Health Behavior

`/health/ready` checks Routing first. Geocoder can be degraded and Tiles can be disabled, but the response reports each clearly.

## API Key Auth

When `API_KEY_REQUIRED=true`, public routes require `x-api-key`. `/health/live` and `/health/ready` are exempt.

## Rate Limits

When enabled, public routes return:

- `Retry-After`
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`

Rate limit errors use the standard error envelope.

## Error Envelope

Gateway-generated errors return:

```json
{
  "error": {
    "code": "not_found",
    "message": "Route not found",
    "request_id": "uuid",
    "details": {},
    "retryable": false,
    "docs_url": null
  }
}
```

Normalized upstream TavrixMap errors are preserved. HTML/plain text upstream errors are converted to the gateway envelope.

## Docker

```powershell
docker compose config
docker compose up --build
```

The compose file runs only the gateway and uses env URLs for Routing, Geocoder, and Tiles.
