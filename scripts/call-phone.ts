import twilio from 'twilio';
import { loadPublicHost, requireEnv } from '../src/config.ts';
import { STATUS_PATH, VOICE_PATH } from '../src/twilio/webhooks.ts';

const to = process.argv[2];
if (!to?.startsWith('+')) throw new Error('Usage: npm run call -- +15551234567');

const publicHost = loadPublicHost();
const client = twilio(requireEnv('TWILIO_ACCOUNT_SID'), requireEnv('TWILIO_AUTH_TOKEN'));

const call = await client.calls.create({
  to,
  from: requireEnv('TWILIO_PHONE_NUMBER'),
  url: `https://${publicHost}${VOICE_PATH}`,
  statusCallback: `https://${publicHost}${STATUS_PATH}`,
  statusCallbackMethod: 'POST',
});
console.log(`Calling ${to} (${call.sid})`);
