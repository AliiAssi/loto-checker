/** Binomial coefficient C(n, k). Returns 0 when k < 0 or k > n. Exact for the small n used here. */
export function choose(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k)) {
    throw new RangeError(`choose() needs integers, got (${n}, ${k})`);
  }
  if (n < 0 || k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) {
    // result is C(n - kk + i, i) after each step, so the division is always exact.
    result = (result * (n - kk + i)) / i;
  }
  return result;
}

/** All k-element combinations of items, in lexicographic index order. */
export function* combinations<T>(items: readonly T[], k: number): Generator<T[]> {
  const n = items.length;
  if (k < 0 || k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield idx.map((i) => items[i] as T);
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i] = (idx[i] as number) + 1;
    for (let j = i + 1; j < k; j++) idx[j] = (idx[j - 1] as number) + 1;
  }
}
