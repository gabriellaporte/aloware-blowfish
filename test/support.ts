import twilio from 'twilio';
import type { Services } from '../src/app.ts';
import type { TranscriptListener } from '../src/call/call.ts';
import type { Config } from '../src/config.ts';

export const config: Config = {
  port: 0,
  publicHost: 'blowfish.test',
  twilioAuthToken: 'test-auth-token',
  deepgramApiKey: 'test-deepgram-key',
};

export function twilioSignature(url: string, params: Record<string, string> = {}, authToken = config.twilioAuthToken) {
  return twilio.getExpectedTwilioSignature(authToken, url, params);
}

export class FakeTranscriber {
  readonly audio: Buffer[] = [];
  listener: TranscriptListener | undefined;
  closed = false;

  readonly services: Services = {
    openTranscriber: (listener) => {
      this.listener = listener;
      return { send: (audio) => this.audio.push(audio), close: () => (this.closed = true) };
    },
  };
}
