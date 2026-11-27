// Nearest-rank percentile: the smallest value that at least p% of the samples do not exceed.
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) throw new Error('Cannot take a percentile of no values');
  if (p <= 0 || p > 100) throw new Error(`Percentile must be in (0, 100], got ${p}`);

  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.ceil((p / 100) * sorted.length) - 1];
  if (value === undefined) throw new Error(`No value at percentile ${p}`);
  return value;
}
