import pLimit from 'p-limit';

export type LimitFunction = ReturnType<typeof pLimit>;

export interface ConcurrencyProgressInfo<T> {
  index: number;
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
  item: T;
  ok: boolean;
}

export interface ConcurrencyItemSuccess<T, R> {
  index: number;
  item: T;
  value: R;
}

export interface ConcurrencyItemError<T> {
  index: number;
  item: T;
  error: unknown;
}

export interface ConcurrencyResult<T, R> {
  results: Array<ConcurrencyItemSuccess<T, R>>;
  errors: Array<ConcurrencyItemError<T>>;
}

export function createLimiter(concurrency: number): LimitFunction {
  const clamped = Math.max(1, Math.floor(Number.isFinite(concurrency) ? concurrency : 1));
  return pLimit(clamped);
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (info: ConcurrencyProgressInfo<T>) => void,
): Promise<ConcurrencyResult<T, R>> {
  const limiter = createLimiter(concurrency);
  const total = items.length;
  const results: Array<ConcurrencyItemSuccess<T, R>> = [];
  const errors: Array<ConcurrencyItemError<T>> = [];

  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  const tasks = items.map((item, index) =>
    limiter(async () => {
      let ok = false;
      try {
        const value = await fn(item, index);
        results.push({ index, item, value });
        succeeded += 1;
        ok = true;
      } catch (error) {
        errors.push({ index, item, error });
        failed += 1;
      } finally {
        completed += 1;
        onProgress?.({
          index,
          completed,
          total,
          succeeded,
          failed,
          item,
          ok,
        });
      }
    }),
  );

  await Promise.all(tasks);

  results.sort((a, b) => a.index - b.index);
  errors.sort((a, b) => a.index - b.index);

  return { results, errors };
}
