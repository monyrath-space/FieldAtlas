import test from 'node:test';
import assert from 'node:assert/strict';
import { canReplayOfflineOp, mergePendingOfflineOps, type OfflineQueueOp } from '../lib/offlineCache';
import type { LocationRecord } from '../types/atlas';

const location = (id: string, mapId: string) => ({ id, mapId }) as LocationRecord;
const common = { id: 'op', createdAt: '2026-12-22T00:00:00Z' };

test('offline replay rejects ambiguous clear-all and mixed-project operations', () => {
  const clear: OfflineQueueOp = { ...common, type: 'clear_all_locations' };
  assert.equal(canReplayOfflineOp(clear), false);
  assert.equal(canReplayOfflineOp({ ...common, type: 'upsert_location', location: location('a', 'p1'), isCreate: false }), true);
  assert.equal(canReplayOfflineOp({ ...common, type: 'upsert_location', location: location('a', ''), isCreate: false }), false);
  assert.equal(canReplayOfflineOp({ ...common, type: 'batch_create_locations', locations: [] }), false);
  assert.equal(canReplayOfflineOp({ ...common, type: 'batch_create_locations', locations: [location('a', 'p1'), location('b', 'p2')] }), false);
  assert.equal(canReplayOfflineOp({ ...common, type: 'batch_create_locations', locations: [location('a', 'p1'), location('b', 'p1')] }), true);
});

test('sync preserves failed operations and edits queued during the sync', () => {
  const first: OfflineQueueOp = { ...common, id: 'first', type: 'clear_all_locations' };
  const second: OfflineQueueOp = { ...common, id: 'second', type: 'upsert_location', location: location('b', 'p1'), isCreate: false };
  const later: OfflineQueueOp = { ...common, id: 'later', type: 'upsert_location', location: location('c', 'p2'), isCreate: true };
  assert.deepEqual(mergePendingOfflineOps([first, second], [first], [first, second, later]), [first, later]);
  assert.deepEqual(mergePendingOfflineOps([first], [], [later]), [later]);
});
