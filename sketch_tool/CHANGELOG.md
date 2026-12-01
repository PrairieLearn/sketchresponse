# @prairielearn/sketchresponse

## 0.4.0

### Minor Changes

- 76c504d: Add opt-in host MathJax 4 drawing tags with `tag.mathjax`, preserving literal SVG text by default and existing explicit KaTeX support. Wait for host startup, retain rendered contents across redraws, recover failed content on later renders, and remeasure tags after visibility or font changes. Python drawing conversion preserves ordinary tags across all tool state formats, and solution annotations toggle with their overlay geometry, including newly mounted tags.

### Patch Changes

- 0b9d874: Fix spline and polyline tools extending the last pre-drawn curve from the initial state: the first click after loading now starts a new curve.

## 0.3.1

### Patch Changes

- 675aed5: Update the bundled KaTeX renderer to prevent inherited prototype properties from enabling trusted rendering or changing renderer settings.

## 0.3.0

### Minor Changes

- e0798e1: Render toolbar labels with a host-provided MathJax instance, including dropdown and responsive overflow labels.

## 0.2.1

### Patch Changes

- Keep the Help dialog readable and keyboard-operable on narrow canvases, and restore visible focus after keyboard selection from the overflow toolbar.

## 0.2.0

### Minor Changes

- 05f5f01: Scale canvases to fit their containers and move overflowing toolbar controls into a More menu.

## 0.1.4

### Patch Changes

- 28e9bb2: Remove the attribution footer and legal popup from the editor.

## 0.1.3

### Patch Changes

- a52c0e5: Restore loading and internal state handling for overlays while continuing to exclude them from exported submissions and grading data.

## 0.1.2

### Patch Changes

- d9c451d: Exclude overlay tools from saved state and grading data.

## 0.1.1

### Patch Changes

- 72e5b7c: Add the `overlay` CSS class to overlay shapes so integrations can style or toggle their visibility.

## 0.1.0

### Minor Changes

- 430659e: Add overlay rendering support for tools

## 0.0.2

### Patch Changes

- 3ae0c3b: Initial release
