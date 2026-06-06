import { sendError } from '../errors.js';

const exemptPaths = new Set(['/health/live', '/health/ready']);

export async function rateLimitPlugin(app, config) {
  const buckets = new Map();
  app.addHook('onRequest', async (request, reply) => {
    if (!config.rateLimitEnabled || exemptPaths.has(request.url.split('?')[0])) return;
    const now = Date.now();
    const key = request.headers['x-api-key'] || request.ip || 'anonymous';
    const bucket = buckets.get(key) || { count: 0, resetAt: now + config.rateLimitWindowMs };
    if (now >= bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + config.rateLimitWindowMs;
    }
    bucket.count += 1;
    buckets.set(key, bucket);
    const remaining = Math.max(0, config.rateLimitMax - bucket.count);
    reply.header('X-RateLimit-Limit', config.rateLimitMax);
    reply.header('X-RateLimit-Remaining', remaining);
    if (bucket.count > config.rateLimitMax) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      reply.header('Retry-After', retryAfter);
      return sendError(reply, 429, 'rate_limited', 'Rate limit exceeded', { retry_after_seconds: retryAfter }, true);
    }
  });
}
