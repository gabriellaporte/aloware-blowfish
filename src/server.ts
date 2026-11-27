import { loadGreeting } from './agent/greeting.ts';
import { openAiBrain } from './agent/openai.ts';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { deepgramTranscriber } from './speech/deepgram.ts';
import { elevenLabsVoice } from './speech/elevenlabs.ts';

const config = loadConfig();
const voice = elevenLabsVoice(config.elevenLabsApiKey, config.elevenLabsVoiceId);
const services = {
  openTranscriber: deepgramTranscriber(config.deepgramApiKey),
  brain: openAiBrain(config.openAiApiKey),
  voice,
  greeting: await loadGreeting(voice, config.elevenLabsVoiceId),
};
const app = await buildApp(config, services, { logger: true });
await app.listen({ port: config.port, host: '0.0.0.0' });
