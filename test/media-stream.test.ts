import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { MEDIA_STREAM_PATH } from '../src/twilio/media-stream.ts';
import { config, FakeServices, greeting, twilioSignature } from './support.ts';

function startFrame(callSid = `CA${'0'.repeat(32)}`) {
  return JSON.stringify({ event: 'start', streamSid: 'MZ123', start: { streamSid: 'MZ123', callSid } });
}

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

    socket.send(startFrame());

    await vi.waitFor(() =>
      expect(sent).toEqual([{ event: 'media', streamSid: 'MZ123', media: { payload: greeting.audio.toString('base64') } }]),
    );
    socket.terminate();
  });

  it('forwards caller audio to the transcriber and closes it when the stream ends', async () => {
    const { socket, fakes } = await openSignedStream();

    socket.send(JSON.stringify({ event: 'connected', protocol: 'Call', version: '1.0.0' }));
    socket.send(startFrame());
    socket.send(JSON.stringify({ event: 'media', streamSid: 'MZ123', media: { track: 'inbound', payload: 'f39/fw==' } }));
    socket.terminate();

    await vi.waitFor(() => expect(fakes.transcriberClosed).toBe(true));
    expect(fakes.transcribedAudio).toEqual([Buffer.from([0x7f, 0x7f, 0x7f, 0x7f])]);
  });

  it('times a reply until Twilio confirms playback and journals the call', async () => {
    const { socket, fakes } = await openSignedStream();
    const sent: { event: string; mark?: { name: string } }[] = [];
    socket.on('message', (frame: Buffer) => sent.push(JSON.parse(frame.toString()) as (typeof sent)[number]));

    const callSid = `CA${'1'.repeat(32)}`;
    socket.send(startFrame(callSid));
    socket.send(JSON.stringify({ event: 'media', streamSid: 'MZ123', media: { track: 'inbound', payload: 'f39/fw==' } }));
    await vi.waitFor(() => expect(fakes.listener).toBeDefined());
    fakes.listener?.hearSegment('Hi.', 0.1);
    fakes.listener?.hearEndOfSpeech('speech_final');
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ event: 'mark', streamSid: 'MZ123', mark: { name: 'turn-1' } }));
    socket.send(JSON.stringify({ event: 'mark', streamSid: 'MZ123', mark: { name: 'turn-1' } }));
    socket.terminate();

    const journal = join(config.callsDir, `${callSid}.jsonl`);
    await vi.waitFor(() => expect(readFileSync(journal, 'utf8')).toContain('"type":"summary"'));
    const lines = readFileSync(journal, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { type: string; stagesMs?: object });
    const turn = lines.find((line) => line.type === 'turn');
    expect(turn).toMatchObject({ type: 'turn', caller: 'Hi.', agent: 'Reply 1.' });
    expect(turn?.stagesMs).toHaveProperty('total');
  });

  it('refuses the handshake without a Twilio signature', async () => {
    const { app } = await startApp();

    await expect(app.injectWS(MEDIA_STREAM_PATH)).rejects.toThrow(/403/);
  });
});
