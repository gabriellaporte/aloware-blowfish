import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import twilio from 'twilio';
import WebSocket from 'ws';
import { z } from 'zod';
import { loadConfig } from '../src/config.ts';
import { parseJsonFrame } from '../src/json-frame.ts';
import { MEDIA_STREAM_PATH } from '../src/twilio/media-stream.ts';

// Plays Twilio against a local server: a signed media stream, caller speech paced in 20 ms
// frames like a phone, silence in between, and playback marks echoed once the agent's audio
// would have finished playing. The caller's voice comes from Deepgram Aura, cached on disk.

const FRAME_BYTES = 160;
const FRAME_MS = 20;
const MULAW_BYTES_PER_MS = 8;
const MULAW_SILENCE = 0xff;
const PAUSE_BEFORE_SPEAKING_MS = 800;
const TURN_TIMEOUT_MS = 20_000;
const CALLER_VOICE = 'aura-2-apollo-en';
const CACHE_DIR = new URL('../cache/', import.meta.url);

const agentMessageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('media'), media: z.object({ payload: z.string() }) }),
  z.object({ event: z.literal('mark'), mark: z.object({ name: z.string() }) }),
  z.object({ event: z.literal('clear') }),
]);

const SCRIPT = [
  'Hi, what are your opening hours?',
  'Do you take new patients?',
  'Can I book a cleaning for next Tuesday afternoon?',
  'Great, thank you. Bye.',
];

const config = loadConfig();
const callSid = `CA${randomBytes(16).toString('hex')}`;
const streamSid = `MZ${randomBytes(16).toString('hex')}`;

async function callerSpeech(text: string): Promise<Buffer> {
  const key = createHash('sha256').update(`${CALLER_VOICE}\n${text}`).digest('hex').slice(0, 16);
  const file = new URL(`caller-${key}.ulaw`, CACHE_DIR);
  if (existsSync(file)) return readFile(file);

  const url = `https://api.deepgram.com/v1/speak?${new URLSearchParams({
    model: CALLER_VOICE,
    encoding: 'mulaw',
    sample_rate: '8000',
    container: 'none',
  })}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Token ${config.deepgramApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`Deepgram Aura answered ${response.status}: ${await response.text()}`);
  const audio = Buffer.from(await response.arrayBuffer());
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, audio);
  return audio;
}

async function waitUntil(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + TURN_TIMEOUT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(FRAME_MS);
  }
}

const lines = await Promise.all(SCRIPT.map(async (text) => ({ text, speech: await callerSpeech(text) })));
const signature = twilio.getExpectedTwilioSignature(config.twilioAuthToken, `wss://${config.publicHost}${MEDIA_STREAM_PATH}`, {});
const socket = new WebSocket(`ws://localhost:${config.port}${MEDIA_STREAM_PATH}`, { headers: { 'x-twilio-signature': signature } });
const send = (event: object) => socket.send(JSON.stringify({ ...event, streamSid }));

let outgoing: Buffer[] = [];
let agentAudioBytes = 0;
let playbackEndsAt = 0;

socket.on('message', (frame) => {
  const parsed = parseJsonFrame(frame, agentMessageSchema);
  if (!parsed.success) throw new Error('The server sent an unexpected message', { cause: parsed.error });
  const message = parsed.data;
  const now = Date.now();
  if (message.event === 'media') {
    const bytes = Buffer.from(message.media.payload, 'base64').length;
    agentAudioBytes += bytes;
    playbackEndsAt = Math.max(now, playbackEndsAt) + bytes / MULAW_BYTES_PER_MS;
  } else if (message.event === 'mark') {
    const { name } = message.mark;
    setTimeout(() => send({ event: 'mark', mark: { name } }), Math.max(0, playbackEndsAt - now));
  }
});

await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
send({ event: 'connected', protocol: 'Call', version: '1.0.0' });
send({ event: 'start', start: { streamSid, callSid } });
// Timers drift, so each tick sends every frame due by now: the audio stays in real time,
// which Deepgram's word timestamps (and so the transcript stage) depend on.
const lineOpenedAt = Date.now();
let framesSent = 0;
const phoneLine = setInterval(() => {
  const framesDue = Math.floor((Date.now() - lineOpenedAt) / FRAME_MS);
  for (; framesSent < framesDue; framesSent += 1) {
    const payload = outgoing.shift() ?? Buffer.alloc(FRAME_BYTES, MULAW_SILENCE);
    send({ event: 'media', media: { track: 'inbound', payload: payload.toString('base64') } });
  }
}, FRAME_MS);

const agentIsQuiet = () => agentAudioBytes > 0 && Date.now() > playbackEndsAt + PAUSE_BEFORE_SPEAKING_MS;
const results: { caller: string; firstAudioMs: number }[] = [];

await waitUntil(agentIsQuiet, 'the greeting');
for (const { text, speech } of lines) {
  outgoing = Array.from({ length: Math.ceil(speech.length / FRAME_BYTES) }, (_, frame) =>
    speech.subarray(frame * FRAME_BYTES, (frame + 1) * FRAME_BYTES),
  );
  await waitUntil(() => outgoing.length === 0, 'the caller to finish speaking');
  const stoppedSpeakingAt = Date.now();
  const bytesBefore = agentAudioBytes;
  await waitUntil(() => agentAudioBytes > bytesBefore, 'the agent to answer');
  results.push({ caller: text, firstAudioMs: Date.now() - stoppedSpeakingAt });
  await waitUntil(agentIsQuiet, 'the agent to finish');
}

clearInterval(phoneLine);
send({ event: 'stop', stop: { callSid } });
socket.close();
await sleep(500);

console.log(`Simulated call ${callSid}: end of the caller's clip -> first agent audio reaches the "phone"\n`);
for (const { caller, firstAudioMs } of results) console.log(`${String(firstAudioMs).padStart(6)} ms  ${caller}`);

const journal = readFileSync(join(config.callsDir, `${callSid}.jsonl`), 'utf8').trim().split('\n');
console.log('\nServer journal (playback is simulated, not a phone measurement):');
for (const line of journal) console.log(line);
