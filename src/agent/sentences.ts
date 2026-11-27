const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

// The last segment may still be growing, so it waits for more text or the end of the stream.
export async function* sentencesOf(fragments: AsyncIterable<string>): AsyncGenerator<string> {
  let pending = '';
  for await (const fragment of fragments) {
    pending += fragment;
    const segments = Array.from(segmenter.segment(pending), ({ segment }) => segment);
    pending = segments.pop() ?? '';
    for (const sentence of segments) yield sentence.trim();
  }
  if (pending.trim()) yield pending.trim();
}
