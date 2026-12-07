function whenReady(sketch) {
  return sketch.replayManager
    ? Promise.resolve()
    : new Promise((resolve) => sketch.messageBus.once('ready', resolve));
}

// Owns the replay UI and its preview instances. Page canvases opt in through
// registerSource; the default example does not depend on any editable canvas.
export default function createReplayDemo(
  root,
  createView,
  {
    exampleURL = new URL('./replay-example.json', import.meta.url),
    exampleLabel = 'Example drawing',
  } = {},
) {
  const control = (name) =>
    root.querySelector(`[data-replay-control="${name}"]`);
  const button = control('start');
  const cancelButton = control('cancel');
  const status = control('status');
  const duration = control('duration');
  const mode = control('mode');
  const selector = control('source');
  const sources = new Map();
  const views = new Map();
  let active;
  let selection = 0;

  function savedSource(label, url) {
    let saved;
    return {
      label,
      load: async () => {
        if (!saved)
          saved = fetch(url).then((response) => {
            if (!response.ok) throw new Error(`Unable to load ${label}.`);
            return response.json();
          });
        const state = await saved;
        return { config: state.meta.config, state: JSON.stringify(state) };
      },
    };
  }

  function addOption(id, label) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    selector.append(option);
  }

  sources.set('example', savedSource(exampleLabel, exampleURL));

  function cancel() {
    active?.cancel();
    active = undefined;
    cancelButton.disabled = true;
  }

  function reportError(error) {
    status.textContent = `Replay failed: ${error.message}`;
    button.disabled = false;
    cancelButton.disabled = true;
  }

  async function showSource(id) {
    const version = ++selection;
    cancel();
    button.disabled = true;
    status.textContent = 'Loading drawing…';
    const source = sources.get(id);
    const { config, state } = await source.load();
    let view = views.get(id);
    if (!view) {
      view = createView(`replay-${id}`, { ...config, readonly: true });
      view.el.style.display = 'none';
      views.set(id, view);
    }
    await whenReady(view);
    if (version !== selection) return null;
    view.setState(state);
    for (const item of views.values())
      item.el.style.display = item === view ? '' : 'none';
    button.disabled = false;
    status.textContent =
      id === 'example'
        ? `${source.label} is ready. Press ${button.textContent.trim()}.`
        : `${source.label} is ready to replay.`;
    return view;
  }

  async function start() {
    if (!duration.reportValidity()) return;
    const view = await showSource(selector.value);
    if (!view) return;
    const playback = view.replay({
      durationMs: Number(duration.value) * 1000,
      mode: mode.value,
    });
    active = playback;
    cancelButton.disabled = false;
    status.textContent = 'Replaying construction…';
    try {
      const result = await playback.finished;
      if (active !== playback) return;
      active = undefined;
      cancelButton.disabled = true;
      status.textContent =
        result.status === 'unavailable'
          ? `Replay unavailable. Draw in the selected canvas first. ${result.reason}`
          : result.status === 'cancelled'
            ? 'Replay cancelled.'
            : 'Replay complete.';
    } catch (error) {
      if (active !== playback) return;
      active = undefined;
      reportError(error);
    }
  }

  button.addEventListener('click', () => {
    start().catch(reportError);
  });
  cancelButton.addEventListener('click', () => {
    cancel();
    status.textContent = 'Replay cancelled.';
  });
  selector.addEventListener('change', () => {
    showSource(selector.value).catch(reportError);
  });
  showSource('example').catch(reportError);

  return {
    registerSavedSource(id, label, url) {
      sources.set(id, savedSource(label, url));
      addOption(id, label);
    },
    registerSource(id, label, sketch) {
      const ready = whenReady(sketch);
      sources.set(id, {
        label,
        load: async () => {
          await ready;
          return { config: sketch.config, state: sketch.getState() };
        },
      });
      addOption(id, label);
      sketch.el.addEventListener('pointerdown', () => {
        if (selector.value === id) return;
        ++selection;
        cancel();
        selector.value = id;
        button.disabled = false;
        status.textContent = `Ready to replay ${label}.`;
      });
    },
  };
}
