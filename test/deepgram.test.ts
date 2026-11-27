import { describe, expect, it, vi } from 'vitest';
import { deliverTurn } from '../src/speech/deepgram.ts';

function endOfTurn(transcript: string, wordEnds: number[], trigger: string) {
  return { type: 'TurnInfo' as const, event: 'EndOfTurn' as const, transcript, words: wordEnds.map((end) => ({ end })), trigger };
}

describe('deliverTurn', () => {
  it('hands over a finished turn with the end time of its last word and what ended it', () => {
    const listener = { hearTurn: vi.fn() };

    deliverTurn(endOfTurn('What are your hours?', [2.1, 2.6], 'model'), listener);

    expect(listener.hearTurn).toHaveBeenCalledWith('What are your hours?', 2.6, 'model');
  });

  it('ignores a turn that ended without words', () => {
    const listener = { hearTurn: vi.fn() };

    deliverTurn(endOfTurn('', [], 'timeout'), listener);

    expect(listener.hearTurn).not.toHaveBeenCalled();
  });
});
