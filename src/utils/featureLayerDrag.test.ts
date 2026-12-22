import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFeatureLayerDragPayload, serializeFeatureLayerDragPayload } from './featureLayerDrag';

test('serializes a safe, de-duplicated feature drag payload', () => {
  const serialized = serializeFeatureLayerDragPayload({
    locationIds: ['loc-1', 'loc-1', ''],
    vectorIds: ['shape-1'],
    label: 'Selected items',
  });
  assert.deepEqual(parseFeatureLayerDragPayload(serialized), {
    locationIds: ['loc-1'],
    vectorIds: ['shape-1'],
    label: 'Selected items',
  });
});

test('rejects unusable feature drag payloads', () => {
  assert.equal(parseFeatureLayerDragPayload('{oops'), null);
  assert.equal(parseFeatureLayerDragPayload('{"locationIds":[]}'), null);
});
