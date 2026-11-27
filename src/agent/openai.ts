import OpenAI from 'openai';
import { RECEPTIONIST_PROMPT } from './receptionist.ts';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// The reply streams as the model writes it, in fragments of a few characters.
export interface Brain {
  reply(history: readonly ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
}

// Chosen with npm run bench: the fastest and steadiest time to first token.
const MODEL = 'gpt-4.1-mini';
const MAX_REPLY_TOKENS = 80;

export function openAiBrain(apiKey: string): Brain {
  const openai = new OpenAI({ apiKey });

  return {
    async *reply(history, signal) {
      const stream = await openai.chat.completions.create(
        {
          model: MODEL,
          messages: [{ role: 'system', content: RECEPTIONIST_PROMPT }, ...history],
          max_completion_tokens: MAX_REPLY_TOKENS,
          stream: true,
        },
        { signal },
      );
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta.content;
        if (text) yield text;
      }
    },
  };
}
