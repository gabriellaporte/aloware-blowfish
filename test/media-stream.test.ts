import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { MEDIA_STREAM_PATH } from '../src/twilio/media-stream.ts';
import { config, FakeTranscriber, twilioSignature } from './support.ts';

const transcriber = new FakeTranscriber();
const app = await buildApp(config, transcriber.services);
await app.ready();
afterAll(() => app.close());

function openSignedStream() {
  const signature = twilioSignature(`wss://blowfish.test${MEDIA_STREAM_PATH}`);
  return app.injectWS(MEDIA_STREAM_PATH, { headers: { 'x-twilio-signature': signature } });
}

describe('media stream', () => {
  it('forwards caller audio to the transcriber and closes it when the stream ends', async () => {
    const socket = await openSignedStream();

    socket.send(JSON.stringify({ event: 'connected', protocol: 'Call', version: '1.0.0' }));
    socket.send(JSON.stringify({ event: 'start', streamSid: 'MZ123', start: { streamSid: 'MZ123', callSid: 'CA123' } }));
    socket.send(JSON.stringify({ event: 'media', streamSid: 'MZ123', media: { track: 'inbound', payload: 'f39/fw==' } }));
    socket.terminate();

    await vi.waitFor(() => expect(transcriber.closed).toBe(true));
    expect(transcriber.audio).toEqual([Buffer.from([0x7f, 0x7f, 0x7f, 0x7f])]);
  });

  it('refuses the handshake without a Twilio signature', async () => {
    await expect(app.injectWS(MEDIA_STREAM_PATH)).rejects.toThrow(/403/);
  });
});
