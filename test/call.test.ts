import { describe, expect, it, vi } from 'vitest';
import { Call, type CallerTurn } from '../src/call/call.ts';
import { FakeBrain, fakeVoice, greeting, silentLog } from './support.ts';

function callAt(clock: { now: number }) {
  const turns: CallerTurn[] = [];
  const played: string[] = [];
  const brain = new FakeBrain();
  const call = new Call(
    { brain, voice: fakeVoice, play: (audio) => played.push(audio.toString()), onCallerTurn: (turn) => turns.push(turn), log: silentLog },
    () => clock.now,
  );
  return { call, turns, played, brain };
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
    const { call, turns } = callAt({ now: 0 });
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

  it('greets the caller and speaks the reply to each turn', async () => {
    const { call, played, brain } = callAt({ now: 0 });
    call.greet(greeting);
    call.receiveAudio();

    call.hearSegment('What are your hours?', 2);
    call.hearEndOfSpeech('speech_final');

    await vi.waitFor(() => expect(played).toEqual(['greeting audio', 'Reply 1.']));
    expect(brain.histories[0]).toEqual([
      { role: 'assistant', content: greeting.text },
      { role: 'user', content: 'What are your hours?' },
    ]);
  });

  it('gives the brain everything said so far on the next turn', async () => {
    const { call, played, brain } = callAt({ now: 0 });
    call.greet(greeting);
    call.receiveAudio();

    call.hearSegment('What are your hours?', 2);
    call.hearEndOfSpeech('speech_final');
    await vi.waitFor(() => expect(played).toHaveLength(2));
    call.hearSegment('And on Saturday?', 6);
    call.hearEndOfSpeech('speech_final');
    await vi.waitFor(() => expect(played).toHaveLength(3));

    expect(brain.histories[1]).toEqual([
      { role: 'assistant', content: greeting.text },
      { role: 'user', content: 'What are your hours?' },
      { role: 'assistant', content: 'Reply 1.' },
      { role: 'user', content: 'And on Saturday?' },
    ]);
  });

  it('does not reply to words Deepgram flushes after the hang-up', async () => {
    const { call, played, brain } = callAt({ now: 0 });
    call.receiveAudio();

    call.hangUp();
    call.hearSegment('Thanks, bye.', 1);
    call.hearEndOfSpeech('speech_final');

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(brain.histories).toEqual([]);
    expect(played).toEqual([]);
  });
});
