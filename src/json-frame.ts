import type { RawData } from 'ws';
import { z } from 'zod';

const jsonText = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'Frame is not valid JSON' });
    return z.NEVER;
  }
});

export function parseJsonFrame<T>(frame: RawData, schema: z.ZodType<T>) {
  return jsonText.pipe(schema).safeParse(frameText(frame));
}

function frameText(frame: RawData): string {
  if (Array.isArray(frame)) return Buffer.concat(frame).toString();
  if (frame instanceof ArrayBuffer) return Buffer.from(frame).toString();
  return frame.toString();
}
