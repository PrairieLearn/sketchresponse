import { buildTimeline } from './replay/timeline.js';
import ReplayView from './replay/view.js';
import playTimeline from './replay/player.js';

export default class ReplayManager {
  constructor(sketch) {
    this.sketch = sketch;
  }

  replay({ durationMs = 5000, mode = 'smooth' } = {}) {
    if (!Number.isFinite(durationMs) || durationMs <= 0)
      throw new RangeError(
        'Replay durationMs must be a positive finite number.',
      );
    if (mode !== 'smooth' && mode !== 'steps')
      throw new TypeError('Replay mode must be "smooth" or "steps".');
    if (!this.sketch.config.readonly)
      throw new Error('Replay requires a read-only SketchResponse view.');
    this.active?.cancel();
    const plugins = this.sketch.replayPlugins;
    let timeline;
    try {
      timeline = buildTimeline(
        this.sketch.stateManager.getPluginState(),
        plugins.map((plugin) => plugin.params),
        durationMs,
      );
    } catch (_error) {
      return this.unavailable(
        'The saved construction history could not be reconstructed.',
      );
    }
    if (!timeline)
      return this.unavailable('No retained construction steps are available.');
    // Leave static references and overlays in place, including host-rendered
    // math labels, rather than recreating them at each construction boundary.
    const changedIDs = new Set(
      timeline.steps.flatMap((step) =>
        step.changes
          .filter((change) =>
            change.transitions.some((transition) => transition.kind !== 'same'),
          )
          .map((change) => change.id),
      ),
    );
    const view = new ReplayView(
      plugins.filter((plugin) => changedIDs.has(plugin.id)),
    );
    const controller = playTimeline(timeline, view, { mode });
    this.active = controller;
    const clear = () => {
      if (this.active === controller) this.active = undefined;
    };
    controller.finished.then(clear, clear);
    return controller;
  }

  unavailable(reason) {
    return {
      cancel: () => {},
      finished: Promise.resolve({ status: 'unavailable', reason }),
    };
  }

  cancel() {
    this.active?.cancel();
  }
}
