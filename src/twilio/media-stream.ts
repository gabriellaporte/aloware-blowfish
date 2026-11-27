import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { RawData } from 'ws';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { requireTwilioSignature } from './signature.ts';

export const MEDIA_STREAM_PATH = '/twilio/media';

const messageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('start'), start: z.object({ streamSid: z.string(), callSid: z.string() }) }),
  z.object({ event: z.literal('media'), media: z.object({ payload: z.string() }) }),
]);

const IGNORED_EVENTS = new Set(['connected', 'mark', 'dtmf', 'stop']);

type MediaStreamMessage = z.infer<typeof messageSchema>;

export function registerMediaStream(app: FastifyInstance, config: Config) {
  const preValidation = requireTwilioSignature(config.twilioAuthToken, config.publicHost, 'wss');

  app.get(MEDIA_STREAM_PATH, { websocket: true, preValidation }, (socket, request) => {
    let streamSid: string | undefined;
    let mediaPackets = 0;

    socket.on('message', (raw) => {
      const message = parseMessage(textOf(raw), request.log);
      switch (message?.event) {
        case 'start':
          streamSid = message.start.streamSid;
          request.log.info({ callSid: message.start.callSid, streamSid }, 'Media stream started');
          break;
        case 'media':
          if (!streamSid) return;
          mediaPackets += 1;
          socket.send(JSON.stringify({ event: 'media', streamSid, media: { payload: message.media.payload } }));
          break;
      }
    });

    socket.on('close', () => request.log.info({ streamSid, mediaPackets }, 'Media stream ended'));
  });
}

export function textOf(frame: RawData): string {
  if (Array.isArray(frame)) return Buffer.concat(frame).toString();
  if (frame instanceof ArrayBuffer) return Buffer.from(frame).toString();
  return frame.toString();
}

function parseMessage(text: string, log: FastifyBaseLogger): MediaStreamMessage | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    log.warn({ error }, 'Received a media stream frame that is not JSON');
    return undefined;
  }

  const parsed = messageSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  if (!isIgnoredEvent(json)) log.warn({ issues: parsed.error.issues }, 'Received an unexpected media stream message');
  return undefined;
}

function isIgnoredEvent(json: unknown): boolean {
  return typeof json === 'object' && json !== null && 'event' in json && typeof json.event === 'string' && IGNORED_EVENTS.has(json.event);
}
