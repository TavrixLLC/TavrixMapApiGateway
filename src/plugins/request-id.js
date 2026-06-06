import crypto from 'node:crypto';

export async function requestIdPlugin(app) {
  app.addHook('onRequest', async (request, reply) => {
    request.requestId = request.headers['x-request-id'] || crypto.randomUUID();
    reply.header('x-request-id', request.requestId);
  });
}
