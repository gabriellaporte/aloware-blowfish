import type { FastifyReply, FastifyRequest } from 'fastify';
import twilio from 'twilio';

type Scheme = 'https' | 'wss';

// Twilio signs the public URL it called. Behind a tunnel or Heroku's router the server
// sees a local address, so the URL is rebuilt from the public host.
export function requireTwilioSignature(authToken: string, publicHost: string, scheme: Scheme) {
  return async function verifyTwilioSignature(request: FastifyRequest, reply: FastifyReply) {
    const signature = request.headers['x-twilio-signature'];
    const url = `${scheme}://${publicHost}${request.url}`;
    if (typeof signature === 'string' && twilio.validateRequest(authToken, signature, url, formParams(request.body))) return;

    request.log.warn({ url }, 'Rejected request without a valid Twilio signature');
    return reply.code(403).send();
  };
}

function formParams(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? Object.fromEntries(Object.entries(body)) : {};
}
