import { on } from 'node:events';
import WebSocket from 'ws';
import { z } from 'zod';
import { parseJsonFrame } from '../json-frame.ts';

export interface Voice {
  speak(sentences: Iterable<string> | AsyncIterable<string>, signal: AbortSignal): AsyncIterable<Buffer>;
}

const HANDSHAKE_TIMEOUT_MS = 5_000;

const messageSchema = z.union([
  z.object({ audio: z.string().nullable(), isFinal: z.boolean().nullable() }),
  z.object({ error: z.string(), message: z.string() }),
]);

// auto_mode speaks each text message as soon as it arrives, which suits whole sentences.
// The audio comes back as raw mulaw 8 kHz, the format Twilio plays.
export function elevenLabsVoice(apiKey: string, voiceId: string): Voice {
  const url = `wss://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream-input?${new URLSearchParams({
    model_id: 'eleven_flash_v2_5',
    output_format: 'ulaw_8000',
    auto_mode: 'true',
  })}`;

  return {
    async *speak(sentences, signal) {
      const socket = new WebSocket(url, { headers: { 'xi-api-key': apiKey }, handshakeTimeout: HANDSHAKE_TIMEOUT_MS });
      // terminate() during the handshake emits 'error' after the loop below stopped listening.
      socket.on('error', () => undefined);
      const frames = on(socket, 'message', { signal, close: ['close'] });
      const writing = writeText(socket, sentences);
      writing.catch(() => socket.terminate());

      try {
        for await (const [frame] of frames) {
          const parsed = parseJsonFrame(frame as WebSocket.RawData, messageSchema);
          if (!parsed.success) throw new Error('Received an unexpected ElevenLabs message', { cause: parsed.error });
          const message = parsed.data;
          if ('error' in message) throw new Error(`ElevenLabs refused the request: ${message.message}`);
          if (message.audio) yield Buffer.from(message.audio, 'base64');
          if (message.isFinal) return;
        }
        await writing;
        throw new Error('ElevenLabs closed the connection before the reply was spoken');
      } finally {
        socket.terminate();
      }
    },
  };
}

// The sentences start flowing while the socket is still connecting, so the model's first
// tokens are not held back by the handshake; whatever is ready waits in a queue.
async function writeText(socket: WebSocket, sentences: Iterable<string> | AsyncIterable<string>): Promise<void> {
  const whileConnecting: string[] = [];
  socket.once('open', () => {
    for (const frame of whileConnecting.splice(0)) socket.send(frame);
  });
  const send = (text: string) => {
    const frame = JSON.stringify({ text });
    if (socket.readyState === WebSocket.CONNECTING) whileConnecting.push(frame);
    else socket.send(frame);
  };

  send(' ');
  for await (const sentence of sentences) send(`${sentence} `);
  send('');
}
