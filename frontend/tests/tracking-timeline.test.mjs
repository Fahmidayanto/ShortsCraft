import assert from 'node:assert/strict';
import {
  activeTrackingFaces,
  nearestTrackingSample,
  stableTrackingSample,
  updateTrackingLock,
} from '../src/lib/tracking.js';

const samples = [
  { sequence: 1, source_time: 4.0 },
  { sequence: 2, source_time: 4.2 },
  { sequence: 3, source_time: 4.4 },
];

assert.equal(nearestTrackingSample(samples, 4.17)?.sequence, 2);
assert.equal(nearestTrackingSample(samples, 8), null);
assert.equal(nearestTrackingSample([], 4), null);

const detected = { sequence: 4, source_time: 5.0, faces: [{ id: 1 }] };
const empty = { sequence: 5, source_time: 5.4, faces: [] };
assert.equal(stableTrackingSample([empty], detected, 5.7)?.sequence, 4);
assert.equal(stableTrackingSample([empty], detected, 6.3)?.sequence, 5);
assert.equal(stableTrackingSample([detected], null, 5.8)?.sequence, 4);

let lock = updateTrackingLock(null, detected);
assert.equal(lock.tracking?.sequence, 4);
lock = updateTrackingLock(lock, empty);
assert.equal(lock.tracking?.sequence, 4);
lock = updateTrackingLock(lock, empty);
assert.equal(lock.tracking?.sequence, 4);
lock = updateTrackingLock(lock, empty);
assert.equal(lock.tracking, null);

const mixedFaces = {
  faces: [
    { id: 16, active: false },
    { id: 23, active: true },
    { id: 24, active: false },
  ],
};
assert.deepEqual(activeTrackingFaces(mixedFaces), [{ id: 23, active: true }]);
assert.deepEqual(activeTrackingFaces(null), []);
