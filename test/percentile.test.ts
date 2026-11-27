import { describe, expect, it } from 'vitest';
import { percentile } from '../src/metrics/percentile.ts';

describe('percentile', () => {
  const latencies = [300, 100, 200, 500, 400, 600, 700, 800, 900, 1000];

  it('takes the median', () => {
    expect(percentile(latencies, 50)).toBe(500);
  });

  it('takes the p95 from the slow tail', () => {
    expect(percentile(latencies, 95)).toBe(1000);
  });

  it('refuses an empty sample', () => {
    expect(() => percentile([], 50)).toThrow();
  });

  it('refuses a percentile outside (0, 100]', () => {
    expect(() => percentile(latencies, 950)).toThrow();
  });
});
