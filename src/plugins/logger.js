export async function loggerPlugin(app) {
  app.addHook('onRequest', async (request) => {
    request.startedAt = Date.now();
  });

  app.addHook('onResponse', async (request, reply) => {
    request.log.info({
      ts: new Date().toISOString(),
      request_id: request.requestId,
      method: request.method,
      path: request.url.split('?')[0],
      status: reply.statusCode,
      latency_ms: Date.now() - request.startedAt,
      upstream_service: request.upstreamService,
      upstream_status: request.upstreamStatus,
      error_code: request.errorCode
    }, 'request completed');
  });
}
