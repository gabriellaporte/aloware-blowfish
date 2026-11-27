import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 3000;

export interface Config {
  port: number;
  publicHost: string;
  twilioAuthToken: string;
  deepgramApiKey: string;
  openAiApiKey: string;
  elevenLabsApiKey: string;
  elevenLabsVoiceId: string;
  callsDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: env.PORT ? portNumber(env.PORT) : DEFAULT_PORT,
    publicHost: loadPublicHost(env),
    twilioAuthToken: requireEnv('TWILIO_AUTH_TOKEN', env),
    deepgramApiKey: requireEnv('DEEPGRAM_API_KEY', env),
    openAiApiKey: requireEnv('OPENAI_API_KEY', env),
    elevenLabsApiKey: requireEnv('ELEVENLABS_API_KEY', env),
    elevenLabsVoiceId: requireEnv('ELEVENLABS_VOICE_ID', env),
    callsDir: fileURLToPath(new URL('../calls/', import.meta.url)),
  };
}

export function loadPublicHost(env: NodeJS.ProcessEnv = process.env): string {
  return bareHostname(requireEnv('PUBLIC_HOST', env));
}

export function requireEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function portNumber(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port)) throw new Error(`PORT must be an integer, got ${value}`);
  return port;
}

function bareHostname(value: string): string {
  if (!URL.canParse(`https://${value}`) || new URL(`https://${value}`).host !== value) {
    throw new Error(`PUBLIC_HOST must be a bare hostname such as abc.ngrok.app, got ${value}`);
  }
  return value;
}
