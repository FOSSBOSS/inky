# Inky

A browser-native SVG drawing editor inspired by Inkscape. It is an independent project, not a port of Inkscape or an official Inkscape product.

## Run

No build, npm packages, server-side code, accounts or external CDNs are required. Serve the directory using any static HTTP server:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. For GitHub Pages, use Settings → Pages → Deploy from a branch → main → / (root). The expected site is https://fossboss.github.io/inky/ once enabled.

## v0.1

- Independent document tabs, viewports and undo/redo histories (100 snapshots per document).
- SVG-native objects; open multiple SVG files, drag and drop, and save as SVG.
- Rectangles, ellipses, lines, freehand paths, straight-segment pen, text creation.
- Selection, shift-click multi-selection, marquee, move, resize, numeric position/size, 90-degree rotation, keyboard nudging.
- Basic node editing on lines, polylines, polygons and explicit absolute M/L paths.
- Fill/stroke palette, stroke width, opacity, duplicate, in-app clipboard, grouping and z-order.
- Zoom at cursor, pan, page fitting, rulers, grid and 10-unit grid snapping.
- Object list, page dimensions and read-only SVG source.

Keyboard: S select, N nodes, R rectangle, E ellipse, L line, B pen, P pencil, T text, H pan. Space/middle mouse pans; wheel zooms. Shift constrains drawing proportions. Ctrl+Z/Shift+Ctrl+Z undo/redo; Ctrl+D duplicate; Ctrl+G/Shift+Ctrl+G group/ungroup; Ctrl+S saves, Ctrl+O opens. Enter finishes a pen path; click its first point to close. Escape cancels a pen path. Click palette for fill, Shift+click for stroke.

## Implementation

- `index.html`: semantic editor shell.
- `style.css`: interface and workspace layout.
- `js/svg.js`: SVG creation, parsing, sanitization, coordinate matrices and bounding boxes. This is the initial reusable geometry layer.
- `js/app.js`: document tabs, history, UI, camera, interaction and editing commands.

The SVG DOM is the source of truth; the separate overlay contains only editor handles and grid lines. Saved SVG does not contain editor overlays. Documents are in memory; save before reloading.

## Limitations / next milestones

This is an early prototype, not a production-ready replacement for Inkscape. Use copies of important SVG files. Import intentionally strips scripts, event handlers, external references, non-SVG elements (including Inkscape namedview and RDF metadata), and embedded stylesheets; visual fidelity is not guaranteed for complex SVG. It preserves basic SVG geometry and many SVG definitions but is not a complete security boundary or lossless round-trip editor. Text is currently created through a prompt, and imported text is not directly editable. Clipboard is internal; cross-document copied objects may depend on definitions in the source document. Ungrouping complex groups can change their rendering. No full Bézier curve/node editing, Boolean path operations, layer management, gradients UI, advanced snapping, multi-page documents, PNG export or persistence yet. Small screens hide the properties sidebar.

Priority: finish pen and node tools (cubic Bézier handles, segment types, joining/splitting); improve selection/transforms and snapping; add layers and alignment; improve SVG import fidelity and isolation; separate document state, commands and tools into modules; add automated browser regression tests. Keep the core usable in other browser CAD/drawing projects.

## License

The repository's existing MIT license applies to this independently written code. No original Inkscape source or icons are included. Inkscape source: https://gitlab.com/inkscape/inkscape.
