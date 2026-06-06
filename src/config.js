export function loadConfig(env = process.env) {
  const config = {
    port: intEnv(env.PORT, 9000, 'PORT'),
    nodeEnv: env.NODE_ENV || 'development',
    routingBaseUrl: urlEnv(env.ROUTING_BASE_URL || 'http://localhost:8080', 'ROUTING_BASE_URL'),
    geocoderBaseUrl: urlEnv(env.GEOCODER_BASE_URL || 'http://localhost:4000', 'GEOCODER_BASE_URL'),
    tilesBaseUrl: optionalUrlEnv(env.TILES_BASE_URL || '', 'TILES_BASE_URL'),
    requestTimeoutMs: intEnv(env.REQUEST_TIMEOUT_MS, 10000, 'REQUEST_TIMEOUT_MS'),
    proxyBodyLimit: bytesEnv(env.PROXY_BODY_LIMIT || '1mb', 'PROXY_BODY_LIMIT'),
    corsOrigins: env.CORS_ORIGINS || '*',
    apiKeyRequired: boolEnv(env.API_KEY_REQUIRED, false, 'API_KEY_REQUIRED'),
    apiKeys: listEnv(env.API_KEYS || ''),
    rateLimitEnabled: boolEnv(env.RATE_LIMIT_ENABLED, true, 'RATE_LIMIT_ENABLED'),
    rateLimitMax: intEnv(env.RATE_LIMIT_MAX, 300, 'RATE_LIMIT_MAX'),
    rateLimitWindowMs: durationEnv(env.RATE_LIMIT_WINDOW || '1 minute', 'RATE_LIMIT_WINDOW'),
    logLevel: env.LOG_LEVEL || 'info'
  };

  if (config.apiKeyRequired && config.apiKeys.length === 0) {
    throw new Error('API_KEYS must contain at least one key when API_KEY_REQUIRED=true');
  }

  return config;
}

function intEnv(value, fallback, name) {
  const raw = value == null || value === '' ? fallback : value;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

function boolEnv(value, fallback, name) {
  if (value == null || value === '') return fallback;
  const text = String(value).toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  throw new Error(`${name} must be true or false`);
}

function listEnv(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function urlEnv(value, name) {
  try {
    return new URL(value).toString().replace(/\/$/, '');
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
}

function optionalUrlEnv(value, name) {
  if (!value) return '';
  return urlEnv(value, name);
}

function bytesEnv(value, name) {
  const match = String(value).trim().toLowerCase().match(/^(\d+)(b|kb|mb)?$/);
  if (!match) throw new Error(`${name} must be a byte value like 512kb or 1mb`);
  const amount = Number(match[1]);
  const unit = match[2] || 'b';
  const multiplier = unit === 'mb' ? 1024 * 1024 : unit === 'kb' ? 1024 : 1;
  return amount * multiplier;
}

function durationEnv(value, name) {
  const text = String(value).trim().toLowerCase();
  const match = text.match(/^(\d+)\s*(ms|s|sec|second|seconds|m|min|minute|minutes)?$/);
  if (!match) throw new Error(`${name} must be a duration like 60 seconds or 1 minute`);
  const amount = Number(match[1]);
  const unit = match[2] || 'ms';
  if (unit === 'm' || unit === 'min' || unit.startsWith('minute')) return amount * 60_000;
  if (unit === 's' || unit === 'sec' || unit.startsWith('second')) return amount * 1000;
  return amount;
}
