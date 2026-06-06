export class GatewayError extends Error {
  constructor(code, message, status = 500, details = {}, retryable = false) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.retryable = retryable;
  }
}

export function errorEnvelope(code, message, requestId, details = {}, retryable = false, docsUrl = null) {
  return {
    error: {
      code,
      message,
      request_id: requestId || 'unknown',
      details,
      retryable,
      docs_url: docsUrl
    }
  };
}

export function sendError(reply, status, code, message, details = {}, retryable = false) {
  return reply.status(status).send(errorEnvelope(code, message, reply.request?.requestId, details, retryable));
}

export function isErrorEnvelope(value) {
  return Boolean(value?.error?.code && value?.error?.message);
}

export function normalizeUpstreamError({ status, contentType, body, requestId, service }) {
  if (body && typeof body === 'object' && isErrorEnvelope(body)) return body;
  const serviceCode = service === 'routing' ? 'routing_unavailable' : service === 'geocoder' ? 'geocoder_unavailable' : service === 'tiles' ? 'tiles_unavailable' : 'upstream_error';
  const code = status === 503 ? serviceCode : 'upstream_error';
  const message = status >= 500 ? `${service} upstream returned an error` : `${service} upstream request failed`;
  return errorEnvelope(code, message, requestId, {
    upstream_service: service,
    upstream_status: status,
    content_type: contentType || null,
    body: typeof body === 'string' ? body.slice(0, 500) : undefined
  }, status >= 500);
}
