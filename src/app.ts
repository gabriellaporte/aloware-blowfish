import formbody from '@fastify/formbody';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Config } from './config.ts';
import type { OpenTranscriber } from './speech/deepgram.ts';
import { registerMediaStream } from './twilio/media-stream.ts';
import { registerTwilioWebhooks } from './twilio/webhooks.ts';

export interface Services {
  openTranscriber: OpenTranscriber;
}

export async function buildApp(config: Config, services: Services, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  await app.register(formbody);
  await app.register(websocket);

  app.get('/health', (_request, reply) => {
    reply.send({ status: 'ok' });
  });
  registerTwilioWebhooks(app, config);
  registerMediaStream(app, config, services.openTranscriber);
  return app;
}
