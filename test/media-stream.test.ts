import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { buildApp } from '../src/app.ts';
import { MEDIA_STREAM_PATH, textOf } from '../src/twilio/media-stream.ts';
import { config, twilioSignature } from './support.ts';

const app = await buildApp(config);
beforeAll(() => app.ready());
afterAll(() => app.close());

function nextMessage(socket: WebSocket): Promise<unknown> {
  return new Promise((resolve) => socket.once('message', (data) => resolve(JSON.parse(textOf(data)))));
}

describe('media stream', () => {
  it('echoes caller audio back on the same stream', async () => {
    const signature = twilioSignature(`wss://blowfish.test${MEDIA_STREAM_PATH}`);
    const socket = await app.injectWS(MEDIA_STREAM_PATH, { headers: { 'x-twilio-signature': signature } });
    const echoed = nextMessage(socket);

    socket.send(JSON.stringify({ event: 'connected', protocol: 'Call', version: '1.0.0' }));
    socket.send(JSON.stringify({ event: 'start', streamSid: 'MZ123', start: { streamSid: 'MZ123', callSid: 'CA123' } }));
    socket.send(JSON.stringify({ event: 'media', streamSid: 'MZ123', media: { track: 'inbound', payload: 'f39/fw==' } }));

    expect(await echoed).toEqual({ event: 'media', streamSid: 'MZ123', media: { payload: 'f39/fw==' } });
    socket.terminate();
  });

  it('refuses the handshake without a Twilio signature', async () => {
    await expect(app.injectWS(MEDIA_STREAM_PATH)).rejects.toThrow(/403/);
  });
});
