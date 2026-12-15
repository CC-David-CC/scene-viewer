# Scene Viewer

WebOS entry: `dist/index.mjs`, exporting synchronous `mount(host)`. The entry loads an isolated PlayCanvas Model Viewer frame so each desktop window owns its camera, controls, render loop, and graphics resources. Authorized files are read from the account workspace and passed to the renderer as local bytes.

Build from this repository with Node.js 22.22+ and `npm run build`. This runs `npm ci` and the pinned upstream production build, then writes `dist/index.mjs`, its adapter stylesheet, and the full upstream runtime under `dist/upstream/`. To run the viewer independently, serve `dist/` over HTTP and open `dist/upstream/index.html`.

The adapter handles `.glb`, glTF 2.0 plus authorized sibling dependencies, and uncompressed binary little-endian Gaussian PLY. Gaussian files need position, opacity, scale, rotation and SH DC fields. Other PLY schemas show a clear message so the desktop's existing PLY handlers remain available. The Studio action sends the current authorized file identity through the desktop's account file activation API.

See [UPSTREAM.md](UPSTREAM.md) for upstream and runtime asset details.

## Inspect a model in WebOS

Open **3D → Scene Viewer → KiCad library**. Search for **BatteryClip Keystone 54**, select the clip and drag the model to inspect the tabs. Search again for **7SegmentLED LTS6760** to replace it. In windows up to 760 CSS pixels wide the model gets the full width. Use **Toggle model details** at the upper left to show the mesh information. Press Enter on the same button to return to the model.

### Chromium compatibility

On December 15, 2026 the review build loaded both library parts and supported mouse or emulated touch rotation at 1366, 820 and 390 pixels. The tests read the renderer from the viewer’s WebGL 2 context.

| Renderer | Guest library workflow | Time to first model in these runs |
| --- | --- | --- |
| NVIDIA RTX PRO 6000 Blackwell via ANGLE Vulkan | Passed | 1–3 seconds |
| SwiftShader software WebGL 2 | Passed | 5–7 seconds |

The desktop checks covered minimizing, restoring, keyboard resizing, tiling and maximizing. A discrete GPU was optional for these small models. Large scenes, Intel graphics, physical touch devices, signed-in mobile workflows and Gaussian room editing still need separate verification.

### Bottom toolbar

Open a model, then use the controls along the bottom for Camera, Sky, Light,
Settings and View. Tap an active icon again to close its panel. The separate
camera mode control switches between orbit and fly. When model details cover a
narrow window, close the details panel to return to these controls.

The guest Chromium rehearsal used NVIDIA RTX PRO 6000 and SwiftShader. It
covered both library parts at desktop, emulated phone and emulated tablet sizes,
plus a half-width desktop window. In each layout the five panels opened and
closed, and the camera switched from orbit to fly and back. Sharing links and
snapshot exports were outside this check.

### Window regression test

After building, install Python Playwright and its Chromium browser. Run `python3 tests/window.py /path/to/model.glb` with a small standalone mesh. Set `CHROMIUM` to use a specific executable. The test uses SwiftShader, serves the local files through Playwright, checks toolbar visibility below a simulated desktop title bar, resizes the viewer, operates the details button with touch and keyboard, hides and restores the frame, and checks for graphics errors.

## Signed-in window commands

Use the Desktop command registry for the focused Scene Viewer window. Guests can use the same library with the visible controls. The commands operate on public catalog entries and do not read account file paths or return model bytes.

| Command | Input | Result |
| --- | --- | --- |
| `search-models` | `{"query":"BatteryClip Keystone 54"}` | Opens the library, searches all categories and returns up to 40 visible part IDs and titles. |
| `select-model` | `{"id":"Battery__BatteryClip_Keystone_54_D16-19mm"}` | Selects a visible result and waits for the corresponding renderer acknowledgement. |
| `inspect` | `{}` | Returns load phase, public part metadata when available and whether details are visible. |
| `toggle-details` | `{}` | Uses the viewer’s details button and returns updated state. |

Run `node --test tests/commands.test.mjs` to check session boundaries, argument validation, disposal and selection changes.

### Signed-in browser checks

A disposable account opened a standalone GLB from Files, tiled the viewer
beside Files, and reopened it. The desktop command registry then searched
for BatteryClip Keystone 54, selected the listed ID and waited for the model
to render. The details command and the visible button changed the same panel.
NVIDIA RTX PRO 6000 and SwiftShader both passed. Closing the window invalidated
its commands.

Use only the IDs returned on the visible page. The search accepts 1 to 96
characters. A blank query, unknown part, hidden window, open dialog or expired
session causes an error. Refocus the viewer or repeat the search before retrying.
