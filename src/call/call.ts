import type { FastifyBaseLogger } from 'fastify';
import type { Greeting } from '../agent/greeting.ts';
import type { Brain, ChatMessage } from '../agent/openai.ts';
import type { Voice } from '../speech/elevenlabs.ts';

export type EndOfSpeech = 'speech_final' | 'utterance_end';

export interface CallerTurn {
  index: number;
  text: string;
  endedBy: EndOfSpeech;
  transcriptLatencyMs: number;
}

export interface TranscriptListener {
  hearSegment(text: string, endSeconds: number): void;
  hearEndOfSpeech(endedBy: EndOfSpeech): void;
}

export interface CallDependencies {
  brain: Brain;
  voice: Voice;
  play: (audio: Buffer) => void;
  onCallerTurn: (turn: CallerTurn) => void;
  log: Pick<FastifyBaseLogger, 'info' | 'error'>;
}

interface Reply {
  controller: AbortController;
  speaking: boolean;
}

// The speech-to-text timeline starts at the first audio packet we forward, so word
// timestamps convert to wall-clock time from that moment.
export class Call implements TranscriptListener {
  readonly #dependencies: CallDependencies;
  readonly #now: () => number;
  #audioStartedAt: number | undefined;
  #segments: string[] = [];
  #lastWordEndSeconds = 0;
  #turnCount = 0;
  readonly #history: ChatMessage[] = [];
  #unanswered: string[] = [];
  #reply: Reply | undefined;
  #hungUp = false;

  constructor(dependencies: CallDependencies, now: () => number = Date.now) {
    this.#dependencies = dependencies;
    this.#now = now;
  }

  greet(greeting: Greeting): void {
    this.#history.push({ role: 'assistant', content: greeting.text });
    this.#dependencies.play(greeting.audio);
  }

  receiveAudio(): void {
    this.#audioStartedAt ??= this.#now();
  }

  hearSegment(text: string, endSeconds: number): void {
    if (!text) return;
    this.#segments.push(text);
    this.#lastWordEndSeconds = endSeconds;
  }

  hearEndOfSpeech(endedBy: EndOfSpeech): void {
    if (this.#hungUp || this.#segments.length === 0 || this.#audioStartedAt === undefined) return;

    const lastWordEndedAt = this.#audioStartedAt + this.#lastWordEndSeconds * 1000;
    this.#turnCount += 1;
    const turn: CallerTurn = {
      index: this.#turnCount,
      text: this.#segments.join(' '),
      endedBy,
      transcriptLatencyMs: Math.round(this.#now() - lastWordEndedAt),
    };
    this.#segments = [];
    this.#unanswered.push(turn.text);
    this.#dependencies.onCallerTurn(turn);
    void this.#respond();
  }

  // Deepgram still flushes its last words after the hang-up; they must not start a reply.
  hangUp(): void {
    this.#hungUp = true;
    this.#reply?.controller.abort();
  }

  // A newer turn stops the reply still being generated. Audio already sent to Twilio still plays.
  // The caller's words join the history only once the agent starts answering them.
  async #respond(): Promise<void> {
    this.#reply?.controller.abort();
    const reply: Reply = { controller: new AbortController(), speaking: false };
    this.#reply = reply;
    const { signal } = reply.controller;
    const question: ChatMessage = { role: 'user', content: this.#unanswered.join(' ') };
    const answer: ChatMessage = { role: 'assistant', content: '' };
    const sentences = this.#dependencies.brain.reply([...this.#history, question], signal);

    try {
      for await (const audio of this.#dependencies.voice.speak(recordInto(answer, sentences), signal)) {
        if (!reply.speaking) {
          reply.speaking = true;
          this.#unanswered = [];
          this.#history.push(question, answer);
        }
        this.#dependencies.play(audio);
      }
      this.#dependencies.log.info({ reply: answer.content }, 'Agent replied');
    } catch (error) {
      if (!signal.aborted) this.#dependencies.log.error({ err: error }, 'Reply failed');
    } finally {
      reply.controller.abort();
      if (this.#reply === reply) this.#reply = undefined;
    }
  }
}

async function* recordInto(answer: ChatMessage, sentences: AsyncIterable<string>): AsyncGenerator<string> {
  for await (const sentence of sentences) {
    answer.content = answer.content ? `${answer.content} ${sentence}` : sentence;
    yield sentence;
  }
}
