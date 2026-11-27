import type { FastifyInstance } from 'fastify';
import { mkdirSync } from 'node:fs';
import type { Services } from '../app.ts';
import { z } from 'zod';
import { CallJournal } from '../call/call-journal.ts';
import { Call } from '../call/call.ts';
import type { Config } from '../config.ts';
import { parseJsonFrame } from '../json-frame.ts';
import type { Transcriber } from '../speech/deepgram.ts';
import { requireTwilioSignature } from './signature.ts';

export const MEDIA_STREAM_PATH = '/twilio/media';

// The CallSid names the journal file, so only Twilio's exact format may reach the file system.
const CALL_SID = /^CA[0-9a-f]{32}$/;

const messageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('start'), start: z.object({ streamSid: z.string(), callSid: z.string().regex(CALL_SID) }) }),
  z.object({ event: z.literal('media'), media: z.object({ payload: z.string() }) }),
  z.object({ event: z.literal('connected') }),
  z.object({ event: z.literal('mark'), mark: z.object({ name: z.string() }) }),
  z.object({ event: z.literal('dtmf') }),
  z.object({ event: z.literal('stop') }),
]);

export function registerMediaStream(app: FastifyInstance, config: Config, services: Services) {
  const preValidation = requireTwilioSignature(config.twilioAuthToken, config.publicHost, 'wss');
  mkdirSync(config.callsDir, { recursive: true });

  app.get(MEDIA_STREAM_PATH, { websocket: true, preValidation }, (socket, request) => {
    let log = request.log;
    let call: Call | undefined;
    let transcriber: Transcriber | undefined;
    let journal: CallJournal | undefined;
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
        const { streamSid, callSid } = message.start;
        log.info({ streamSid }, 'Media stream started');
        const callJournal = new CallJournal(config.callsDir, callSid, log);
        journal = callJournal;
        const sendToTwilio = (event: object) => socket.send(JSON.stringify({ ...event, streamSid }));
        call = new Call({
          brain: services.brain,
          voice: services.voice,
          play: (audio) => sendToTwilio({ event: 'media', media: { payload: audio.toString('base64') } }),
          markPlayback: (name) => sendToTwilio({ event: 'mark', mark: { name } }),
          onCallerTurn: (turn) => log.info(turn, 'Caller finished speaking'),
          onTurnFinished: (record) => {
            log.info(record, 'Turn finished');
            callJournal.record(record);
          },
          log,
        });
        transcriber = services.openTranscriber(call, log);
        call.greet(services.greeting);
      } else if (message.event === 'media') {
        mediaPackets += 1;
        call?.receiveAudio();
        transcriber?.send(Buffer.from(message.media.payload, 'base64'));
      } else if (message.event === 'mark') {
        call?.hearPlayback(message.mark.name);
      }
    });

    socket.on('close', () => {
      call?.hangUp();
      transcriber?.close();
      if (journal) {
        log.info(journal.summary(), 'Call latency summary');
        journal.close();
      }
      log.info({ mediaPackets }, 'Media stream ended');
    });
  });
}
