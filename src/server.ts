import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const app = await buildApp(config, { logger: true });
await app.listen({ port: config.port, host: '0.0.0.0' });
