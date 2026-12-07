import assert from 'node:assert/strict';
import test from 'node:test';
import playTimeline from '../lib/replay/player.js';

function clock() {
  let time = 0;
  let id = 0;
  const pending = new Map();
  return {
    now: () => time,
    requestFrame: (callback) => {
      pending.set(++id, callback);
      return id;
    },
    cancelFrame: (frame) => pending.delete(frame),
    tick: (next) => {
      time = next;
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach((callback) => callback());
    },
    pending,
  };
}
const timeline = {
  durationMs: 5000,
  steps: [
    { start: 0, end: 1000 },
    { start: 1000, end: 5000 },
  ],
};

test('uses elapsed time, crosses step boundaries, and completes on the first eligible frame', async () => {
  const scheduler = clock();
  const renders = [];
  let destroyed = 0;
  const playback = playTimeline(
    timeline,
    { renderStep: (...args) => renders.push(args), destroy: () => destroyed++ },
    { ...scheduler, mode: 'smooth' },
  );
  scheduler.tick(500);
  assert.deepEqual(renders.at(-1), [timeline.steps[0], 0.5, 'smooth']);
  scheduler.tick(3000);
  assert.deepEqual(renders.at(-1), [timeline.steps[1], 0.5, 'smooth']);
  scheduler.tick(4999);
  assert.equal(destroyed, 0);
  scheduler.tick(5010);
  assert.deepEqual(await playback.finished, { status: 'completed' });
  assert.equal(destroyed, 1);
  assert.equal(scheduler.pending.size, 0);
});

test('cancellation is immediate and idempotent', async () => {
  const scheduler = clock();
  let destroyed = 0;
  const playback = playTimeline(
    timeline,
    { renderStep: () => {}, destroy: () => destroyed++ },
    { ...scheduler, mode: 'steps' },
  );
  playback.cancel();
  playback.cancel();
  scheduler.tick(6000);
  assert.deepEqual(await playback.finished, { status: 'cancelled' });
  assert.equal(destroyed, 1);
  assert.equal(scheduler.pending.size, 0);
});

test('a background-tab delay completes directly without accumulating timer drift', async () => {
  const scheduler = clock();
  let renders = 0;
  const playback = playTimeline(
    timeline,
    { renderStep: () => renders++, destroy: () => {} },
    { ...scheduler, mode: 'smooth' },
  );
  scheduler.tick(60000);
  assert.equal((await playback.finished).status, 'completed');
  assert.equal(renders, 1);
});

test('rendering errors restore the normal view and reject completion', async () => {
  const scheduler = clock();
  let destroyed = false;
  let renders = 0;
  const error = new Error('renderer failed');
  const playback = playTimeline(
    timeline,
    {
      renderStep: () => {
        if (renders++) throw error;
      },
      destroy: () => {
        destroyed = true;
      },
    },
    { ...scheduler, mode: 'smooth' },
  );
  const rejected = assert.rejects(playback.finished, error);
  scheduler.tick(100);
  await rejected;
  assert.equal(destroyed, true);
  assert.equal(scheduler.pending.size, 0);
});
