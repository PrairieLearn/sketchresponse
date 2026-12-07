import { unpatch } from 'jsondiffpatch';
import deepCopy from '../util/deep-copy.js';
import fitCurve from '../plugins/freeform/fitcurve.js';

const DISCRETE_WEIGHT = 24;
const NESTED_TOOLS = new Set(['freeform', 'spline', 'polyline']);

function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return (
    Array.isArray(a) === Array.isArray(b) &&
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]))
  );
}

export function splitShapes(name, state = []) {
  if (name === 'line-segment') {
    const shapes = [];
    for (let index = 0; index < state.length; index += 2) {
      shapes.push({ value: state.slice(index, index + 2), index });
    }
    return shapes;
  }
  return state.flatMap((value, index) =>
    Array.isArray(value) && !value.length
      ? []
      : [{ value, index, active: index === state.length - 1 }],
  );
}

export function shapeState(name, shape) {
  if (name === 'line-segment') return deepCopy(shape.value);
  const state = [deepCopy(shape.value)];
  if ((name === 'spline' || name === 'polyline') && !shape.active)
    state.push([]);
  return state;
}

function points(value) {
  return Array.isArray(value) ? value : [value];
}

function geometry(value) {
  return points(value).map(({ x, y }) => ({ x, y }));
}

function compatible(a, b) {
  const from = geometry(a);
  const to = geometry(b);
  return (
    from.length === to.length &&
    from.every((point, i) =>
      equal(
        Object.keys(point).filter((k) => point[k] !== undefined),
        Object.keys(to[i]).filter((k) => to[i][k] !== undefined),
      ),
    )
  );
}

function isExtension(a, b) {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length < b.length &&
    a.every((point, i) => equal(point, b[i]))
  );
}

// Match unchanged shapes first so deleting an earlier array entry does not
// accidentally animate every subsequent shape into its neighbour.
export function shapeTransitions(name, before, after) {
  const from = splitShapes(name, before);
  const to = splitShapes(name, after);
  const unused = new Set(from);
  const matches = new Map();
  for (const next of to) {
    const previous = from.find(
      (item) => unused.has(item) && equal(item.value, next.value),
    );
    if (previous) {
      unused.delete(previous);
      matches.set(next, { kind: 'same', before: previous, after: next });
    }
  }
  const unmatched = to.filter((item) => !matches.has(item));
  const pairEdits = unused.size === unmatched.length;
  for (const next of unmatched) {
    const previous = [...unused].find(
      (item) =>
        item.index === next.index &&
        (pairEdits || isExtension(item.value, next.value)),
    );
    let kind = 'add';
    if (previous) {
      unused.delete(previous);
      if (equal(geometry(previous.value), geometry(next.value))) kind = 'tag';
      else if (isExtension(previous.value, next.value)) kind = 'grow';
      else if (compatible(previous.value, next.value)) kind = 'move';
      else kind = 'replace';
    }
    matches.set(next, { kind, before: previous, after: next });
  }
  return [
    ...to.map((item) => matches.get(item)),
    ...[...unused].map((item) => ({ kind: 'remove', before: item })),
  ];
}

function distance(a, b) {
  return Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0));
}

function curveLength(curve) {
  let length = 0;
  for (let i = 0; i + 3 < curve.length; i += 3) {
    let previous = curve[i];
    for (let j = 1; j <= 24; j++) {
      const t = j / 24;
      const u = 1 - t;
      const next = {};
      for (const axis of ['x', 'y']) {
        next[axis] =
          u ** 3 * curve[i][axis] +
          3 * u ** 2 * t * curve[i + 1][axis] +
          3 * u * t ** 2 * curve[i + 2][axis] +
          t ** 3 * curve[i + 3][axis];
      }
      length += distance(previous, next);
      previous = next;
    }
  }
  return length;
}

function shapeLength(params, value) {
  if (params.name === 'horizontal-line') return params.width;
  if (params.name === 'vertical-line') return params.height;
  if (!Array.isArray(value) || value.length < 2) return 0;
  if (params.name === 'freeform') return curveLength(value);
  if (params.name === 'spline') return curveLength(fitCurve(value, 0));
  let length = value
    .slice(1)
    .reduce((sum, point, i) => sum + distance(value[i], point), 0);
  if (params.name === 'polyline' && params.closed)
    length += distance(value[0], value[value.length - 1]);
  return length;
}

function transitionWeight(params, transition) {
  const { kind, before, after } = transition;
  if (kind === 'same') return 0;
  if (kind === 'add')
    return Math.max(DISCRETE_WEIGHT, shapeLength(params, after.value));
  if (kind === 'grow')
    return Math.max(
      DISCRETE_WEIGHT,
      shapeLength(params, after.value) - shapeLength(params, before.value),
    );
  if (kind === 'move') {
    const from = points(before.value);
    return Math.max(
      DISCRETE_WEIGHT,
      ...points(after.value).map((point, i) => distance(from[i], point)),
    );
  }
  return DISCRETE_WEIGHT;
}

export function interpolateShape(name, transition, progress) {
  const { before, after, kind } = transition;
  if (progress <= 0) return before;
  if (progress >= 1) return after;
  const from = points(before.value);
  const values = points(after.value).map((point, i) => {
    const previous = from[i] || from[from.length - 1];
    const value = { ...point, tag: previous.tag };
    for (const axis of ['x', 'y']) {
      if (point[axis] !== undefined)
        value[axis] =
          previous[axis] + (point[axis] - previous[axis]) * progress;
    }
    return value;
  });
  return {
    ...after,
    active: kind === 'grow' ? after.active : before.active,
    value:
      NESTED_TOOLS.has(name) || name === 'line-segment' ? values : values[0],
  };
}

export function buildTimeline(data, plugins, durationMs) {
  const stack = data.$__history?.undoStack;
  if (!Array.isArray(stack) || !stack.length) return null;
  let state = deepCopy(data);
  delete state.$__history;
  delete state.$__toolbar;
  const states = [deepCopy(state)];
  for (let i = stack.length - 1; i >= 0; i--) {
    state = unpatch(state, deepCopy(stack[i]));
    states.push(deepCopy(state));
  }
  states.reverse();
  const steps = [];
  let totalWeight = 0;
  for (let i = 1; i < states.length; i++) {
    const changes = plugins.map((params) => ({
      id: params.id,
      transitions: shapeTransitions(
        params.name,
        states[i - 1][params.id],
        states[i][params.id],
      ),
    }));
    const weight = changes.reduce(
      (sum, change, j) =>
        sum +
        change.transitions.reduce(
          (subtotal, transition) =>
            subtotal + transitionWeight(plugins[j], transition),
          0,
        ),
      0,
    );
    if (!weight) continue;
    steps.push({ before: states[i - 1], after: states[i], changes, weight });
    totalWeight += weight;
  }
  if (!steps.length) return null;
  let elapsed = 0;
  for (const step of steps) {
    step.start = elapsed;
    elapsed += (step.weight / totalWeight) * durationMs;
    step.end = elapsed;
  }
  steps[steps.length - 1].end = durationMs;
  return { steps, durationMs };
}
