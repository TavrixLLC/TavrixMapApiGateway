import { sendError } from '../errors.js';

const exemptPaths = new Set(['/health/live', '/health/ready']);

export async function authPlugin(app, config) {
  app.addHook('onRequest', async (request, reply) => {
    if (!config.apiKeyRequired || exemptPaths.has(request.url.split('?')[0])) return;
    const key = request.headers['x-api-key'];
    if (!key || !config.apiKeys.includes(key)) {
      return sendError(reply, 401, 'unauthorized', 'Missing or invalid API key');
    }
  });
}
