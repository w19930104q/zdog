# Cross-backend parity check

`node test/cross-backend.js` renders the fixed scene in
[`fixed-scene.js`](./fixed-scene.js) from one updated Zdog graph to a
recording Canvas 2D context and a mock SVG tree. It compares:

- labeled paint order, including equal-depth creation order and cylinder
  base sorting;
- normalized edge commands from Canvas calls and parsed SVG `d` paths;
- stroke color, width, cap, join, fill, and backface visibility;
- centerline and stroked ink bounding boxes per layer and for the whole
  scene.

The script writes `output/cross-backend-report.json` and
`output/fixed-scene.svg`. `npm test` runs the parity check and ESLint.

The fixed scene includes a stroke-only hollow Cylinder, two z-stacked
faces, a backface-culled face, a rounded rectangle, and a round-capped
polyline. It also checks the legacy filled Cylinder surface path and
Cylinder `backface`/`frontFace` synchronization.
