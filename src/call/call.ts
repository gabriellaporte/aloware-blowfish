import type { FastifyBaseLogger } from 'fastify';
import type { Greeting } from '../agent/greeting.ts';
import type { Brain, ChatMessage } from '../agent/openai.ts';
import { sentencesOf } from '../agent/sentences.ts';
import type { Voice } from '../speech/elevenlabs.ts';
import { Reply, type TurnRecord } from './reply.ts';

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
  markPlayback: (name: string) => void;
  onCallerTurn: (turn: CallerTurn) => void;
  onTurnFinished: (record: TurnRecord) => void;
  log: Pick<FastifyBaseLogger, 'info' | 'error'>;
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
  readonly #unsettled = new Set<Reply>();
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
    void this.#respond(turn, lastWordEndedAt);
  }

  hearPlayback(mark: string): void {
    const reply = [...this.#unsettled].find((candidate) => candidate.playbackMark === mark);
    if (!reply) return;
    reply.hearPlayback(this.#now());
    this.#settle(reply);
  }

  // Deepgram still flushes its last words after the hang-up; they must not start a reply.
  hangUp(): void {
    this.#hungUp = true;
    this.#reply?.controller.abort();
    for (const reply of this.#unsettled) this.#dependencies.onTurnFinished(reply.record());
    this.#unsettled.clear();
  }

  // A newer turn stops the reply still being generated. Audio already sent to Twilio still plays.
  // The caller's words join the history only once the agent starts answering them.
  async #respond(turn: CallerTurn, lastWordEndedAt: number): Promise<void> {
    this.#reply?.controller.abort();
    const reply = new Reply(turn, this.#unanswered.join(' '), lastWordEndedAt, this.#now());
    this.#reply = reply;
    this.#unsettled.add(reply);
    const { signal } = reply.controller;
    const fragments = this.#dependencies.brain.reply([...this.#history, reply.question], signal);
    const sentences = this.#recorded(reply, sentencesOf(this.#timed(reply, fragments)));

    try {
      for await (const audio of this.#dependencies.voice.speak(sentences, signal)) {
        if (reply.isSpeaking) {
          this.#dependencies.play(audio);
          continue;
        }
        reply.startSpeaking(audio, this.#now());
        this.#unanswered = [];
        this.#history.push(reply.question, reply.answer);
        this.#dependencies.play(audio);
        this.#dependencies.markPlayback(reply.playbackMark);
      }
    } catch (error) {
      if (!signal.aborted) this.#dependencies.log.error({ err: error }, 'Reply failed');
    } finally {
      reply.controller.abort();
      reply.finishGenerating();
      if (this.#reply === reply) this.#reply = undefined;
      this.#settle(reply);
    }
  }

  async *#timed(reply: Reply, fragments: AsyncIterable<string>): AsyncGenerator<string> {
    for await (const fragment of fragments) {
      reply.hearFirstToken(this.#now());
      yield fragment;
    }
  }

  async *#recorded(reply: Reply, sentences: AsyncIterable<string>): AsyncGenerator<string> {
    for await (const sentence of sentences) {
      reply.addSentence(sentence, this.#now());
      yield sentence;
    }
  }

  #settle(reply: Reply): void {
    if (!reply.isSettled || !this.#unsettled.delete(reply)) return;
    this.#dependencies.onTurnFinished(reply.record());
  }
}
