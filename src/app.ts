import formbody from '@fastify/formbody';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Config } from './config.ts';
import { registerMediaStream } from './twilio/media-stream.ts';
import { registerTwilioWebhooks } from './twilio/webhooks.ts';

export async function buildApp(config: Config, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  await app.register(formbody);
  await app.register(websocket);

  app.get('/health', (_request, reply) => {
    reply.send({ status: 'ok' });
  });
  registerTwilioWebhooks(app, config);
  registerMediaStream(app, config);
  return app;
}
