import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CallJournal } from '../src/call/call-journal.ts';
import type { TurnRecord } from '../src/call/reply.ts';

function turn(index: number, total: number | undefined): TurnRecord {
  return { index, caller: 'Hi.', agent: 'Hello there.', endedBy: 'speech_final', stagesMs: { transcript: 300, total } };
}

describe('CallJournal', () => {
  it('writes one line per turn and a summary of each stage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'journal-'));
    const journal = new CallJournal(dir, 'CA123', { error: () => undefined });

    journal.record(turn(1, 1_200));
    journal.record(turn(2, 900));
    journal.record(turn(3, undefined));
    journal.close();

    await vi.waitFor(() => expect(readFileSync(join(dir, 'CA123.jsonl'), 'utf8').trim().split('\n')).toHaveLength(4));
    const lines = readFileSync(join(dir, 'CA123.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as object);
    expect(lines[0]).toEqual({ type: 'turn', ...turn(1, 1_200) });
    expect(lines[3]).toEqual({
      type: 'summary',
      turns: 3,
      ttsCharacters: 36,
      stagesMs: { transcript: { median: 300, p95: 300 }, total: { median: 900, p95: 1_200 } },
    });
  });
});
