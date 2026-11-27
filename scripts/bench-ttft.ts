import OpenAI from 'openai';
import { requireEnv } from '../src/config.ts';
import { percentile } from '../src/metrics/percentile.ts';

const ROUNDS = 20;
const MAX_REPLY_TOKENS = 60;

// Reasoning models think before the first token unless told not to; a phone turn cannot wait for that.
const CANDIDATES: { model: string; reasoning?: OpenAI.ReasoningEffort }[] = [
  { model: 'gpt-4.1-mini' },
  { model: 'gpt-4o-mini' },
  { model: 'gpt-5.4-mini', reasoning: 'none' },
  { model: 'gpt-5.4-nano', reasoning: 'none' },
  { model: 'gpt-5.6-luna', reasoning: 'none' },
  { model: 'gpt-6-luna', reasoning: 'none' },
];

const MESSAGES: OpenAI.ChatCompletionMessageParam[] = [
  { role: 'system', content: 'You are a friendly phone receptionist. Answer in one or two short sentences.' },
  { role: 'user', content: "Hi, I'd like to book a teeth cleaning for next Tuesday afternoon if you have anything." },
];

const openai = new OpenAI({ apiKey: requireEnv('OPENAI_API_KEY') });

async function timeToFirstToken({ model, reasoning }: (typeof CANDIDATES)[number]): Promise<number> {
  const startedAt = performance.now();
  const stream = await openai.chat.completions.create({
    model,
    messages: MESSAGES,
    max_completion_tokens: MAX_REPLY_TOKENS,
    stream: true,
    ...(reasoning ? { reasoning_effort: reasoning } : {}),
  });
  let firstTokenAt: number | undefined;
  for await (const chunk of stream) {
    if (firstTokenAt === undefined && chunk.choices[0]?.delta.content) firstTokenAt = performance.now();
  }
  if (firstTokenAt === undefined) throw new Error(`${model} returned no text`);
  return firstTokenAt - startedAt;
}

// One discarded request per model opens the connection, so the first model measured does
// not pay for DNS and TLS. Rounds interleave the models so a slow minute hits all of them.
const samples = new Map<string, number[]>();
const failures = new Map<string, string>();
for (const candidate of CANDIDATES) {
  try {
    await timeToFirstToken(candidate);
    samples.set(candidate.model, []);
  } catch (error) {
    failures.set(candidate.model, error instanceof Error ? error.message : String(error));
  }
}
for (let round = 0; round < ROUNDS; round += 1) {
  for (const candidate of CANDIDATES) samples.get(candidate.model)?.push(await timeToFirstToken(candidate));
}

console.log(`Time to first token over ${ROUNDS} interleaved rounds (ms)\n`);
console.log('model'.padEnd(16), 'median'.padStart(7), 'p95'.padStart(7));
for (const { model } of CANDIDATES) {
  const values = samples.get(model);
  if (!values) {
    console.log(model.padEnd(16), `failed: ${failures.get(model)}`);
    continue;
  }
  const [median, p95] = [percentile(values, 50), percentile(values, 95)].map((ms) => Math.round(ms).toString().padStart(7));
  console.log(model.padEnd(16), median, p95);
}
