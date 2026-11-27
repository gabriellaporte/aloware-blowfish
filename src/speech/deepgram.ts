import type { FastifyBaseLogger } from 'fastify';
import WebSocket from 'ws';
import { z } from 'zod';
import type { TranscriptListener } from '../call/call.ts';
import { parseJsonFrame } from '../json-frame.ts';

export interface Transcriber {
  send(audio: Buffer): void;
  close(): void;
}

export type OpenTranscriber = (listener: TranscriptListener, log: FastifyBaseLogger) => Transcriber;

// Flux decides the end of a turn with a model that weighs the words as well as the silence,
// so "Great... thank you, bye" stays one turn. Phone audio goes in as-is (mulaw 8 kHz).
const LISTEN_URL = `wss://api.deepgram.com/v2/listen?${new URLSearchParams({
  model: 'flux-general-en',
  encoding: 'mulaw',
  sample_rate: '8000',
})}`;

const HANDSHAKE_TIMEOUT_MS = 5_000;

// Only an EndOfTurn says what ended it: the model, a silence timeout, or a forced end.
const endOfTurnSchema = z.object({
  type: z.literal('TurnInfo'),
  event: z.literal('EndOfTurn'),
  transcript: z.string(),
  words: z.array(z.object({ end: z.number() })),
  trigger: z.string(),
});

const messageSchema = z.union([
  endOfTurnSchema,
  z.object({ type: z.literal('TurnInfo'), event: z.enum(['Update', 'StartOfTurn', 'EagerEndOfTurn', 'TurnResumed']) }),
  z.object({ type: z.literal('Connected') }),
  z.object({ type: z.literal('Error'), code: z.string(), description: z.string() }),
]);

export function deepgramTranscriber(apiKey: string): OpenTranscriber {
  return (listener, log) => {
    const socket = new WebSocket(LISTEN_URL, {
      headers: { Authorization: `Token ${apiKey}` },
      handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
    });
    const audioWhileConnecting: Buffer[] = [];
    let closedByCall = false;

    socket.on('open', () => {
      for (const audio of audioWhileConnecting.splice(0)) socket.send(audio);
    });
    socket.on('message', (frame) => {
      const parsed = parseJsonFrame(frame, messageSchema);
      if (!parsed.success) {
        log.warn({ issues: parsed.error.issues }, 'Received an unexpected Deepgram message');
        return;
      }
      const message = parsed.data;
      if (message.type === 'Error') log.error({ code: message.code, description: message.description }, 'Deepgram reported an error');
      else if (message.type === 'TurnInfo' && message.event === 'EndOfTurn') deliverTurn(message, listener);
    });
    socket.on('error', (error) => {
      if (!closedByCall) log.error({ err: error }, 'Deepgram connection failed');
    });
    socket.on('close', (code) => {
      audioWhileConnecting.length = 0;
      if (closedByCall) log.info({ code }, 'Deepgram connection closed');
      else log.error({ code }, 'Deepgram closed during the call; the caller is no longer transcribed');
    });

    return {
      send(audio) {
        if (socket.readyState === WebSocket.OPEN) socket.send(audio);
        else if (socket.readyState === WebSocket.CONNECTING) audioWhileConnecting.push(audio);
      },
      close() {
        closedByCall = true;
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'CloseStream' }));
        else socket.terminate();
      },
    };
  };
}

export function deliverTurn(message: z.infer<typeof endOfTurnSchema>, listener: TranscriptListener): void {
  const lastWord = message.words.at(-1);
  if (lastWord) listener.hearTurn(message.transcript, lastWord.end, message.trigger);
}
