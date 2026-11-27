import type { FastifyInstance } from 'fastify';
import type { Services } from '../app.ts';
import { z } from 'zod';
import { Call } from '../call/call.ts';
import type { Config } from '../config.ts';
import { parseJsonFrame } from '../json-frame.ts';
import type { Transcriber } from '../speech/deepgram.ts';
import { requireTwilioSignature } from './signature.ts';

export const MEDIA_STREAM_PATH = '/twilio/media';

const messageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('start'), start: z.object({ streamSid: z.string(), callSid: z.string() }) }),
  z.object({ event: z.literal('media'), media: z.object({ payload: z.string() }) }),
  z.object({ event: z.literal('connected') }),
  z.object({ event: z.literal('mark') }),
  z.object({ event: z.literal('dtmf') }),
  z.object({ event: z.literal('stop') }),
]);

export function registerMediaStream(app: FastifyInstance, config: Config, services: Services) {
  const preValidation = requireTwilioSignature(config.twilioAuthToken, config.publicHost, 'wss');

  app.get(MEDIA_STREAM_PATH, { websocket: true, preValidation }, (socket, request) => {
    let log = request.log;
    let call: Call | undefined;
    let transcriber: Transcriber | undefined;
    let mediaPackets = 0;

    socket.on('message', (frame) => {
      const parsed = parseJsonFrame(frame, messageSchema);
      if (!parsed.success) {
        log.warn({ issues: parsed.error.issues }, 'Received an unexpected media stream message');
        return;
      }

      const message = parsed.data;
      if (message.event === 'start') {
        log = log.child({ callSid: message.start.callSid });
        const { streamSid } = message.start;
        log.info({ streamSid }, 'Media stream started');
        call = new Call({
          brain: services.brain,
          voice: services.voice,
          play: (audio) => socket.send(JSON.stringify({ event: 'media', streamSid, media: { payload: audio.toString('base64') } })),
          onCallerTurn: (turn) => log.info(turn, 'Caller finished speaking'),
          log,
        });
        transcriber = services.openTranscriber(call, log);
        call.greet(services.greeting);
      } else if (message.event === 'media') {
        mediaPackets += 1;
        call?.receiveAudio();
        transcriber?.send(Buffer.from(message.media.payload, 'base64'));
      }
    });

    socket.on('close', () => {
      call?.hangUp();
      transcriber?.close();
      log.info({ mediaPackets }, 'Media stream ended');
    });
  });
}
