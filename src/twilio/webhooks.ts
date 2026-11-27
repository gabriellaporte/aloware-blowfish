import type { FastifyInstance } from 'fastify';
import twilio from 'twilio';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { MEDIA_STREAM_PATH } from './media-stream.ts';
import { requireTwilioSignature } from './signature.ts';

export const VOICE_PATH = '/twilio/voice';
export const STATUS_PATH = '/twilio/status';

const callStatusSchema = z.object({
  CallSid: z.string(),
  CallStatus: z.string(),
  CallDuration: z.coerce.number().optional(),
});

export function registerTwilioWebhooks(app: FastifyInstance, config: Config) {
  const preValidation = requireTwilioSignature(config.twilioAuthToken, config.publicHost, 'https');

  app.post(VOICE_PATH, { preValidation }, (_request, reply) => {
    const response = new twilio.twiml.VoiceResponse();
    response.connect().stream({ url: `wss://${config.publicHost}${MEDIA_STREAM_PATH}` });
    reply.type('text/xml').send(response.toString());
  });

  app.post(STATUS_PATH, { preValidation }, (request, reply) => {
    const parsed = callStatusSchema.safeParse(request.body);
    if (!parsed.success) {
      request.log.warn({ issues: parsed.error.issues }, 'Rejected malformed call status callback');
      return reply.code(400).send();
    }
    const call = parsed.data;
    request.log.info({ callSid: call.CallSid, status: call.CallStatus, durationSeconds: call.CallDuration }, 'Call status changed');
    reply.code(204).send();
  });
}
