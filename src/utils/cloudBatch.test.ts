import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BatchCommitPartialError,
  DEFAULT_BATCH_CHUNK_SIZE,
  LARGE_BATCH_CHUNK_SIZE,
  commitBatchesWithTimeout,
  pickBatchChunkSize,
  withTimeout,
} from './cloudBatch';

test('pickBatchChunkSize uses smaller chunks for responsive progress on typical files', () => {
  assert.equal(pickBatchChunkSize(42), DEFAULT_BATCH_CHUNK_SIZE);
  assert.equal(pickBatchChunkSize(200), DEFAULT_BATCH_CHUNK_SIZE);
  assert.equal(pickBatchChunkSize(201), LARGE_BATCH_CHUNK_SIZE);
});

test('withTimeout resolves before deadline and rejects cleanly after deadline', async () => {
  const fast = await withTimeout(Promise.resolve('ok'), 200);
  assert.equal(fast, 'ok');

  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 30, 'Timed out waiting for server'),
    /Timed out waiting for server/,
  );
});

test('commitBatchesWithTimeout splits 42 items and reports incremental progress', async () => {
  const items = Array.from({ length: 42 }, (_, idx) => idx + 1);
  const sizes: number[] = [];
  const progress: Array<[number, number]> = [];

  const committed = await commitBatchesWithTimeout({
    items,
    chunkSize: 25,
    timeoutMs: 200,
    commitChunk: async (chunk) => {
      sizes.push(chunk.length);
    },
    onProgress: (done, total) => progress.push([done, total]),
  });

  assert.equal(committed, 42);
  assert.deepEqual(sizes, [25, 17]);
  assert.deepEqual(progress, [
    [25, 42],
    [42, 42],
  ]);
});

test('commitBatchesWithTimeout surfaces remaining uncommitted items when a chunk hangs', async () => {
  const items = Array.from({ length: 42 }, (_, idx) => idx + 1);
  let calls = 0;

  await assert.rejects(
    () =>
      commitBatchesWithTimeout({
        items,
        chunkSize: 25,
        timeoutMs: 30,
        commitChunk: async () => {
          calls += 1;
          if (calls === 2) {
            await new Promise(() => {}); // simulates stalled Firestore WebChannel
          }
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof BatchCommitPartialError);
      assert.equal(err.timedOut, true);
      assert.equal(err.committedCount, 25);
      assert.equal(err.remainingItems.length, 17);
      assert.equal(err.remainingItems[0], 26);
      assert.equal(err.remainingItems[16], 42);
      return true;
    },
  );
});

test('commitBatchesWithTimeout surfaces non-timeout errors with remaining items intact', async () => {
  const items = ['a', 'b', 'c', 'd'];

  await assert.rejects(
    () =>
      commitBatchesWithTimeout({
        items,
        chunkSize: 2,
        timeoutMs: 200,
        commitChunk: async (chunk) => {
          if (chunk[0] === 'c') {
            throw new Error('permission-denied');
          }
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof BatchCommitPartialError);
      assert.equal(err.timedOut, false);
      assert.equal(err.committedCount, 2);
      assert.deepEqual(err.remainingItems, ['c', 'd']);
      assert.match(err.message, /permission-denied/);
      return true;
    },
  );
});
