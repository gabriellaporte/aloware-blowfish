import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { deepgramTranscriber } from './speech/deepgram.ts';

const config = loadConfig();
const app = await buildApp(config, { openTranscriber: deepgramTranscriber(config.deepgramApiKey) }, { logger: true });
await app.listen({ port: config.port, host: '0.0.0.0' });
