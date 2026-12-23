# Inky

A vector drawing editor in the style of Inkscape that runs entirely in the browser. It is a static web page: no build step, server, account or external libraries.

Inky is an independent project written from scratch. It is not a port of Inkscape, contains none of its source or icons, and is not made or endorsed by the Inkscape project.

## Run it

**On GitHub Pages:** in the repository, open Settings → Pages, choose "Deploy from a branch", then `main` and `/ (root)`. The site appears at https://fossboss.github.io/inky/.

**On your computer:** browsers block modules on `file://`, so use any static server:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## What it does

- **Documents:** tabs, each with its own view and undo history. Open, import, drag and drop, save SVG, save plain SVG. Open documents are kept in the browser and come back after a reload.
- **Tools:** select (move, scale, rotate, skew), nodes, rectangle, ellipse, star and polygon, spiral, Bézier pen, pencil, calligraphy, text, gradient, paint bucket, colour picker, eraser, measure, zoom.
- **Paths:** full cubic node editing (corner, smooth, symmetric, auto), union, difference, intersection, exclusion, division, combine, break apart, inset, outset, simplify, stroke to path. Curves stay curves.
- **Objects:** layers, groups, clones, clips, masks, align and distribute, transform, z-order, guides, grid, snapping.
- **Style:** RGB, HSL and CMYK pickers, linear and radial gradients, dashes, markers, blur, blend modes, simple filters.
- **Text:** typing on the canvas, fonts, spacing, alignment, text on a path.
- **Export:** PNG, JPEG, WebP or SVG of the page, drawing, selection or a custom area at any DPI. For PDF, print and choose "Save as PDF".

Shortcuts follow Inkscape where the browser allows. Press `?` for the list.

## Working with Inkscape

Files use Inkscape's own SVG extensions, so layers, stars, spirals, node types, guides and page units stay editable in both programs.

## Not supported

- Converting text to paths: browsers do not expose font outlines.
- 3D boxes, connectors, spray, tweak, mesh gradients, bitmap tracing, extensions, multiple pages, canvas rotation.
- Editing live path effects. The resulting shape is shown and kept.
- Flowed text from Inkscape is dropped on import.
- CMYK sliders are only a way to choose an RGB colour.

Opening a file removes scripts, event handlers, external links, embedded HTML and animation. `<style>` rules become inline styles. Inky says when it leaves something out, and saving then asks for a new file instead of overwriting the original.

## Code

| File | Contents |
| --- | --- |
| `js/geom.js` | Matrices, units, path parsing, Bézier maths, curve fitting, shapes. No DOM. |
| `js/boolean.js` | Boolean operations, stroke outlines, offsets. No DOM. |
| `js/trace.js` | Flood fill on pixels, and tracing the result into a clean path. No DOM. |
| `js/svg.js` | Sanitising import, transforms, bounding boxes, ids and references |
| `js/editor.js` | Documents, history, selection, camera, snapping, overlay |
| `js/paint.js` | Colours, gradients, blur, markers |
| `js/commands.js` | Every command, with its label and shortcut, and the menus |
| `js/tools.js`, `js/nodetool.js`, `js/texttool.js`, `js/bucket.js` | Canvas tools |
| `js/ui.js`, `js/panels.js`, `js/icons.js` | Interface |
| `js/app.js` | Start-up, pointer, keyboard, clipboard, session |

## Tests

```sh
node --test tests/                    # geometry, and the editor in Chrome
BROWSER=firefox node --test tests/    # the same in Firefox
```

Needs Node 18 or later and nothing to install. The browser tests use the Chrome, Chromium or Firefox on your computer (set `CHROME` or `FIREFOX` to its path if it is not found) and are skipped without one.

## Licence

MIT
