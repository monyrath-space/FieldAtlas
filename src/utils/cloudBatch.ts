export const DEFAULT_BATCH_CHUNK_SIZE = 25;
export const LARGE_BATCH_CHUNK_SIZE = 50;
export const DEFAULT_BATCH_TIMEOUT_MS = 20_000;

export class BatchCommitPartialError<T = unknown> extends Error {
  readonly committedCount: number;
  readonly remainingItems: T[];
  readonly timedOut: boolean;

  constructor(
    message: string,
    committedCount: number,
    remainingItems: T[],
    timedOut: boolean,
    cause?: unknown,
  ) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'BatchCommitPartialError';
    this.committedCount = committedCount;
    this.remainingItems = remainingItems;
    this.timedOut = timedOut;
  }
}

export function pickBatchChunkSize(totalItems: number): number {
  if (totalItems > 200) return LARGE_BATCH_CHUNK_SIZE;
  return DEFAULT_BATCH_CHUNK_SIZE;
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = 'Cloud save timed out.',
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(timeoutMessage));
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function commitBatchesWithTimeout<T>(options: {
  items: T[];
  chunkSize?: number;
  timeoutMs?: number;
  commitChunk: (chunk: T[]) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
}): Promise<number> {
  const { items, commitChunk, onProgress } = options;
  const total = items.length;
  if (total === 0) return 0;

  const chunkSize = Math.max(1, Math.round(options.chunkSize ?? pickBatchChunkSize(total)));
  const timeoutMs = options.timeoutMs ?? DEFAULT_BATCH_TIMEOUT_MS;
  let committed = 0;

  for (let i = 0; i < total; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    try {
      await withTimeout(
        commitChunk(chunk),
        timeoutMs,
        `Cloud save timed out after ${Math.round(timeoutMs / 1000)}s.`,
      );
      committed += chunk.length;
      onProgress?.(committed, total);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const timedOut = /timed out/i.test(msg);
      throw new BatchCommitPartialError<T>(
        msg,
        committed,
        items.slice(committed),
        timedOut,
        err,
      );
    }
  }

  return committed;
}
