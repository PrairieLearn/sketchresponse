import { expect, test } from '@playwright/test';
import { diff } from 'jsondiffpatch';

const point = (x, y = 60) => ({ x, y });
const copy = (value) => JSON.parse(JSON.stringify(value));
const tools = [
  { name: 'point', id: 'point', tag: {} },
  {
    name: 'line-segment',
    id: 'line',
    dashStyle: 'dashed',
    arrowHead: { length: 10, base: 6 },
  },
  {
    name: 'polyline',
    id: 'polygon',
    closed: true,
    fillColor: 'lightblue',
    dashStyle: 'dotted',
  },
  { name: 'spline', id: 'spline' },
  { name: 'freeform', id: 'freeform' },
  { name: 'horizontal-line', id: 'horizontal' },
  { name: 'vertical-line', id: 'vertical' },
  {
    name: 'stamp',
    id: 'stamp',
    src: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="40" height="40"%3E%3Crect width="40" height="40" fill="orange"/%3E%3C/svg%3E',
  },
];
const drawn = {
  point: [point(100)],
  line: [point(30), point(250, 160)],
  polygon: [[point(50), point(300), point(250, 180)], []],
  spline: [[point(30), point(130, 180), point(300)], []],
  freeform: [[point(30), point(100, 180), point(200, 180), point(300)]],
  horizontal: [{ y: 100 }],
  vertical: [{ x: 180 }],
  stamp: [point(180, 120)],
};

function fixture(states, plugins = tools) {
  return {
    config: { width: 400, height: 240, readonly: true, plugins },
    data: {
      ...copy(states.at(-1)),
      $__history: {
        undoStack: states
          .slice(1)
          .map((state, i) => diff(states[i], state))
          .filter(Boolean),
        redoStack: [],
      },
    },
  };
}

async function mount(page, saved, initial = false) {
  await page.evaluate(
    async ({ saved, initial }) => {
      const el = document.createElement('div');
      el.className = 'si-container';
      document.body.append(el);
      const config = { ...saved.config };
      if (initial) config.initialstate = saved.data;
      const sketch = new window.sketchresponse.default(
        el,
        'test-replay',
        config,
      );
      window.testSketch = sketch;
      await new Promise((resolve) => sketch.messageBus.once('ready', resolve));
      if (!initial) sketch.setState(JSON.stringify({ data: saved.data }));
    },
    { saved, initial },
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

test.beforeEach(async ({ page }) => {
  // The demo's optional CDN styling/math are not dependencies of playback.
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#replay-start')).toBeEnabled();
});

for (const tool of tools) {
  test(`smooth playback renders ${tool.name} and restores exact saved state`, async ({
    page,
  }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await mount(
      page,
      fixture([{ [tool.id]: [] }, { [tool.id]: drawn[tool.id] }], [tool]),
    );
    await page.clock.install();
    await page.evaluate(() => {
      window.savedBeforeReplay = window.testSketch.getState();
      window.svgBeforeReplay = window.testSketch.app.svg.outerHTML;
      window.playback = window.testSketch.replay({ durationMs: 1000 });
    });
    await page.clock.runFor(500);
    expect(await page.evaluate(() => window.testSketch.getState())).toBe(
      await page.evaluate(() => window.savedBeforeReplay),
    );
    const preview = page.locator('#test-replay-si-canvas [data-si-replay]');
    await expect(preview).toHaveCount(1);
    expect(await preview.innerHTML()).not.toContain('NaN');
    if (
      [
        'line',
        'polygon',
        'spline',
        'freeform',
        'horizontal',
        'vertical',
      ].includes(tool.id)
    ) {
      await expect(preview.locator('mask')).toHaveCount(1);
      if (tool.dashStyle)
        expect(
          await preview
            .locator('[mask]')
            .evaluate((el) => el.style.strokeDasharray),
        ).not.toBe('none');
      if (tool.id === 'polygon')
        expect(
          await preview
            .locator('path')
            .evaluateAll((els) =>
              els.some(
                (el) =>
                  el.style.fill === 'lightblue' && el.style.stroke === 'none',
              ),
            ),
        ).toBe(true);
    }
    await page.clock.runFor(520);
    expect(await page.evaluate(() => window.playback.finished)).toEqual({
      status: 'completed',
    });
    expect(
      await page.evaluate(
        () => window.testSketch.getState() === window.savedBeforeReplay,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => window.testSketch.app.svg.outerHTML === window.svgBeforeReplay,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('replays mixed grouped tools, movement, deletions, and tag edits while preserving references and overlays', async ({
  page,
}) => {
  const baseline = {
    point: [point(10)],
    line: [],
    polygon: [],
    spline: [],
    freeform: [],
    horizontal: [],
    vertical: [],
    stamp: [],
    reference: [[point(100), point(300)], []],
    solution: [point(20, 200), point(380, 200)],
  };
  const states = [copy(baseline)];
  for (const tool of tools)
    states.push({ ...copy(states.at(-1)), [tool.id]: drawn[tool.id] });
  states.push({
    ...copy(states.at(-1)),
    point: [{ ...point(200), tag: 'moved' }],
  });
  states.push({ ...copy(states.at(-1)), polygon: [], horizontal: [] });
  const plugins = [
    { name: 'axes', id: 'axes' },
    ...tools.filter((tool) => !['polygon', 'spline'].includes(tool.id)),
    {
      name: 'group',
      id: 'curves',
      plugins: tools.filter((tool) => ['polygon', 'spline'].includes(tool.id)),
    },
    { name: 'spline', id: 'reference', readonly: true },
    {
      name: 'line-segment',
      id: 'solution',
      readonly: true,
      overlay: true,
      color: 'green',
    },
  ];
  await mount(page, fixture(states, plugins));
  await page.clock.install();
  await page.evaluate(() => {
    window.originalState = window.testSketch.getState();
    window.referenceBefore = window.testSketch.replayPlugins.find(
      (plugin) => plugin.id === 'reference',
    ).el.outerHTML;
    window.playback = window.testSketch.replay({ durationMs: 1000 });
  });
  for (let i = 0; i < 10; i++) {
    await page.clock.runFor(90);
    expect(
      await page.evaluate(
        () => window.testSketch.getState() === window.originalState,
      ),
    ).toBe(true);
    await expect(
      page.locator(
        '#test-replay-si-canvas path.spline.plugin-id-reference:not([d=""])',
      ),
    ).toHaveCount(1);
    await expect(
      page
        .locator('#test-replay-si-canvas line.overlay.plugin-id-solution')
        .first(),
    ).toHaveCSS('visibility', 'visible');
    expect(
      await page.evaluate(
        () =>
          window.testSketch.replayPlugins.find(
            (plugin) => plugin.id === 'reference',
          ).el.outerHTML === window.referenceBefore,
      ),
    ).toBe(true);
  }
  await page.clock.runFor(120);
  expect(await page.evaluate(() => window.playback.finished)).toEqual({
    status: 'completed',
  });
  expect(
    await page.evaluate(
      () => window.testSketch.getState() === window.originalState,
    ),
  ).toBe(true);
});

test('replay smoothly interpolates construction changes', async ({ page }) => {
  const states = [{ point: [point(50)] }, { point: [point(150)] }];
  await mount(page, fixture(states, [tools[0]]));
  await page.clock.install();
  await page.evaluate(() => {
    window.playback = window.testSketch.replay({
      durationMs: 1000,
    });
  });
  await page.clock.runFor(500);
  const x = Number(
    await page
      .locator('#test-replay-si-canvas [data-si-replay] circle.point')
      .getAttribute('cx'),
  );
  expect(x).toBeGreaterThan(95);
  expect(x).toBeLessThan(105);
  await page.clock.runFor(520);
  expect(await page.evaluate(() => window.playback.finished)).toEqual({
    status: 'completed',
  });
  await expect(
    page.locator('#test-replay-si-canvas circle.point'),
  ).toHaveAttribute('cx', '150');
});

test('cancellation, restarting, and loading new state restore the normal drawing', async ({
  page,
}) => {
  await mount(
    page,
    fixture([{ point: [] }, { point: drawn.point }], [tools[0]]),
  );
  expect(
    await page.evaluate(async () => {
      const state = window.testSketch.getState();
      const first = window.testSketch.replay();
      window.testSketch.el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          ctrlKey: true,
          bubbles: true,
        }),
      );
      const keyboardUnchanged = state === window.testSketch.getState();
      const second = window.testSketch.replay();
      const firstResult = await first.finished;
      second.cancel();
      second.cancel();
      const secondResult = await second.finished;
      const third = window.testSketch.replay();
      window.testSketch.setState(state);
      return {
        firstResult,
        keyboardUnchanged,
        secondResult,
        thirdResult: await third.finished,
        unchanged: state === window.testSketch.getState(),
        layers: document.querySelectorAll('[data-si-replay]').length,
      };
    }),
  ).toEqual({
    firstResult: { status: 'cancelled' },
    keyboardUnchanged: true,
    secondResult: { status: 'cancelled' },
    thirdResult: { status: 'cancelled' },
    unchanged: true,
    layers: 0,
  });
});

test('rendering and cleanup errors still restore the original drawing', async ({
  page,
}) => {
  await mount(
    page,
    fixture([{ point: [point(10)] }, { point: [point(100)] }], [tools[0]]),
  );
  await page.clock.install();
  await page.evaluate(() => {
    const source = window.testSketch.replayPlugins[0];
    const render = source.render;
    source.render = function () {
      if (
        this !== source &&
        (!this.state.length || (this.state[0].x > 10 && this.state[0].x < 100))
      )
        throw new Error('Renderer failed');
      render.call(this);
    };
    window.savedBeforeReplay = window.testSketch.getState();
    window.svgBeforeReplay = window.testSketch.app.svg.outerHTML;
    window.playback = window.testSketch.replay({ durationMs: 1000 });
  });
  await page.clock.runFor(100);
  expect(
    await page.evaluate(async () => {
      try {
        await window.playback.finished;
      } catch (error) {
        return error.message;
      }
    }),
  ).toBe('Renderer failed');
  expect(
    await page.evaluate(
      () => window.testSketch.getState() === window.savedBeforeReplay,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => window.testSketch.app.svg.outerHTML === window.svgBeforeReplay,
    ),
  ).toBe(true);
  await expect(page.locator('[data-si-replay]')).toHaveCount(0);
});

test('restoring history through initialstate preserves unfinished clicked shapes', async ({
  page,
}) => {
  const saved = fixture(
    [{ spline: [] }, { spline: [[point(10), point(100), point(200, 120)]] }],
    [tools[3]],
  );
  await mount(page, saved, true);
  expect(
    await page.evaluate(
      () => JSON.parse(window.testSketch.getState()).data.spline,
    ),
  ).toEqual(saved.data.spline);
  const result = await page.evaluate(async () => {
    const playback = window.testSketch.replay();
    playback.cancel();
    return playback.finished;
  });
  expect(result.status).toBe('cancelled');
});

test('missing or damaged history remains visible and reports unavailable', async ({
  page,
}) => {
  const saved = fixture([{ point: drawn.point }], [tools[0]]);
  await mount(page, saved);
  expect(
    await page.evaluate(
      async () => (await window.testSketch.replay().finished).status,
    ),
  ).toBe('unavailable');
  saved.data.$__history.undoStack = [
    { point: { 0: { nested: { invalid: [1, 2] } }, _t: 'a' } },
  ];
  await page.evaluate(
    (data) => window.testSketch.setState(JSON.stringify({ data })),
    saved.data,
  );
  expect(
    await page.evaluate(
      async () => (await window.testSketch.replay().finished).status,
    ),
  ).toBe('unavailable');
  await expect(
    page.locator('#test-replay-si-canvas circle.point'),
  ).toBeVisible();
  await expect(page.locator('[data-si-replay]')).toHaveCount(0);
});

test('validates options and requires a ready read-only view', async ({
  page,
}) => {
  await mount(
    page,
    fixture([{ point: [] }, { point: drawn.point }], [tools[0]]),
  );
  expect(
    await page.evaluate(async () => {
      const messages = [];
      for (const options of [
        { durationMs: 0 },
        { durationMs: Infinity },
        { durationMs: NaN },
      ]) {
        try {
          window.testSketch.replay(options);
        } catch (error) {
          messages.push(error.message);
        }
      }
      const editableEl = document.createElement('div');
      document.body.append(editableEl);
      const editable = new window.sketchresponse.default(
        editableEl,
        'editable-test',
        { plugins: [] },
      );
      await new Promise((resolve) =>
        editable.messageBus.once('ready', resolve),
      );
      try {
        editable.replay();
      } catch (error) {
        messages.push(error.message);
      }
      const el = document.createElement('div');
      document.body.append(el);
      const sketch = new window.sketchresponse.default(el, 'before-ready', {
        readonly: true,
        plugins: [{ name: 'point', id: 'p' }],
      });
      try {
        sketch.replay();
      } catch (error) {
        messages.push(error.message);
      }
      return messages;
    }),
  ).toEqual([
    'Replay durationMs must be a positive finite number.',
    'Replay durationMs must be a positive finite number.',
    'Replay durationMs must be a positive finite number.',
    'Replay requires a read-only SketchResponse view.',
    'Cannot replay before SketchResponse is ready.',
  ]);
});

test('the default demo replays its example with no drawing or source selection', async ({
  page,
}) => {
  await expect(page.locator('#replay-source')).toHaveValue('example');
  const durationMs =
    Number(await page.locator('#replay-duration').inputValue()) * 1000;
  expect(durationMs).toBeGreaterThan(0);
  await expect(page.locator('[data-replay-control="mode"]')).toHaveCount(0);
  await expect(
    page.locator('#replay-example-si-canvas path.spline:not([d=""])'),
  ).toHaveCount(1);
  await page.clock.install();
  await page.locator('#replay-start').click();
  await expect(page.locator('#replay-status')).toHaveText(
    'Replaying construction…',
  );
  await page.clock.runFor(durationMs + 32);
  await expect(page.locator('#replay-status')).toHaveText('Replay complete.');
  await expect(
    page.locator('#replay-example-si-canvas circle.point'),
  ).toHaveCount(2);
});

test('the demo can retarget All tools and return to the self-contained example', async ({
  page,
}) => {
  await page
    .locator('#all-tools-si-toolbar')
    .getByRole('button', { name: 'Point Point tool', exact: true })
    .click();
  const canvas = page.locator('#all-tools-si-canvas');
  await canvas.click({ position: { x: 100, y: 100 } });
  await expect(page.locator('#replay-source')).toHaveValue('all-tools');
  await page.locator('#replay-duration').fill('0.2');
  await page.locator('#replay-start').click();
  await expect(page.locator('#replay-status')).toHaveText('Replay complete.');
  await expect(
    page.locator('#replay-all-tools-si-canvas circle.point'),
  ).toHaveCount(1);
  await page.locator('#replay-source').selectOption('example');
  await expect(page.locator('#replay-status')).toHaveText(
    'Example drawing is ready. Press Replay drawing.',
  );
  await page.locator('#replay-start').click();
  await expect(page.locator('#replay-status')).toHaveText('Replay complete.');
  await expect(
    page.locator('#replay-example-si-canvas circle.point'),
  ).toHaveCount(2);
});

test('contour submissions finish with the same circle but replay in opposite directions', async ({
  page,
}) => {
  await expect(page.locator('#contour-replay-start')).toBeEnabled();
  const firstPath = page.locator(
    '#contour-replay-example-si-canvas path.freeform',
  );
  await expect(firstPath).toHaveCount(1);
  const geometry = (path) =>
    path.evaluate((element) => {
      const { x, y, width, height } = element.getBBox();
      return { x, y, width, height, length: element.getTotalLength() };
    });
  const initial = await geometry(firstPath);
  const durationMs =
    Number(await page.locator('#contour-replay-duration').inputValue()) * 1000;
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));

  for (const [source, canvas, upper] of [
    ['example', 'contour-replay-example', true],
    ['clockwise', 'contour-replay-clockwise', false],
  ]) {
    await page.locator('#contour-replay-source').selectOption(source);
    await expect(page.locator('#contour-replay-start')).toBeEnabled();
    await page.clock.runFor(32);
    const finalPath = page.locator(`#${canvas}-si-canvas path.freeform`);
    const completed = await geometry(finalPath);
    expect(completed.x).toBeCloseTo(initial.x);
    expect(completed.y).toBeCloseTo(initial.y);
    expect(completed.width).toBeCloseTo(initial.width);
    expect(completed.height).toBeCloseTo(initial.height);
    expect(completed.length).toBeCloseTo(initial.length);
    await page.locator('#contour-replay-start').click();
    await expect(page.locator('#contour-replay-status')).toHaveText(
      'Replaying construction…',
    );
    await page.clock.runFor(durationMs / 4);
    const tip = await page
      .locator(`#${canvas}-si-canvas [data-si-replay="contour-path"] mask path`)
      .evaluate((path) => {
        const revealed =
          path.getTotalLength() -
          Number(path.getAttribute('stroke-dashoffset'));
        const { x, y } = path.getPointAtLength(revealed);
        return { x, y };
      });
    expect(tip.x).toBeGreaterThan(350);
    expect(tip.x).toBeLessThan(400);
    if (upper) expect(tip.y).toBeLessThan(100);
    else expect(tip.y).toBeGreaterThan(350);
    await page.clock.runFor((durationMs * 3) / 4 + 32);
    await expect(page.locator('#contour-replay-status')).toHaveText(
      'Replay complete.',
    );
    expect(await geometry(finalPath)).toEqual(completed);
  }
  // The second demo owns its controls and never changes the first demo's source.
  await expect(page.locator('#replay-source')).toHaveValue('example');
  await expect(page.locator('#replay-status')).toHaveText(
    'Example drawing is ready. Press Replay drawing.',
  );
});
