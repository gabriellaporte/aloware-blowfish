import type { FastifyBaseLogger } from 'fastify';
import { createWriteStream, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { percentile } from '../metrics/percentile.ts';
import type { StageTimings, TurnRecord } from './reply.ts';

const STAGES = ['transcript', 'model', 'sentence', 'voice', 'playback', 'total'] as const satisfies (keyof StageTimings)[];

type Spread = { median: number; p95: number };

export interface CallSummary {
  turns: number;
  ttsCharacters: number;
  stagesMs: Partial<Record<keyof StageTimings, Spread>>;
}

// One JSON line per turn, then a summary line, in calls/<CallSid>.jsonl.
export class CallJournal {
  readonly #file: WriteStream;
  readonly #turns: TurnRecord[] = [];

  // A journal that cannot be written is logged and dropped; it must never take the call down.
  constructor(dir: string, callSid: string, log: Pick<FastifyBaseLogger, 'error'>) {
    this.#file = createWriteStream(join(dir, `${callSid}.jsonl`), { flags: 'a' });
    this.#file.on('error', (error) => log.error({ err: error }, 'Call journal failed'));
  }

  record(turn: TurnRecord): void {
    this.#turns.push(turn);
    this.#write({ type: 'turn', ...turn });
  }

  summary(): CallSummary {
    const stagesMs: CallSummary['stagesMs'] = {};
    for (const stage of STAGES) {
      const values = this.#turns.flatMap((turn) => turn.stagesMs[stage] ?? []);
      if (values.length > 0) stagesMs[stage] = { median: percentile(values, 50), p95: percentile(values, 95) };
    }
    const ttsCharacters = this.#turns.reduce((sum, turn) => sum + turn.agent.length, 0);
    return { turns: this.#turns.length, ttsCharacters, stagesMs };
  }

  close(): void {
    this.#write({ type: 'summary', ...this.summary() });
    this.#file.end();
  }

  #write(line: object): void {
    if (!this.#file.writable) return;
    this.#file.write(`${JSON.stringify(line)}\n`);
  }
}
