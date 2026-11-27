import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { STATUS_PATH, VOICE_PATH } from '../src/twilio/webhooks.ts';
import { config, FakeTranscriber, twilioSignature } from './support.ts';

const app = await buildApp(config, new FakeTranscriber().services);
afterAll(() => app.close());

function postForm(path: string, params: Record<string, string>, signature: string) {
  return app.inject({
    method: 'POST',
    url: path,
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature },
    payload: new URLSearchParams(params).toString(),
  });
}

describe('voice webhook', () => {
  const params = { CallSid: 'CA123', From: '+15550001111' };

  it('connects a signed call to the media stream', async () => {
    const response = await postForm(VOICE_PATH, params, twilioSignature(`https://blowfish.test${VOICE_PATH}`, params));

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/xml');
    expect(response.body).toContain('<Connect><Stream url="wss://blowfish.test/twilio/media"/></Connect>');
  });

  it('rejects a request signed with another auth token', async () => {
    const signature = twilioSignature(`https://blowfish.test${VOICE_PATH}`, params, 'wrong-token');

    expect((await postForm(VOICE_PATH, params, signature)).statusCode).toBe(403);
  });

  it('rejects a signature computed for the local address instead of the public host', async () => {
    const signature = twilioSignature(`http://localhost:3000${VOICE_PATH}`, params);

    expect((await postForm(VOICE_PATH, params, signature)).statusCode).toBe(403);
  });

  it('rejects a request whose parameters were changed after signing', async () => {
    const signature = twilioSignature(`https://blowfish.test${VOICE_PATH}`, params);

    expect((await postForm(VOICE_PATH, { ...params, From: '+15559999999' }, signature)).statusCode).toBe(403);
  });
});

describe('status callback', () => {
  it('accepts a signed final status', async () => {
    const params = { CallSid: 'CA123', CallStatus: 'completed', CallDuration: '42' };

    const response = await postForm(STATUS_PATH, params, twilioSignature(`https://blowfish.test${STATUS_PATH}`, params));

    expect(response.statusCode).toBe(204);
  });

  it('rejects an unsigned status', async () => {
    const params = { CallSid: 'CA123', CallStatus: 'completed' };

    expect((await postForm(STATUS_PATH, params, '')).statusCode).toBe(403);
  });
});

describe('health check', () => {
  it('answers without a signature', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.json()).toEqual({ status: 'ok' });
  });
});
