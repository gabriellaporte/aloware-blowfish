import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Voice } from '../speech/elevenlabs.ts';
import { GREETING } from './receptionist.ts';

export interface Greeting {
  text: string;
  audio: Buffer;
}

const CACHE_DIR = fileURLToPath(new URL('../../cache/', import.meta.url));
const SYNTHESIS_TIMEOUT_MS = 10_000;

// Every call opens with the same words, so they are synthesized once per voice and text
// instead of on every call or every dev-server restart.
export async function loadGreeting(voice: Voice, voiceId: string): Promise<Greeting> {
  const key = createHash('sha256').update(`${voiceId}\n${GREETING}`).digest('hex').slice(0, 16);
  const file = `${CACHE_DIR}greeting-${key}.ulaw`;
  if (existsSync(file)) return { text: GREETING, audio: await readFile(file) };

  const chunks: Buffer[] = [];
  for await (const chunk of voice.speak([GREETING], AbortSignal.timeout(SYNTHESIS_TIMEOUT_MS))) chunks.push(chunk);
  const audio = Buffer.concat(chunks);
  if (audio.length === 0) throw new Error('ElevenLabs returned no audio for the greeting');

  // Written under a temporary name first, so a restart mid-write never leaves a cut-off greeting.
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(`${file}.partial`, audio);
  await rename(`${file}.partial`, file);
  return { text: GREETING, audio };
}
