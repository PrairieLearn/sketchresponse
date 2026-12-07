# Sketch Tool

#### A configurable Javascript front-end drawing tool with plugin components.

This version of [SketchResponse](https://sketchresponse.github.io) has been updated to be compatible with more recent versions of its dependencies and WebPack. It has also been modified for compatibility with the [PrairieLearn](https://www.prairielearn.com) platform, for example by supporting more than one SketchResponse canvas on the same web page and adding support for new customizations.

Only the Sketch Tool itself has been updated, as all remaining contents of the repository (e.g., grading libraries) were re-written and replaced with PrairieLearn-specific grading mechanisms. These re-written graders are not stored in this repository, but will be published separately, as part of an open-source element for PrairieLearn.

### Prerequisites

You'll need to have [Node.js](http://nodejs.org) and npm (which is now packaged with Node) to be installed on your system.

### Installation

- Change to the _sketch_tool_ directory:

  ```sh
  $ cd sketchresponse/sketch_tool
  ```

- Install dependencies listed in _package.json_:

  ```sh
  $ npm ci
  ```

### Usage

- Change to the _sketch_tool_ directory:

  ```sh
  $ cd sketchresponse/sketch_tool
  ```

- To start the development server:

  ```sh
  $ npm run start --debug=allPlugins
  ```

  This will automatically open your default browser and load the tool with options listed in the `allPlugins` object located in [`debugConfigs.js`](https://github.com/SketchResponse/sketchresponse/blob/master/sketch_tool/html/debugConfigs.js).

  Options are:
  - _width, height:_ dimensions of the tool.
  - _xrange, yrange:_ dimension of the drawing canvas.
  - _xscale, yscale:_ linear or logarithmic scales. Only linear is supported for the moment.
  - _coordinates:_ cartesian or polar.
  - _plugins:_ modules that extend drawing functionality either automatically (for example axes and image) or are placed in the top toolbar (freeform, horizontal and vertical lines) and let the user draw the corresponding shape on the canvas.

  Toolbar labels are typeset with a host-provided MathJax 4 `window.MathJax` when it exposes
  `typesetPromise()`. Labels use the host's configured delimiters and remain plain text when
  MathJax is unavailable. For example, a JavaScript label containing inline math can be written as
  `label: 'Cubic branch for \\(x < 1\\)'`.

  Drawing tags remain literal SVG text unless their tool opts into host math with
  `tag: { mathjax: true }`. This uses the host's delimiters without changing
  ordinary tags containing dollar signs. Existing `tag: { latex: true }` uses
  bundled KaTeX. The demo includes read-only references and a solution overlay
  with host-rendered math tags.

  You can also load these additional configurations which show various features of the tool:
  - allPluginsLatex
  - initialState
  - axesParams
  - tagPosition
  - newPlugins
  - invalidConfig
  - pluginGroup

- To use [ESLint](https://eslint.org) on the JS code located in `sketch_tool/lib`:
  ```sh
  $ npm run lint:js
  ```
- To use [StyleLint](https://stylelint.io) on the SCSS (or CSS) code located in `sketch_tool/styles`:

  ```sh
  $ npm run lint:css
  ```

- To build the _sketchresponse/static/sketch_tool_dist_ directory:

  ```sh
  $ npm run build
  ```

  You can change the target browsers of the build by modifying the [BrowserList](https://github.com/browserslist/browserslist) entry in [`package.json`](https://github.com/SketchResponse/sketchresponse/blob/master/sketch_tool/package.json). Currently the target is set to the last 2 versions of every major browser excluding IE.

### Construction replay

Replay a saved drawing in a **read-only** instance after its `ready` event:

```js
preview.setState(editor.getState());
const playback = preview.replay({ durationMs: 5000, mode: 'smooth' });
const result = await playback.finished;
// result.status: 'completed', 'cancelled', or 'unavailable'
// playback.cancel() restores the normal drawing immediately.
```

`durationMs` defaults to `5000`; `mode` is `'smooth'` (default) or `'steps'`.
The duration must be a positive finite number. Calling `replay()` before `ready`
or on an editable instance throws. Starting a new replay or calling `setState()`
cancels the current playback. Rendering failures reject `finished` after restoring
the normal drawing.

Playback reconstructs the retained `$__history.undoStack`, including moves and
deletions, without changing saved state, grading data, or undo/redo stacks.
Pre-drawn content and solution overlays remain present. Longer strokes and moves
receive more time; clicks and deletions receive a small fixed allowance. All
steps together occupy the requested duration, with completion on the first
animation frame at or after that duration, including after background-tab delays.

Smooth playback progressively reveals strokes, interpolates edits where geometry
corresponds, and fades discrete additions, deletions, and ambiguous replacements.
Tag edits occur at construction boundaries. This is inferred motion, rather than
a recording of pointer movement or original drawing speed. Discarded undo branches
and the original use of undo/redo cannot be recovered. If there is no retained
history, `finished` resolves with `{ status: 'unavailable', reason }` and the final
drawing remains visible. Grading data alone does not contain construction order.

The local demo opens with a saved example, ready to replay without drawing first.
It includes duration and playback controls and a drawing-source selector for the
example, Question, All tools, and Instructor labels canvases. The source follows
the canvas you use; selecting Example drawing returns to the built-in example.

The path-integral demo compares two saved submissions with the same completed
circle and opposite traversal directions. In this exercise the drawing direction
defines the orientation of the contour for ∮C dz/z, giving +2πi counterclockwise
and −2πi clockwise. Replay exposes the method that the final picture hides.

The controls and preview lifecycle live in `replay-demo.js`, independently of the
page's editable canvases. `createReplayDemo(root, createView, options)` scopes its
controls to the supplied root and defaults to `replay-example.json`. Additional
instances can select an `exampleURL` and `exampleLabel`; saved alternatives connect
through `registerSavedSource(id, label, url)` and editable canvases through
`registerSource(id, label, sketch)`. The API adds no fields to the existing saved-data
format.

Run `npm test` for history/timing tests and `npm run test:browser` for Chromium and
WebKit rendering tests (install browsers first with `npx playwright install chromium webkit`).

### Plugins

They are located in the following [`directory`](https://github.com/SketchResponse/sketchresponse/tree/master/sketch_tool/lib/plugins/).

- **axes:**
  Adds horizontal and vertical axes with major and minor ticks and their associated gridlines. _Params:_ xmajor (major x tick spacing, default value: 1), ymajor (major x tick spacing, default value: 1), xminor (minor x tick spacing, default value: 0.25), yminor (minor y tick spacing, default value: 0.25).

- **background:**
  Sets a backgound image for the drawing canvas.

- **freeform:**
  Adds a button to the toolbar that lets user draw a spline. _Params:_ label (label of button), color (color of drawn spline).

- **horizontal-line & vertical-line:**
  Adds a button to the toolbar that lets user draw a horizontal/vertical line. _Params:_ label (label of button), color (color of line), dashStyle (possible values: 'dashed', 'longdashed', 'dotted', 'dashdotted', 'solid' (default value)).

- **image:**
  Adds an image to the drawing canvas. _Params:_ scale (default value 1), align (possible values, 'top', 'left', 'bottom', 'right', '' (default value)), offset (array of x, y offsets (default value[0, 0])).

- **point:**
  Add a button to the toolbar that lets user draw a point. _Params:_ label (label of button), color (color of drawn point), size (radius of point in pixels).

### Main dev dependencies

NPM modules (see [`package.json`](https://github.com/SketchResponse/sketchresponse/blob/master/sketch_tool/package.json))

- [`Babel`](https://babeljs.io)
- [`ESLint`](https://eslint.org)
- [`node-sass`](https://www.npmjs.com/package/node-sass)
- [`StyleLint`](https://stylelint.io)
- [`Webpack`](https://webpack.js.org)

### License

Please refer to the [LICENSE file](https://github.com/SketchResponse/sketchresponse/blob/master/LICENSE) in the root of the SketchResponse repository.
