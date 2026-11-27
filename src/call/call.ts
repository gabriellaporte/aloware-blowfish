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

// The speech-to-text timeline starts at the first audio packet we forward, so word
// timestamps convert to wall-clock time from that moment.
export class Call implements TranscriptListener {
  readonly #onCallerTurn: (turn: CallerTurn) => void;
  readonly #now: () => number;
  #audioStartedAt: number | undefined;
  #segments: string[] = [];
  #lastWordEndSeconds = 0;
  #turnCount = 0;

  constructor(onCallerTurn: (turn: CallerTurn) => void, now: () => number = Date.now) {
    this.#onCallerTurn = onCallerTurn;
    this.#now = now;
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
    if (this.#segments.length === 0 || this.#audioStartedAt === undefined) return;

    const lastWordEndedAt = this.#audioStartedAt + this.#lastWordEndSeconds * 1000;
    this.#turnCount += 1;
    const turn: CallerTurn = {
      index: this.#turnCount,
      text: this.#segments.join(' '),
      endedBy,
      transcriptLatencyMs: Math.round(this.#now() - lastWordEndedAt),
    };
    this.#segments = [];
    this.#onCallerTurn(turn);
  }
}
