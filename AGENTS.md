# Inky development handoff

Goal: an independent Inkscape-like SVG drawing application for GitHub Pages, with familiar UI and document tabs. Prioritize drawing mechanics and standard SVG interoperability over feature count. Do not introduce a backend or mandatory build without a compelling reason. Keep geometry/interaction modules suitable for reuse in DS (DraftSight-style schematic editor).

Current v0.1 uses native SVG DOM as source of truth, a separate SVG overlay for editing UI, and one history/camera per document. No external dependencies. Read README.md for limitations. Existing repository MIT license is retained; do not copy GPL Inkscape source without reviewing licensing.

Important: don't serialize overlay elements into output. Work in SVG user coordinates, converting screen coordinates using the screen CTM. Use DOMMatrix consistently (SVGMatrix.multiply may reject DOMMatrix). History snapshots occur at gesture completion, not each pointermove. Importing arbitrary SVG is security-sensitive; currently sanitization is deliberately lossy. Improve isolation before supporting embedded CSS or additional active elements.

Next: split interaction tools and document commands into modules; implement genuine cubic Bézier pen and node editing; test transform handles, nested SVG groups, imported paths, keyboard interactions and SVG round-trips; add layers, alignment and snapping.

Validation performed on v0.1: Node syntax checks and Chromium interaction smoke tests with the same HTML/CSS/JS injected into a blank test page (local HTTP navigation blocked in test environment). Tested drawing rect/ellipse, movement, undo/redo, grouping/ungrouping, independent tabs, SVG import with script removal, node display and SVG download. Real deployed hosting, Firefox and mobile still need verification.
