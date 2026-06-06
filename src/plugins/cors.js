import fastifyCors from '@fastify/cors';

export async function corsPlugin(app, config) {
  await app.register(fastifyCors, {
    origin: config.corsOrigins === '*' ? true : config.corsOrigins.split(',').map((item) => item.trim()).filter(Boolean)
  });
}
