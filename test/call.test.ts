import { describe, expect, it, vi } from 'vitest';
import { Call, type CallDependencies, type CallerTurn } from '../src/call/call.ts';
import type { TurnRecord } from '../src/call/reply.ts';
import { FakeBrain, fakeVoice, greeting, silentLog } from './support.ts';

const ONE_HUNDRED_MS_OF_AUDIO = 800;

function callAt(clock: { now: number }, overrides: Partial<CallDependencies> = {}) {
  const turns: CallerTurn[] = [];
  const played: string[] = [];
  const marks: string[] = [];
  const records: TurnRecord[] = [];
  const brain = new FakeBrain();
  const call = new Call(
    {
      brain,
      voice: fakeVoice,
      play: (audio) => played.push(audio.toString()),
      markPlayback: (name) => marks.push(name),
      onCallerTurn: (turn) => turns.push(turn),
      onTurnFinished: (record) => records.push(record),
      log: silentLog,
      ...overrides,
    },
    () => clock.now,
  );
  return { call, turns, played, marks, records, brain };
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

  it('times every stage from the last word until the caller hears the reply', async () => {
    const clock = { now: 0 };
    const { call, records, marks } = callAt(clock, {
      brain: {
        async *reply() {
          clock.now += 400;
          yield await Promise.resolve('We open');
          clock.now += 100;
          yield ' at nine.';
        },
      },
      voice: {
        async *speak(sentences) {
          for await (const sentence of sentences) {
            clock.now += 200;
            yield Buffer.alloc(ONE_HUNDRED_MS_OF_AUDIO, sentence);
          }
        },
      },
    });
    call.receiveAudio();
    call.hearSegment('When do you open?', 2);
    clock.now = 2_000 + 280;
    call.hearEndOfSpeech('speech_final');
    await vi.waitFor(() => expect(marks).toEqual(['turn-1']));

    clock.now += 100 + 150;
    call.hearPlayback('turn-1');

    expect(records).toEqual([
      {
        index: 1,
        caller: 'When do you open?',
        agent: 'We open at nine.',
        endedBy: 'speech_final',
        stagesMs: { transcript: 280, model: 400, sentence: 100, voice: 200, playback: 150, total: 1_130 },
      },
    ]);
  });

  it('records a reply Twilio never confirmed when the caller hangs up', async () => {
    const { call, records, marks } = callAt({ now: 0 });
    call.receiveAudio();

    call.hearSegment('Hi.', 1);
    call.hearEndOfSpeech('speech_final');
    await vi.waitFor(() => expect(marks).toHaveLength(1));
    call.hangUp();

    expect(records.map(({ agent, stagesMs }) => ({ agent, total: stagesMs.total }))).toEqual([{ agent: 'Reply 1.', total: undefined }]);
  });
});
