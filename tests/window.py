"""Check the built viewer with Python Playwright and a local GLB model."""
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1] / 'dist' / 'upstream'
model = Path(sys.argv[1]).read_bytes()
assert model.startswith(b'glTF') and (root / 'index.html').is_file()


def serve(route):
    url = urlsplit(route.request.url)
    if url.netloc != 'viewer.test':
        return route.abort()
    if url.path == '/':
        return route.fulfill(content_type='text/html', body="""
          <style>
            body{margin:0;height:100vh;overflow:hidden}
            header{height:48px}
            .window-content{height:calc(100% - 48px);overflow:auto}
          </style>
          <link rel="stylesheet" href="/scene-viewer.css">
          <script>window.addEventListener('message', e => {
            if(e.origin === location.origin) window.eventType = e.data.type;
          });</script>
          <header>Scene Viewer</header>
          <section class="window-content scene-viewer">
            <div class="scene-viewer-toolbar"><button>Open</button></div>
            <iframe src="/index.html?default"></iframe>
          </section>""")
    if url.path == '/scene-viewer.css':
        return route.fulfill(path=root.parent / 'scene-viewer.css')
    if url.path == '/model.glb':
        return route.fulfill(body=model)
    asset = (root / url.path.lstrip('/')).resolve()
    if root not in asset.parents or not asset.is_file():
        return route.abort()
    route.fulfill(path=asset)


def check_toolbar(page, frame):
    assert page.locator('.window-content').evaluate(
        'e => e.scrollTop === 0 && e.clientHeight === e.scrollHeight')
    buttons = frame.locator('#popup-buttons-parent > .popup-button')
    expect(buttons).to_have_count(5)
    mode = frame.locator('#camera-mode-button')
    for control in [*buttons.all(), mode]:
        expect(control).to_be_in_viewport(ratio=1)
        assert control.evaluate("""button => {
            const {x, y, width, height} = button.getBoundingClientRect();
            return [2, width / 2, width - 2].every(dx =>
                button.contains(document.elementFromPoint(x + dx, y + height / 2)));
        }""")
    buttons.last.tap()
    expect(frame.locator('#view-panel')).to_be_visible()
    buttons.last.tap()
    expect(frame.locator('#view-panel')).to_be_hidden()
    mode.tap()
    expect(mode).to_have_class(re.compile(r'\bfly\b'))
    mode.tap()
    expect(mode).to_have_class(re.compile(r'\borbit\b'))


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    for start in (390, 766, 1200):
        page = browser.new_page(viewport=dict(width=start, height=750), has_touch=True)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda e: errors.append(e.text) if 'GL_INVALID' in e.text else None)
        page.route('**/*', serve)
        page.goto('https://viewer.test/')
        page.wait_for_function('Boolean(window.eventType)')
        assert page.evaluate('window.eventType') == 'webos-scene-bridge-ready', errors
        page.evaluate("""async () => {
            const bytes = await (await fetch('/model.glb')).arrayBuffer();
            frames[0].postMessage({type:'webos-scene-load',request:1,
                files:[{name:'model.glb',bytes}]},location.origin,[bytes]);
        }""")
        page.wait_for_function("window.eventType === 'webos-scene-ready'")
        frame = page.frames[1]
        panel = frame.locator('#panel-left')
        toggle = frame.get_by_role('button', name='Toggle model details')
        collapsed = re.compile(r'\bcollapsed\b')
        check_toolbar(page, frame)
        if start > 760:
            expect(panel).not_to_have_class(collapsed)
            page.set_viewport_size(dict(width=390, height=750))
        expect(panel).to_have_class(collapsed)
        toggle.tap()
        expect(panel).not_to_have_class(collapsed)
        toggle.press('Enter')
        expect(panel).to_have_class(collapsed)
        for display in ['none', 'block']:
            page.locator('iframe').evaluate('(f, value) => f.style.display = value', display)
            page.wait_for_timeout(350)
        frame.wait_for_function("""() => {
            const c = document.querySelector('#application-canvas');
            return c.width >= 380 && c.height > 0 && !c.getContext('webgl2').isContextLost();
        }""")
        check_toolbar(page, frame)
        assert not errors, errors
        page.close()
    browser.close()
