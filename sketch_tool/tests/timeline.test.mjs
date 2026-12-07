import assert from 'node:assert/strict';
import test from 'node:test';
import { diff } from 'jsondiffpatch';
import {
  buildTimeline,
  shapeTransitions,
  interpolateShape,
  shapeState,
} from '../lib/replay/timeline.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const point = (x, y = 20) => ({ x, y });
const params = (name, id = name, extra = {}) => ({
  name,
  id,
  width: 400,
  height: 200,
  ...extra,
});
function saved(states, redoStack = []) {
  return {
    ...clone(states.at(-1)),
    $__history: {
      undoStack: states
        .slice(1)
        .map((state, i) => diff(states[i], state))
        .filter(Boolean),
      redoStack,
    },
    $__toolbar: { activeItemID: 'select' },
  };
}

test('reconstructs mixed construction from its baseline without mutating saved state', () => {
  const baseline = { p: [point(5)], l: [], ref: [point(200)] };
  const states = [
    baseline,
    { ...baseline, p: [point(5), point(40)] },
    { ...baseline, p: [point(5), point(40)], l: [point(0), point(120)] },
    { ...baseline, p: [point(5), point(80)], l: [point(0), point(120)] },
    { ...baseline, p: [point(80)], l: [point(0), point(120)] },
  ];
  const data = saved(states);
  const before = clone(data);
  const timeline = buildTimeline(
    data,
    [params('point', 'p'), params('line-segment', 'l'), params('point', 'ref')],
    5000,
  );
  assert.equal(timeline.steps.length, 4);
  assert.deepEqual(timeline.steps[0].before, baseline);
  assert.deepEqual(timeline.steps.at(-1).after, states.at(-1));
  assert.equal(timeline.steps.at(-1).end, 5000);
  assert.deepEqual(data, before);
  assert.equal(
    timeline.steps
      .at(-1)
      .changes[0].transitions.find((t) => t.kind === 'remove').before.value.x,
    5,
  );
});

test('retains surviving shapes when deletion shifts array indices', () => {
  const transitions = shapeTransitions(
    'point',
    [point(10), point(30), point(60)],
    [point(30), point(60)],
  );
  assert.deepEqual(
    transitions.map((t) => t.kind),
    ['same', 'same', 'remove'],
  );
  assert.equal(transitions.at(-1).before.value.x, 10);
});

test('ignores redo and discarded branches', () => {
  const data = saved(
    [{ point: [] }, { point: [point(10)] }],
    [diff({ point: [point(10)] }, { point: [point(10), point(100)] })],
  );
  const timeline = buildTimeline(data, [params('point')], 1000);
  assert.equal(timeline.steps.length, 1);
  assert.deepEqual(timeline.steps[0].after.point, [point(10)]);
});

test('skips trailing shape markers', () => {
  const states = [
    { spline: [] },
    { spline: [[point(1), point(100)]] },
    { spline: [[point(1), point(100)], []] },
  ];
  const data = saved(states);
  const timeline = buildTimeline(data, [params('spline')], 5000);
  assert.equal(timeline.steps.length, 1);
  assert.equal(timeline.steps[0].end, 5000);
});

test('normalizes stroke distances and gives discrete events their fixed allowance', () => {
  const states = [
    { l: [], p: [] },
    { l: [point(0), point(100)], p: [] },
    { l: [point(0), point(100), point(0), point(300)], p: [] },
    { l: [point(0), point(100), point(0), point(300)], p: [point(50)] },
  ];
  const timeline = buildTimeline(
    saved(states),
    [params('line-segment', 'l'), params('point', 'p')],
    4240,
  );
  assert.deepEqual(
    timeline.steps.map((step) => Math.round(step.end - step.start)),
    [1000, 3000, 240],
  );
});

test('weights movement by displacement rather than the length of the moved stroke', () => {
  const states = [
    { l: [point(0), point(300)] },
    { l: [point(50), point(350)] },
  ];
  const timeline = buildTimeline(
    saved(states),
    [params('line-segment', 'l')],
    1000,
  );
  assert.equal(timeline.steps[0].weight, 50);
});

test('interpolates moves while holding tag edits until the boundary', () => {
  const transitions = shapeTransitions(
    'point',
    [{ ...point(10), tag: 'old' }],
    [{ ...point(110), tag: 'new' }],
  );
  const middle = interpolateShape('point', transitions[0], 0.5);
  assert.deepEqual(middle.value, { x: 60, y: 20, tag: 'old' });
  assert.equal(interpolateShape('point', transitions[0], 1).value.tag, 'new');
});

test('grows clicked curves from their previous endpoint', () => {
  for (const name of ['spline', 'polyline']) {
    const transition = shapeTransitions(
      name,
      [[point(0), point(40)]],
      [[point(0), point(40), point(140)]],
    )[0];
    assert.equal(transition.kind, 'grow');
    assert.equal(interpolateShape(name, transition, 0.5).value[2].x, 90);
  }
  const transition = shapeTransitions(
    'line-segment',
    [point(0)],
    [point(0), point(100)],
  )[0];
  assert.equal(transition.kind, 'grow');
  assert.equal(
    interpolateShape('line-segment', transition, 0.5).value[1].x,
    50,
  );
});

test('keeps finalization markers when rendering completed clicked shapes', () => {
  assert.deepEqual(
    shapeState('spline', { value: [point(1), point(2)], active: false }),
    [[point(1), point(2)], []],
  );
});

test('uses crossfades for incompatible geometry and discrete tag changes', () => {
  assert.equal(
    shapeTransitions(
      'freeform',
      [[point(0), point(10), point(20), point(30)]],
      [
        [
          point(5),
          point(15),
          point(25),
          point(35),
          point(45),
          point(55),
          point(65),
        ],
      ],
    )[0].kind,
    'replace',
  );
  assert.equal(
    shapeTransitions(
      'point',
      [{ ...point(1), tag: 'a' }],
      [{ ...point(1), tag: 'b' }],
    )[0].kind,
    'tag',
  );
});

test('weights curved paths, axis-spanning lines, and closed polygons', () => {
  for (const [name, value, extra] of [
    ['freeform', [[point(0), { x: 30, y: 100 }, { x: 60, y: 100 }, point(90)]]],
    ['spline', [[point(0), { x: 50, y: 100 }, point(100)]]],
    [
      'polyline',
      [[point(0), point(100), { x: 100, y: 100 }]],
      { closed: true },
    ],
    ['horizontal-line', [{ y: 50 }]],
    ['vertical-line', [{ x: 50 }]],
  ]) {
    const timeline = buildTimeline(
      saved([{ tool: [] }, { tool: value }]),
      [params(name, 'tool', extra)],
      5000,
    );
    assert.ok(timeline.steps[0].weight > 90, name);
  }
});

test('reports no replay when history is missing, empty, or purely bookkeeping', () => {
  assert.equal(
    buildTimeline({ point: [point(10)] }, [params('point')], 5000),
    null,
  );
  assert.equal(
    buildTimeline(saved([{ point: [] }]), [params('point')], 5000),
    null,
  );
  assert.equal(
    buildTimeline(
      saved([
        { spline: [[point(1), point(2)]] },
        { spline: [[point(1), point(2)], []] },
      ]),
      [params('spline')],
      5000,
    ),
    null,
  );
});
