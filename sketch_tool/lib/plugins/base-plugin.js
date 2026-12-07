import katex from 'katex';
import Swal from 'sweetalert2';
import { getElementsByClassName } from '../util/ms-polyfills';
import colorIcon from '../util/color-icon';
import deepCopy from '../util/deep-copy';
import pointerPosition from '../util/pointer-position';
import { clearHostMathTag, updateHostMathTag } from '../util/host-math-tag';
import z from '../util/zdom';

/** @knipignore */
export const VERSION = '0.1';

export default class BasePlugin {
  constructor(params, app) {
    this.params = deepCopy(params);
    this.app = app;
    this.bounds = {
      xmin: 0,
      xmax: this.params.width,
      ymin: 0,
      ymax: this.params.height,
    };

    this.el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    if (this.params.zIndex) {
      app.svg.insertBefore(this.el, app.svg.children[this.params.zIndex]);
    } else {
      app.svg.appendChild(this.el);
    }

    this.state = [];
    this.delIndices = [];
    this.limit = this.params.limit || 0;
    this.readonly = this.params.readonly;

    if (!this.readonly) {
      this.bindEventHandlers();
    }

    this.id = this.params.id;

    // Tag related
    this.hasTag = this.params.tag !== undefined && this.params.tag !== null;
    if (this.hasTag) {
      this.tag = this.params.tag;
      this.tag.value = this.tag.value ? this.tag.value : 'tag';
      this.tag.xoffset = this.tag.xoffset ? this.tag.xoffset : 0;
      this.tag.yoffset = this.tag.yoffset ? this.tag.yoffset : 0;
      this.tag.align = this.tag.align ? this.tag.align : 'start';
      this.latex = this.tag.latex ? this.tag.latex : false;
    }
    this.selectMode = false;
    this.app.__messageBus.on('enableSelectMode', () =>
      this.setSelectMode(true),
    );
    this.app.__messageBus.on('disableSelectMode', () =>
      this.setSelectMode(false),
    );

    app.registerState({
      id: this.params.id,
      dataVersion: this.params.version,
      overlay: this.params.overlay || false,
      getState: () => this.state,
      setState: (state) => {
        this.state = state;
        this.render();
      },
    });

    app.registerGradeable({
      id: this.params.id,
      version: this.params.gradeableVersion,
      overlay: this.params.overlay || false,
      getGradeable: () => this.getGradeable(),
    });
    // Only add a button to toolbar is the plugin is not readonly
    if (!this.readonly) {
      // Most icons look better if only fill is  used.
      // Stroke and fill are needed for polyline plugin.
      let strokeColor = 'none';
      let fillColor = 'none';
      // Closed polyline
      if (this.params.fillColor && this.params.fillColor !== 'none') {
        strokeColor = this.params.icon.color;
        fillColor = this.params.icon.fillColor;
      } else if (this.params.icon.color) {
        // Other plugins except stamp
        fillColor = this.params.icon.color;
      }
      const icon = {
        src: this.params.icon.src,
        alt: this.params.icon.alt,
      };
      // Do not color stamp icon as it would require an XHR with its potential SOP issues
      if (this.params.name !== 'stamp') {
        icon.src = colorIcon(icon.src, strokeColor, fillColor);
      }
      this.menuItem = {
        type: 'button',
        id: this.params.id,
        name: this.params.name,
        label: this.params.label,
        icon,
        color: this.params.color ? this.params.color : 'black',
        activate: this.activate.bind(this),
        deactivate: this.deactivate.bind(this),
      };
      if (!this.params.isSubItem) {
        app.registerToolbarItem(this.menuItem);
      }
      // Double click/tap related
      this.oldTime = Date.now();
    }
    /*
      Check if all the methods that must be implemented in extended classes are
      present
    */
    ['getGradeable', 'initDraw', 'render', 'inBoundsX', 'inBoundsY'].forEach(
      (fnStr) => {
        if (!(typeof this[fnStr] === 'function')) {
          throw new TypeError(this.getTypeErrorStr(fnStr));
        }
      },
    );

    Object.defineProperty(this.params, 'left', {
      get: () => this.app.svg.getBoundingClientRect().left,
    });

    Object.defineProperty(this.params, 'top', {
      get: () => this.app.svg.getBoundingClientRect().top,
    });
    app.registerReplayPlugin?.(this);
  }

  static generateDefaultParams(defaultParams, params) {
    const keys = [
      'id',
      'name',
      'width',
      'height',
      'xrange',
      'yrange',
      'xscale',
      'yscale',
      'coordinates',
    ];
    const allDefaultParams = deepCopy(defaultParams);

    for (const key of keys) {
      allDefaultParams[key] = params[key];
    }
    if (params.isSubItem) {
      allDefaultParams.isSubItem = true;
    }
    return allDefaultParams;
  }

  bindEventHandlers() {
    // TODO: simplify if we end up with only one entry
    ['initDraw'].forEach((name) => {
      this[name] = this[name].bind(this);
    });
  }

  getTypeErrorStr(method) {
    return `You must implement the ${method} method in a class extending BasePlugin`;
  }

  activate() {
    this.app.__messageBus.emit('disableSelectMode');
    this.app.svg.addEventListener('pointerdown', this.initDraw);
    this.app.svg.style.cursor = 'crosshair';
  }

  deactivate() {
    this.app.svg.removeEventListener('pointerdown', this.initDraw);
    this.app.svg.style.cursor = 'default';
  }

  getPointerPosition(event) {
    return pointerPosition(this.app.svg, event);
  }

  clampX(x) {
    if (x < this.bounds.xmin) {
      return this.bounds.xmin;
    }
    if (x > this.bounds.xmax) {
      return this.bounds.xmax;
    }
    return x;
  }

  clampY(y) {
    if (y < this.bounds.ymin) {
      return this.bounds.ymin;
    }
    if (y > this.bounds.ymax) {
      return this.bounds.ymax;
    }
    return y;
  }

  // For plugins whose state is a list of shapes built one click at a time
  // (polyline, spline): new clicks extend the last shape until an empty array
  // marks it as complete. Close the last shape of the initial state so that the
  // first new click starts a new shape instead of extending a pre-drawn one.
  closeInitialShapes() {
    const last = this.state[this.state.length - 1];
    if (Array.isArray(last) && last.length > 0) {
      this.state.push([]);
      this.render();
    }
  }

  readOnlyClass() {
    return this.readonly ? '.readonly' : '';
  }

  // Tag related
  setSelectMode(selectMode) {
    this.selectMode = selectMode;
    this.render(); // To change tag cursor
  }

  getTagCursor() {
    return this.params.readonly
      ? 'default'
      : this.selectMode
        ? 'pointer'
        : 'crosshair';
  }

  getStyle(html = this.latex) {
    return html
      ? `
        color: #333;
        font-size: 14px;
        cursor: ${this.getTagCursor()};
        overflow: visible;
      `
      : `
        fill: #333;
        font-size: 14px;
        cursor: ${this.getTagCursor()};
      `;
  }

  renderTag(point, x, y, index1, index2) {
    const hostMath = !this.latex && this.tag.mathjax === true;
    const html = this.latex || hostMath;
    const update = (element) => {
      if (this.latex) this.renderKatex(element, index1, index2);
      else if (hostMath) updateHostMathTag(element, point.tag, this.tag.align);
    };
    return z(
      (html ? 'foreignObject.tag' : 'text.tag') +
        (this.params.overlay ? '.overlay' : ''),
      {
        key: html ? 'html' : 'text',
        'text-anchor': html ? undefined : this.tag.align,
        x,
        y,
        style: this.getStyle(html),
        onmount: (element) => {
          update(element);
          if (!this.params.readonly)
            this.addDoubleClickEventListener(element, index1, index2);
        },
        onupdate: update,
        onunmount: hostMath ? clearHostMathTag : undefined,
      },
      ...(html ? [] : [point.tag]),
    );
  }

  renderKatex(el, index1, index2) {
    let stateEl = this.state[index1];
    // Needed for freeform, polyline, and spline plugins
    if (typeof index2 !== 'undefined') {
      stateEl = this.state[index1][index2];
    }
    try {
      // The foreignObject containing the Katex rendering needs an initial width and height.
      el.setAttributeNS(null, 'width', '100%');
      el.setAttributeNS(null, 'height', '100%');
      katex.render(stateEl.tag, el, {
        errorColor: '#0000ff',
      });
      // Set the foreignObject bounding box to match the Katex rendering
      this.adjustBoundingBox(el);
      // eslint-disable-next-line no-unused-vars
    } catch (e) {
      katex.render('\\text{\\color{red}{Error: invalid markup}}', el, {
        errorColor: '#0000ff',
      });
      this.adjustBoundingBox(el);
    }
  }

  // We do not have a dblclick event for touch devices and have to implement one using pointerdown
  addDoubleClickEventListener(el, index1, index2) {
    el.addEventListener('pointerdown', () => {
      const newTime = Date.now();
      const deltaT = newTime - this.oldTime;
      this.oldTime = newTime;
      // Double click/tap
      if (deltaT <= 1000) {
        if (this.selectMode) {
          let stateEl = this.state[index1];
          // Needed for freeform, polyline, and spline plugins
          if (typeof index2 !== 'undefined') {
            stateEl = this.state[index1][index2];
          }
          Swal.fire({
            title: 'Enter tag value',
            input: 'text',
            inputValue: stateEl.tag,
            showCancelButton: true,
            inputValidator: (val) => {
              val.trim();
              return new Promise((resolve) => {
                if (val === '') {
                  resolve('Tag value is an empty string');
                } else if (val === stateEl.tag) {
                  resolve('Tag value has not been changed');
                } else {
                  stateEl.tag = val;
                  this.app.addUndoPoint();
                  this.render();
                  resolve();
                }
              });
            },
          });
        }
      }
    });
  }

  adjustBoundingBox(el) {
    const label = getElementsByClassName(el, 'katex-html')[0];
    // Layout dimensions stay in SVG units even when its viewport is scaled.
    el.setAttributeNS(null, 'width', label.offsetWidth.toString());
    el.setAttributeNS(null, 'height', label.offsetHeight.toString());
  }

  computeDashArray(dashStyle, strokeWidth) {
    const scale = parseFloat(strokeWidth) ** 0.6; // accepts widths such as "2px"
    switch (dashStyle) {
      case 'dashed':
        return 5 * scale + ',' + 3 * scale;
      case 'longdashed':
        return 10 * scale + ',' + 3 * scale;
      case 'dotted':
        return 2 * scale + ',' + 2 * scale;
      case 'dashdotted':
        return (
          7 * scale + ',' + 3 * scale + ',' + 1.5 * scale + ',' + 3 * scale
        );
      // 'solid' or anything else
      default:
        return 'none';
    }
  }
}
