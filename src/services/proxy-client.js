import { GatewayError, normalizeUpstreamError } from '../errors.js';

export async function proxyRequest({ request, reply, baseUrl, upstreamPath, service, timeoutMs }) {
  const upstreamUrl = new URL(upstreamPath, `${baseUrl}/`);
  const incomingUrl = new URL(request.url, 'http://gateway.local');
  upstreamUrl.search = incomingUrl.search;

  let body;
  if (!['GET', 'HEAD'].includes(request.method)) {
    body = request.body == null ? undefined : JSON.stringify(request.body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      body,
      signal: controller.signal,
      headers: forwardedHeaders(request, body)
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new GatewayError('upstream_timeout', `${service} upstream timed out`, 504, { upstream_service: service }, true);
    throw new GatewayError('upstream_unavailable', `${service} upstream is unavailable`, 503, { upstream_service: service, reason: err.message }, true);
  } finally {
    clearTimeout(timer);
  }

  request.upstreamService = service;
  request.upstreamStatus = upstream.status;

  const contentType = upstream.headers.get('content-type') || '';
  const parsed = await parseResponse(upstream, contentType);
  if (upstream.status >= 400) {
    const normalized = normalizeUpstreamError({ status: upstream.status, contentType, body: parsed, requestId: request.requestId, service });
    request.errorCode = normalized.error.code;
    reply.header('content-type', 'application/json; charset=utf-8');
    return reply.status(upstream.status).send(normalized);
  }

  for (const [key, value] of upstream.headers.entries()) {
    if (['content-length', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) continue;
    reply.header(key, value);
  }

  return reply.status(upstream.status).send(parsed);
}

export async function callJson({ baseUrl, path, method = 'GET', body, requestId, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(path, `${baseUrl}/`), {
      method,
      body: body == null ? undefined : JSON.stringify(body),
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'x-request-id': requestId,
        ...(body == null ? {} : { 'content-type': 'application/json' })
      }
    });
    const contentType = response.headers.get('content-type') || '';
    const parsed = await parseResponse(response, contentType);
    if (response.status >= 400) {
      throw new GatewayError('upstream_error', 'Upstream request failed', response.status, { upstream_status: response.status, body: parsed }, response.status >= 500);
    }
    return parsed;
  } catch (err) {
    if (err.name === 'GatewayError') throw err;
    if (err.name === 'AbortError') throw new GatewayError('upstream_timeout', 'Upstream request timed out', 504, {}, true);
    throw new GatewayError('upstream_unavailable', 'Upstream is unavailable', 503, { reason: err.message }, true);
  } finally {
    clearTimeout(timer);
  }
}

function forwardedHeaders(request, body) {
  return {
    accept: request.headers.accept || 'application/json',
    'x-request-id': request.requestId,
    ...(request.headers['accept-language'] ? { 'accept-language': request.headers['accept-language'] } : {}),
    ...(body == null ? {} : { 'content-type': 'application/json' })
  };
}

async function parseResponse(response, contentType) {
  if (contentType.includes('application/json')) return response.json();
  return response.text();
}
