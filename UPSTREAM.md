# Upstream source and runtime

Scene Viewer builds PlayCanvas Model Viewer **5.10.0**, upstream commit `64fc51b3949239bd433484be1ee79a7bf0f6180b` from https://github.com/playcanvas/model-viewer. `upstream/` contains the pinned upstream source and its original `package-lock.json` and MIT `LICENSE`. Its PlayCanvas engine is pinned in that lockfile. The build copies the complete upstream `dist/`, including static assets, skyboxes, Basis, Draco and other runtime decoders, into `dist/upstream/`.

The small WebOS adapter in the repository root forwards explicitly granted local file bytes to an isolated upstream viewer frame. The upstream viewer source has a narrow message bridge and latest-request guard so host windows do not share camera or input state.

Build with `npm run build` (Node.js 22.22+ and npm). The independently runnable upstream page is `dist/upstream/index.html`; serve the `dist/` directory over HTTP. The WebOS component entry is `dist/index.mjs`.

The pinned app build sets esbuild `keepNames: false`. PlayCanvas constructs its Gaussian sorter worker from `SortWorker.toString()`; name preservation injects an external `__name` helper into the serialized function, which is unavailable in the Blob worker and prevents rendering splats.

The WebOS window integration also adjusts the PlayCanvas details panel for narrow frames, exposes its toggle as a keyboard-accessible button and skips zero-sized render targets while a window is hidden. These changes are local to the WebOS integration branch.

The WebOS wrapper uses the desktop content height below the title bar. Viewer styles keep the popup controls available beside docked details and clear of the touch resize handle.
