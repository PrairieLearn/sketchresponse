export default function playTimeline(
  timeline,
  view,
  {
    mode,
    requestFrame = requestAnimationFrame,
    cancelFrame = cancelAnimationFrame,
    now = () => performance.now(),
  },
) {
  let frame;
  let settled = false;
  let resolve;
  let reject;
  const finished = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const finish = (status, error) => {
    if (settled) return;
    settled = true;
    cancelFrame(frame);
    try {
      view.destroy();
    } catch (cleanupError) {
      error = error || cleanupError;
    }
    if (error) reject(error);
    else resolve({ status });
  };
  let index = 0;
  let started;
  const tick = () => {
    try {
      const elapsed = Math.max(0, now() - started);
      if (elapsed >= timeline.durationMs) {
        finish('completed');
        return;
      }
      while (elapsed >= timeline.steps[index].end) index++;
      const step = timeline.steps[index];
      view.renderStep(
        step,
        (elapsed - step.start) / (step.end - step.start),
        mode,
      );
      frame = requestFrame(tick);
    } catch (error) {
      finish('error', error);
    }
  };
  try {
    view.renderStep(timeline.steps[0], 0, mode);
    started = now();
    frame = requestFrame(tick);
  } catch (error) {
    finish('error', error);
  }
  return { cancel: () => finish('cancelled'), finished };
}
