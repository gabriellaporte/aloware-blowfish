import twilio from 'twilio';
import { loadPublicHost, requireEnv } from '../src/config.ts';
import { STATUS_PATH, VOICE_PATH } from '../src/twilio/webhooks.ts';

const publicHost = loadPublicHost();
const phoneNumber = requireEnv('TWILIO_PHONE_NUMBER');
const client = twilio(requireEnv('TWILIO_ACCOUNT_SID'), requireEnv('TWILIO_AUTH_TOKEN'));

const [number] = await client.incomingPhoneNumbers.list({ phoneNumber, limit: 1 });
if (!number) throw new Error(`${phoneNumber} is not a number in this Twilio account`);

const voiceUrl = `https://${publicHost}${VOICE_PATH}`;
await client.incomingPhoneNumbers(number.sid).update({
  voiceApplicationSid: '',
  voiceUrl,
  voiceMethod: 'POST',
  statusCallback: `https://${publicHost}${STATUS_PATH}`,
  statusCallbackMethod: 'POST',
});
console.log(`${phoneNumber} now sends calls to ${voiceUrl}`);
