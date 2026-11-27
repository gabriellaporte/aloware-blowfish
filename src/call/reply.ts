import type { ChatMessage } from '../agent/openai.ts';
import type { CallerTurn, EndOfSpeech } from './call.ts';

const MULAW_BYTES_PER_MS = 8;

export interface StageTimings {
  transcript: number;
  model?: number;
  sentence?: number;
  voice?: number;
  playback?: number;
  total?: number;
}

export interface TurnRecord {
  index: number;
  caller: string;
  agent: string;
  endedBy: EndOfSpeech;
  stagesMs: StageTimings;
}

// One answer to one caller turn, timed from the caller's last word until they hear the agent.
// The stages run one after another, so they add up to the total.
export class Reply {
  readonly controller = new AbortController();
  readonly question: ChatMessage;
  readonly answer: ChatMessage = { role: 'assistant', content: '' };
  readonly #turn: CallerTurn;
  readonly #lastWordEndedAt: number;
  readonly #startedAt: number;
  #firstTokenAt: number | undefined;
  #firstSentenceAt: number | undefined;
  #firstAudioAt: number | undefined;
  #firstAudioDurationMs = 0;
  #heardAt: number | undefined;
  #generated = false;

  constructor(turn: CallerTurn, question: string, lastWordEndedAt: number, startedAt: number) {
    this.#turn = turn;
    this.question = { role: 'user', content: question };
    this.#lastWordEndedAt = lastWordEndedAt;
    this.#startedAt = startedAt;
  }

  get playbackMark(): string {
    return `turn-${this.#turn.index}`;
  }

  get isSpeaking(): boolean {
    return this.#firstAudioAt !== undefined;
  }

  // A reply that reached the caller is finished once Twilio confirms playback.
  get isSettled(): boolean {
    return this.#generated && (this.#heardAt !== undefined || !this.isSpeaking);
  }

  hearFirstToken(now: number): void {
    this.#firstTokenAt ??= now;
  }

  addSentence(sentence: string, now: number): void {
    this.#firstSentenceAt ??= now;
    this.answer.content = this.answer.content ? `${this.answer.content} ${sentence}` : sentence;
  }

  startSpeaking(firstAudio: Buffer, now: number): void {
    this.#firstAudioAt = now;
    this.#firstAudioDurationMs = firstAudio.length / MULAW_BYTES_PER_MS;
  }

  // Twilio returns the mark once the first audio chunk has finished playing,
  // so the caller started hearing it one chunk earlier. Audio still queued ahead of
  // this reply, such as a greeting the caller talked over, counts as playback too.
  hearPlayback(now: number): void {
    this.#heardAt = now - this.#firstAudioDurationMs;
  }

  finishGenerating(): void {
    this.#generated = true;
  }

  record(): TurnRecord {
    return {
      index: this.#turn.index,
      caller: this.question.content,
      agent: this.answer.content,
      endedBy: this.#turn.endedBy,
      stagesMs: {
        transcript: this.#turn.transcriptLatencyMs,
        model: elapsed(this.#startedAt, this.#firstTokenAt),
        sentence: elapsed(this.#firstTokenAt, this.#firstSentenceAt),
        voice: elapsed(this.#firstSentenceAt, this.#firstAudioAt),
        playback: elapsed(this.#firstAudioAt, this.#heardAt),
        total: elapsed(this.#lastWordEndedAt, this.#heardAt),
      },
    };
  }
}

function elapsed(from: number | undefined, to: number | undefined): number | undefined {
  return from === undefined || to === undefined ? undefined : Math.round(to - from);
}
