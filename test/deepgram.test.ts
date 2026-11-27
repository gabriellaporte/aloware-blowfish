import { describe, expect, it, vi } from 'vitest';
import { deliverTranscript } from '../src/speech/deepgram.ts';

function listener() {
  return { hearSegment: vi.fn(), hearEndOfSpeech: vi.fn() };
}

function results(transcript: string, flags: { is_final: boolean; speech_final: boolean }, wordEnds: number[] = []) {
  return {
    type: 'Results' as const,
    ...flags,
    channel: { alternatives: [{ transcript, words: wordEnds.map((end) => ({ end })) }] },
  };
}

describe('deliverTranscript', () => {
  it('ignores interim guesses', () => {
    const target = listener();

    deliverTranscript(results('I wanted to', { is_final: false, speech_final: false }, [0.9]), target);

    expect(target.hearSegment).not.toHaveBeenCalled();
    expect(target.hearEndOfSpeech).not.toHaveBeenCalled();
  });

  it('passes a final segment with the end time of its last word', () => {
    const target = listener();

    deliverTranscript(results('Uh, sorry.', { is_final: true, speech_final: false }, [0.4, 1.2]), target);

    expect(target.hearSegment).toHaveBeenCalledWith('Uh, sorry.', 1.2);
    expect(target.hearEndOfSpeech).not.toHaveBeenCalled();
  });

  it('ends the turn after the segment when Deepgram detects the end of speech', () => {
    const target = listener();

    deliverTranscript(results('What are your hours?', { is_final: true, speech_final: true }, [2.1, 2.6]), target);

    expect(target.hearSegment).toHaveBeenCalledWith('What are your hours?', 2.6);
    expect(target.hearEndOfSpeech).toHaveBeenCalledWith('speech_final');
  });

  it('ends the turn on an utterance end message', () => {
    const target = listener();

    deliverTranscript({ type: 'UtteranceEnd' }, target);

    expect(target.hearEndOfSpeech).toHaveBeenCalledWith('utterance_end');
  });
});
