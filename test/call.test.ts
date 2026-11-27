import { describe, expect, it } from 'vitest';
import { Call, type CallerTurn } from '../src/call/call.ts';

function callAt(clock: { now: number }) {
  const turns: CallerTurn[] = [];
  const call = new Call((turn) => turns.push(turn), () => clock.now);
  return { call, turns };
}

describe('Call', () => {
  it('joins every final segment heard before the end of speech into one turn', () => {
    const clock = { now: 10_000 };
    const { call, turns } = callAt(clock);
    call.receiveAudio();

    call.hearSegment('Uh, sorry.', 1.2);
    call.hearSegment('I wanted to ask about your hours.', 3.5);
    clock.now = 10_000 + 3_500 + 280;
    call.hearEndOfSpeech('speech_final');

    expect(turns).toEqual([
      { index: 1, text: 'Uh, sorry. I wanted to ask about your hours.', endedBy: 'speech_final', transcriptLatencyMs: 280 },
    ]);
  });

  it('starts an empty turn after each one ends', () => {
    const clock = { now: 0 };
    const { call, turns } = callAt(clock);
    call.receiveAudio();

    call.hearSegment('Hello?', 1);
    call.hearEndOfSpeech('speech_final');
    call.hearSegment('Is anyone there?', 4);
    call.hearEndOfSpeech('utterance_end');

    expect(turns.map(({ index, text }) => ({ index, text }))).toEqual([
      { index: 1, text: 'Hello?' },
      { index: 2, text: 'Is anyone there?' },
    ]);
  });

  it('ignores an end of speech when nothing was said', () => {
    const { call, turns } = callAt({ now: 0 });
    call.receiveAudio();

    call.hearSegment('', 0.5);
    call.hearEndOfSpeech('utterance_end');

    expect(turns).toEqual([]);
  });
});
