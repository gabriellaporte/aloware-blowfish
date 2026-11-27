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

// Phone audio goes in as-is (mulaw 8 kHz). endpointing is the silence, in ms, that ends
// a turn; utterance_end_ms is Deepgram's fallback when background noise hides that silence.
const LISTEN_URL = `wss://api.deepgram.com/v1/listen?${new URLSearchParams({
  model: 'nova-3',
  encoding: 'mulaw',
  sample_rate: '8000',
  channels: '1',
  interim_results: 'true',
  endpointing: '300',
  utterance_end_ms: '1000',
  smart_format: 'true',
})}`;

const HANDSHAKE_TIMEOUT_MS = 5_000;

const messageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('Results'),
    is_final: z.boolean(),
    speech_final: z.boolean(),
    channel: z.object({
      alternatives: z.array(z.object({ transcript: z.string(), words: z.array(z.object({ end: z.number() })) })),
    }),
  }),
  z.object({ type: z.literal('UtteranceEnd') }),
  z.object({ type: z.literal('Metadata') }),
  z.object({ type: z.literal('SpeechStarted') }),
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
      deliverTranscript(parsed.data, listener);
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

export function deliverTranscript(message: z.infer<typeof messageSchema>, listener: TranscriptListener): void {
  if (message.type === 'UtteranceEnd') return listener.hearEndOfSpeech('utterance_end');
  if (message.type !== 'Results' || !message.is_final) return;

  const best = message.channel.alternatives[0];
  const lastWord = best?.words.at(-1);
  if (best && lastWord) listener.hearSegment(best.transcript, lastWord.end);
  if (message.speech_final) listener.hearEndOfSpeech('speech_final');
}
