import twilio from 'twilio';
import type { Config } from '../src/config.ts';

export const config: Config = { port: 0, publicHost: 'blowfish.test', twilioAuthToken: 'test-auth-token' };

export function twilioSignature(url: string, params: Record<string, string> = {}, authToken = config.twilioAuthToken) {
  return twilio.getExpectedTwilioSignature(authToken, url, params);
}
