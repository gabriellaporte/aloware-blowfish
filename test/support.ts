import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import twilio from 'twilio';
import { afterAll } from 'vitest';
import type { Brain, ChatMessage } from '../src/agent/openai.ts';
import type { Services } from '../src/app.ts';
import type { TranscriptListener } from '../src/call/call.ts';
import type { Config } from '../src/config.ts';
import type { Voice } from '../src/speech/elevenlabs.ts';

export const config: Config = {
  port: 0,
  publicHost: 'blowfish.test',
  twilioAuthToken: 'test-auth-token',
  deepgramApiKey: 'test-deepgram-key',
  openAiApiKey: 'test-openai-key',
  elevenLabsApiKey: 'test-elevenlabs-key',
  elevenLabsVoiceId: 'test-voice',
  callsDir: mkdtempSync(join(tmpdir(), 'blowfish-calls-')),
};

afterAll(() => rmSync(config.callsDir, { recursive: true, force: true }));

export const greeting = { text: 'Hi, how can I help?', audio: Buffer.from('greeting audio') };

export const silentLog = { info: () => undefined, error: () => undefined };

export function twilioSignature(url: string, params: Record<string, string> = {}, authToken = config.twilioAuthToken) {
  return twilio.getExpectedTwilioSignature(authToken, url, params);
}

// Answers every turn with one numbered sentence and remembers the history it was given.
export class FakeBrain implements Brain {
  readonly histories: ChatMessage[][] = [];

  async *reply(history: readonly ChatMessage[]): AsyncGenerator<string> {
    this.histories.push([...history]);
    yield await Promise.resolve(`Reply ${this.histories.length}.`);
  }
}

// Speaks each sentence as audio bytes equal to its text, so tests can read what was played.
export const fakeVoice: Voice = {
  async *speak(sentences) {
    for await (const sentence of sentences) yield Buffer.from(sentence);
  },
};

export class FakeServices {
  readonly transcribedAudio: Buffer[] = [];
  listener: TranscriptListener | undefined;
  transcriberClosed = false;

  readonly services: Services = {
    openTranscriber: (listener) => {
      this.listener = listener;
      return { send: (audio) => this.transcribedAudio.push(audio), close: () => (this.transcriberClosed = true) };
    },
    brain: new FakeBrain(),
    voice: fakeVoice,
    greeting,
  };
}
