import { EventEmitter } from 'events';
import deepCopy from '../util/deep-copy.js';
import z from '../util/zdom.js';
import { clearHostMathTag } from '../util/host-math-tag.js';
import { interpolateShape, shapeState, splitShapes } from './timeline.js';

const SVG = 'http://www.w3.org/2000/svg';
let nextMaskID = 0;

function element(name, attributes = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, value);
  return node;
}

class ShapeView {
  constructor(source, parent, shape, bus) {
    // Reuse the tool's renderer without invoking its editing constructor or
    // registering anything with the source's state, history, or element managers.
    this.plugin = Object.assign(
      Object.create(Object.getPrototypeOf(source)),
      source,
      {
        el: element('g', { 'data-replay-shape': shape.index }),
        params: { ...deepCopy(source.params), readonly: true },
        readonly: true,
        selectMode: false,
        state: [],
        pointsBeingDrawn: [],
        lastPoint: null,
        pointerPosition: null,
        app: {
          id: source.app.id,
          svg: source.app.svg,
          __messageBus: bus,
          registerElement: () => {},
          addUndoPoint: () => {},
        },
      },
    );
    parent.append(this.plugin.el);
  }

  render(shape) {
    this.plugin.state = shapeState(this.plugin.params.name, shape);
    this.plugin.render();
    z.flush(this.plugin.el);
  }

  opacity(value) {
    this.plugin.el.style.opacity = value;
  }

  prepareReveal() {
    const path = this.plugin.el.querySelector(
      'path[class*="visible-"], line[class*="visible-"]',
    );
    if (!path || !path.getTotalLength()) return false;
    this.length = path.getTotalLength();
    const id = `si-replay-mask-${nextMaskID++}`;
    const defs = element('defs');
    const mask = element('mask', {
      id,
      maskUnits: 'userSpaceOnUse',
      x: 0,
      y: 0,
      width: this.plugin.params.width,
      height: this.plugin.params.height,
    });
    this.maskPath = path.cloneNode();
    this.maskPath.removeAttribute('class');
    this.maskPath.removeAttribute('style');
    this.maskPath.setAttribute('fill', 'none');
    this.maskPath.setAttribute('stroke', 'white');
    this.maskPath.setAttribute(
      'stroke-width',
      Math.max(12, this.plugin.params.strokeWidth + 4),
    );
    this.maskPath.setAttribute('stroke-linecap', 'round');
    this.maskPath.setAttribute(
      'stroke-dasharray',
      `${this.length} ${this.length}`,
    );
    mask.append(this.maskPath);
    defs.append(mask);
    this.plugin.el.prepend(defs);
    path.setAttribute('mask', `url(#${id})`);
    // Revealing via a separate mask leaves the configured dash pattern intact.
    // A polygon's interior fades in independently of its drawn outline.
    if (path.style.fill && path.style.fill !== 'none') {
      this.fill = path.cloneNode();
      this.fill.removeAttribute('mask');
      this.fill.style.stroke = 'none';
      path.before(this.fill);
      path.style.fill = 'none';
      this.fillOpacity = Number(path.style.opacity || 1);
    }
    this.path = path;
    this.marker = path.style.markerEnd;
    return true;
  }

  reveal(progress) {
    this.maskPath.setAttribute(
      'stroke-dashoffset',
      this.length * (1 - progress),
    );
    this.path.style.visibility = progress === 0 ? 'hidden' : '';
    if (this.marker)
      this.path.style.markerEnd = progress < 1 ? 'none' : this.marker;
    if (this.fill) this.fill.style.opacity = this.fillOpacity * progress;
    for (const tag of this.plugin.el.querySelectorAll('.tag'))
      tag.style.opacity = progress;
  }

  destroy() {
    // Let zdom unmount host-math tags and release their observers/typesetting.
    try {
      this.plugin.state = [];
      this.plugin.render();
      z.flush(this.plugin.el);
    } finally {
      for (const tag of this.plugin.el.querySelectorAll('.tag'))
        clearHostMathTag(tag);
      this.plugin.el.remove();
    }
  }
}

export default class ReplayView {
  constructor(plugins) {
    this.bus = new EventEmitter();
    this.layers = [];
    this.shapes = [];
    try {
      for (const source of plugins) {
        const root = element('g', {
          'data-si-replay': source.id,
          'aria-hidden': 'true',
        });
        root.style.pointerEvents = 'none';
        source.el.before(root);
        this.layers.push({
          source,
          root,
          visibility: source.el.style.getPropertyValue('visibility'),
          priority: source.el.style.getPropertyPriority('visibility'),
          hadStyle: source.el.hasAttribute('style'),
        });
        source.el.style.setProperty('visibility', 'hidden', 'important');
      }
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  createShape(layer, shape) {
    const view = new ShapeView(layer.source, layer.root, shape, this.bus);
    this.shapes.push(view);
    view.render(shape);
    return view;
  }

  clear() {
    let error;
    for (const shape of this.shapes) {
      try {
        shape.destroy();
      } catch (cleanupError) {
        error = error || cleanupError;
      }
    }
    this.shapes = [];
    if (error) throw error;
  }

  prepare(step, mode) {
    this.clear();
    this.animations = [];
    for (const layer of this.layers) {
      if (mode === 'steps') {
        for (const shape of splitShapes(
          layer.source.params.name,
          step.before[layer.source.id],
        ))
          this.createShape(layer, shape);
        continue;
      }
      const { transitions } = step.changes.find(
        (change) => change.id === layer.source.id,
      );
      for (const transition of transitions) {
        const { kind, before, after } = transition;
        if (kind === 'replace') {
          const previous = this.createShape(layer, before);
          const next = this.createShape(layer, after);
          this.animations.push((p) => {
            previous.opacity(1 - p);
            next.opacity(p);
          });
          continue;
        }
        const view = this.createShape(
          layer,
          kind === 'remove' || kind === 'tag' ? before : after,
        );
        if (kind === 'add') {
          const reveal = view.prepareReveal();
          this.animations.push((p) =>
            reveal ? view.reveal(p) : view.opacity(p),
          );
        } else if (kind === 'remove') {
          this.animations.push((p) => view.opacity(1 - p));
        } else if (kind === 'move' || kind === 'grow') {
          this.animations.push((p) =>
            view.render(
              interpolateShape(layer.source.params.name, transition, p),
            ),
          );
        }
      }
    }
  }

  renderStep(step, progress, mode) {
    if (this.step !== step || this.mode !== mode) {
      this.prepare(step, mode);
      this.step = step;
      this.mode = mode;
    }
    for (const animate of this.animations) animate(progress);
  }

  destroy() {
    try {
      this.clear();
    } finally {
      for (const { source, root, visibility, priority, hadStyle } of this
        .layers) {
        root.remove();
        if (visibility)
          source.el.style.setProperty('visibility', visibility, priority);
        else source.el.style.removeProperty('visibility');
        if (!hadStyle && !source.el.getAttribute('style'))
          source.el.removeAttribute('style');
      }
      this.layers = [];
      this.bus.removeAllListeners();
    }
  }
}
