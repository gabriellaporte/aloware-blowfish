import { describe, expect, it, vi } from 'vitest';
import { deliverTurn } from '../src/speech/deepgram.ts';

type Event = 'Update' | 'StartOfTurn' | 'EagerEndOfTurn' | 'TurnResumed' | 'EndOfTurn';

function turnInfo(event: Event, transcript: string, wordEnds: number[], trigger?: string) {
  return { type: 'TurnInfo' as const, event, transcript, words: wordEnds.map((end) => ({ end })), trigger };
}

describe('deliverTurn', () => {
  it('hands over a finished turn with the end time of its last word', () => {
    const listener = { hearTurn: vi.fn() };

    deliverTurn(turnInfo('EndOfTurn', 'What are your hours?', [2.1, 2.6], 'model'), listener);

    expect(listener.hearTurn).toHaveBeenCalledWith('What are your hours?', 2.6, 'model');
  });

  it('ignores a turn still in progress', () => {
    const listener = { hearTurn: vi.fn() };

    for (const event of ['Update', 'StartOfTurn', 'EagerEndOfTurn', 'TurnResumed'] as const) {
      deliverTurn(turnInfo(event, 'What are', [2.1]), listener);
    }

    expect(listener.hearTurn).not.toHaveBeenCalled();
  });

  it('ignores a turn that ended without words', () => {
    const listener = { hearTurn: vi.fn() };

    deliverTurn(turnInfo('EndOfTurn', '', [], 'timeout'), listener);

    expect(listener.hearTurn).not.toHaveBeenCalled();
  });
});
