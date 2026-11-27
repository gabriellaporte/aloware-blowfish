import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Call } from '../call/call.ts';
import type { Config } from '../config.ts';
import { parseJsonFrame } from '../json-frame.ts';
import type { OpenTranscriber, Transcriber } from '../speech/deepgram.ts';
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

export function registerMediaStream(app: FastifyInstance, config: Config, openTranscriber: OpenTranscriber) {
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
        log.info({ streamSid: message.start.streamSid }, 'Media stream started');
        call = new Call((turn) => log.info(turn, 'Caller finished speaking'));
        transcriber = openTranscriber(call, log);
      } else if (message.event === 'media') {
        mediaPackets += 1;
        call?.receiveAudio();
        transcriber?.send(Buffer.from(message.media.payload, 'base64'));
      }
    });

    socket.on('close', () => {
      transcriber?.close();
      log.info({ mediaPackets }, 'Media stream ended');
    });
  });
}
