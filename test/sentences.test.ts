import { describe, expect, it } from 'vitest';
import { sentencesOf } from '../src/agent/sentences.ts';

async function* streamed(...fragments: string[]) {
  for (const fragment of fragments) yield await Promise.resolve(fragment);
}

describe('sentencesOf', () => {
  it('turns streamed fragments into whole sentences', async () => {
    const sentences: string[] = [];
    for await (const sentence of sentencesOf(streamed('Sure', ', we are open 8.30', ' to five. Would you like', ' to book? ', 'Great'))) {
      sentences.push(sentence);
    }

    expect(sentences).toEqual(['Sure, we are open 8.30 to five.', 'Would you like to book?', 'Great']);
  });

  it('releases a sentence as soon as the next one begins, before the stream ends', async () => {
    const seen: string[] = [];
    async function* fragments() {
      yield await Promise.resolve('Hello there.');
      seen.push('asked for more');
      yield ' How';
      seen.push('asked for more');
      yield ' are you?';
    }

    for await (const sentence of sentencesOf(fragments())) seen.push(sentence);

    expect(seen).toEqual(['asked for more', 'Hello there.', 'asked for more', 'How are you?']);
  });
});
