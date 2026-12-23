# Inky development notes

Goal: an independent Inkscape-like SVG drawing application for GitHub Pages, with familiar UI and document tabs. Prioritise drawing mechanics and standard SVG interoperability over feature count. No backend, no mandatory build, no runtime dependencies without a compelling reason. Keep geometry and interaction modules reusable in DS (a DraftSight-style schematic editor). The repository is MIT: do not copy GPL Inkscape source or icons.

README.md lists the modules and known gaps.

## Rules that keep it working

- The live SVG DOM is the source of truth. Editor graphics go in the separate `#overlay` and must never be serialised.
- Overlay graphics are drawn in screen pixels, documents in root user units. Convert with `toScreen` / `toUser` in `editor.js`. Element-to-root matrices come from `S.toRoot`, which multiplies transform attributes and does not depend on zoom.
- Matrices are plain `{a,b,c,d,e,f}` objects from `geom.js`, not DOMMatrix, so geometry runs in Node.
- Call `commit(label)` once per finished gesture, never per pointer move. Undo replaces the whole root element, so do not hold element references across it.
- `S.settle` folds transforms into geometry, but keeps the transform attribute when an element uses gradients, clips, masks or filters, because those live in the element's coordinates. It can replace a circle with an ellipse: use its return value.
- `geom.js`, `boolean.js` and `trace.js` must stay free of DOM access.
- The paint bucket reads the drawing as pixels, so it works asynchronously: check that the document has not changed before inserting the result.
- All outside SVG goes through `S.parseSVG`. Never insert `<style>` elements, external references or unsanitised attributes; check user-entered attributes with `S.safeAttr`.
- Inkscape 1.2 ignores plain `href` (write `xlink:href`), `clip-path`/`mask` given as CSS (write attributes) and `feDropShadow` (use basic primitives).
- The overlay outline makes a selected shape look drawn even when it has no paint. Never let a normal action leave an object without both fill and stroke unnoticed (see `keepVisible` in `paint.js`).

## Checking changes

Run `node --test tests/` and `BROWSER=firefox node --test tests/`. For file-format changes, also render the saved file with `inkscape file.svg --export-type=png` and compare.

## Ideas for next steps

Editable elliptical arcs, multiple pages, symbols, pattern fills, per-character text styles, touch gestures (pinch zoom), and automated tests in Safari.
