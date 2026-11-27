import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { MEDIA_STREAM_PATH } from '../src/twilio/media-stream.ts';
import { config, FakeServices, greeting, twilioSignature } from './support.ts';

const START = JSON.stringify({ event: 'start', streamSid: 'MZ123', start: { streamSid: 'MZ123', callSid: 'CA123' } });

async function startApp() {
  const fakes = new FakeServices();
  const app = await buildApp(config, fakes.services);
  await app.ready();
  onTestFinished(() => app.close());
  return { app, fakes };
}

async function openSignedStream() {
  const { app, fakes } = await startApp();
  const signature = twilioSignature(`wss://blowfish.test${MEDIA_STREAM_PATH}`);
  const socket = await app.injectWS(MEDIA_STREAM_PATH, { headers: { 'x-twilio-signature': signature } });
  return { socket, fakes };
}

describe('media stream', () => {
  it('greets the caller as soon as the stream starts', async () => {
    const { socket } = await openSignedStream();
    const sent: unknown[] = [];
    socket.on('message', (frame: Buffer) => sent.push(JSON.parse(frame.toString())));

    socket.send(START);

    await vi.waitFor(() =>
      expect(sent).toEqual([{ event: 'media', streamSid: 'MZ123', media: { payload: greeting.audio.toString('base64') } }]),
    );
    socket.terminate();
  });

  it('forwards caller audio to the transcriber and closes it when the stream ends', async () => {
    const { socket, fakes } = await openSignedStream();

    socket.send(JSON.stringify({ event: 'connected', protocol: 'Call', version: '1.0.0' }));
    socket.send(START);
    socket.send(JSON.stringify({ event: 'media', streamSid: 'MZ123', media: { track: 'inbound', payload: 'f39/fw==' } }));
    socket.terminate();

    await vi.waitFor(() => expect(fakes.transcriberClosed).toBe(true));
    expect(fakes.transcribedAudio).toEqual([Buffer.from([0x7f, 0x7f, 0x7f, 0x7f])]);
  });

  it('refuses the handshake without a Twilio signature', async () => {
    const { app } = await startApp();

    await expect(app.injectWS(MEDIA_STREAM_PATH)).rejects.toThrow(/403/);
  });
});
