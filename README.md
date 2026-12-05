# Scene Viewer

WebOS entry: `dist/index.mjs`, exporting synchronous `mount(host)`. The entry loads an isolated PlayCanvas Model Viewer frame so each desktop window owns its camera, controls, render loop, and graphics resources. Authorized files are read from the account workspace and passed to the renderer as local bytes.

Build from this repository with Node.js 22.22+ and `npm run build`. This runs `npm ci` and the pinned upstream production build, then writes `dist/index.mjs`, its adapter stylesheet, and the full upstream runtime under `dist/upstream/`. To run the viewer independently, serve `dist/` over HTTP and open `dist/upstream/index.html`.

The adapter handles `.glb`, glTF 2.0 plus authorized sibling dependencies, and uncompressed binary little-endian Gaussian PLY. Gaussian files need position, opacity, scale, rotation and SH DC fields. Other PLY schemas show a clear message so the desktop's existing PLY handlers remain available. The Studio action sends the current authorized file identity through the desktop's account file activation API.

See [UPSTREAM.md](UPSTREAM.md) for upstream and runtime asset details.
