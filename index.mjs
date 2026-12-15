import {registerSceneCommands} from './commands.mjs';
import {mountKiCadPicker, readKiCadModel} from './kicad-picker.mjs';

const styles = new URL('./scene-viewer.css', import.meta.url).href;
const viewerURL = new URL('./upstream/index.html?default', import.meta.url).href;

const element = (tag, props = {}) => Object.assign(document.createElement(tag), props);

function plyIsGaussian(bytes) {
  const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const end = text.indexOf('end_header');
  if (end < 0) throw Error('The PLY header is incomplete or too large.');
  const header = text.slice(0, end);
  if (!/^format binary_little_endian 1\.0$/m.test(header)) throw Error('Only uncompressed binary little-endian Gaussian PLY is supported.');
  const fields = [...header.matchAll(/^property\s+\S+\s+(\S+)\s*$/gm)].map((m) => m[1]);
  const has = (name) => fields.includes(name);
  if (["x", "y", "z", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3", "f_dc_0", "f_dc_1", "f_dc_2"].every(has)) return true;
  return false;
}

function gltfDependencies(bytes, filename) {
  let json;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw Error('The glTF document is not valid JSON.'); }
  if (json.asset?.version !== '2.0') throw Error('Only glTF 2.0 documents are supported.');
  const refs = [...(json.buffers || []), ...(json.images || [])].map(x => x.uri).filter(uri => uri && !uri.startsWith('data:') && !uri.startsWith('blob:'));
  const base = filename.includes('/') ? filename.slice(0, filename.lastIndexOf('/') + 1) : '';
  return [...new Set(refs)].map(uri => {
    const decoded = decodeURIComponent(uri);
    if (/^[a-z]+:/i.test(decoded) || decoded.startsWith('/') || decoded.split('/').includes('..')) throw Error('External glTF resources must be in the authorized document folder.');
    return {uri: decoded, path: base + decoded};
  });
}

function workspacePath(value) {
  if (typeof value !== 'string' || !value) throw Error('Select a file in My files.');
  // The desktop picker returns `/relative/path`; workspace Files APIs accept
  // the same path without its UI-leading slash.
  return value.startsWith('/') ? value.slice(1) : value;
}

export function mount(host) {
  const root = element('section', {className:'window-content scene-viewer'});
  const link = element('link', {rel:'stylesheet', href:styles});
  const toolbar = element('div', {className:'scene-viewer-toolbar'});
  const open = element('button', {type:'button', textContent:'Open'});
  const library = element('button', {type:'button', textContent:'KiCad library'});
  const studio = element('button', {type:'button', textContent:'Edit in Splat Studio', hidden:true});
  const status = element('span', {role:'status', textContent:'Opening Scene Viewer…'});
  const frame = element('iframe', {title:'Scene Viewer', src:viewerURL, allow:'fullscreen; xr-spatial-tracking'});
  root.append(link, toolbar, frame);
  toolbar.append(open, library, studio, status);
  const controller = new AbortController();
  const signal = controller.signal;
  const workspace = host.storage.workspaceFileContext();
  let disposed = false, revision = 0, currentFile = null, bridgeReady = false, queuedLoad = null, modelRead;
  let phase = 'idle', partInfo = null, pending = null;

  function waitForModel(request) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending?.request === request) pending.finish('Model loading timed out.');
      }, 30000);
      pending = {
        request,
        finish(error) {
          clearTimeout(timer);
          pending = null;
          if (error) reject(Error(error));
          else resolve();
        }
      };
    });
  }
  const setStatus = (message) => { if (!disposed) status.textContent = message; };

  function startLoad(message) {
    pending?.finish('Model selection changed.');
    phase = 'loading';
    partInfo = null;
    modelRead?.abort();
    queuedLoad = null;
    studio.hidden = true;
    setStatus(message);
    return ++revision;
  }

  function postLoad() {
    if (!bridgeReady || !queuedLoad) return;
    const load = queuedLoad;
    queuedLoad = null;
    frame.contentWindow?.postMessage(load, location.origin, load.files.map(file => file.bytes));
  }

  function show(files, filename, request) {
    queuedLoad = {type:'webos-scene-load', files, request};
    setStatus('Loading ' + filename + '…');
    postLoad();
  }

  async function openModel(catalogRevision, part, waitForRender) {
    const request = startLoad('Reading ' + part.title + '…');
    partInfo = {id:part.id, title:part.title};
    const read = new AbortController();
    modelRead = read;
    try {
      const file = await readKiCadModel(catalogRevision, part, AbortSignal.any([signal, read.signal]));
      if (disposed || request !== revision) throw Error('Model selection changed.');
      currentFile = null;
      show([file], part.title, request);
      if (waitForRender) return waitForModel(request);
    } catch (error) {
      if (!disposed && request === revision) { phase = 'error'; setStatus(error.message); }
      if (waitForRender) throw Error('The selected model could not load.');
    } finally {
      if (modelRead === read) modelRead = undefined;
    }
  }

  const picker = mountKiCadPicker({trigger:library, signal, onSelect:openModel});
  frame.before(picker.panel);
  registerSceneCommands(host, {
    root, picker,
    inspect: () => {
      const panel = frame.contentDocument?.getElementById('panel-left');
      return {phase, part:partInfo && {...partInfo}, details:panel ? !panel.classList.contains('collapsed') : null};
    },
    details: () => {
      const button = frame.contentDocument?.getElementById('panel-toggle');
      if (!button || !bridgeReady) throw Error('Wait for Scene Viewer to open.');
      button.click();
    }
  });

  async function choose() {
    if (disposed) return;
    try {
      const path = await host.storage.pickWorkspaceFile({extensions:['.glb', '.gltf', '.ply'], signal});
      if (path) await openPath(path);
    } catch (error) { if (!disposed) setStatus(error?.message || String(error)); }
  }

  async function openPath(candidatePath, expectedSha = null) {
    if (disposed) return;
    const path = workspacePath(candidatePath);
    const token = startLoad('Reading ' + path.split('/').at(-1) + '…');
    try {
      const context = await workspace;
      if (!context.valid()) throw Error('The Files workspace is no longer available.');
      const doc = await context.files.read(path, {signal});
      if (expectedSha && doc.sha256 !== expectedSha) throw Error('This file changed in Files. Reopen its current revision.');
      const filename = path.split('/').at(-1);
      const ext = filename.split('.').at(-1).toLowerCase();
      let files = [{name:filename, bytes:new Uint8Array(doc.data).buffer}];
      if (ext === 'gltf') {
        const dependencies = gltfDependencies(new Uint8Array(doc.data), path);
        for (const dependency of dependencies) {
          try {
            const sibling = await context.files.read(dependency.path, {signal});
            files.push({name:dependency.uri, bytes:new Uint8Array(sibling.data).buffer});
          } catch (error) {
            if (token !== revision || disposed) return;
            setStatus('Missing ' + dependency.uri + '. Choose the authorized sibling file to continue.');
            const selected = await host.storage.pickWorkspaceFile({extensions:['.' + dependency.uri.split('.').at(-1)], signal});
            if (!selected) throw Error('Missing glTF dependency: ' + dependency.uri);
            const selectedPath = workspacePath(selected);
            if (selectedPath.split('/').at(-1) !== dependency.uri.split('/').at(-1)) throw Error('Selected file does not match missing dependency ' + dependency.uri + '.');
            const sibling = await context.files.read(selectedPath, {signal});
            files.push({name:dependency.uri, bytes:new Uint8Array(sibling.data).buffer});
          }
        }
      } else if (ext === 'ply') {
        if (!plyIsGaussian(new Uint8Array(doc.data))) throw Error('This PLY is an ordinary mesh or point cloud. Scene Viewer currently accepts Gaussian PLY; use its existing Open With handler for this file.');
      } else if (ext !== 'glb') throw Error('Unsupported file type.');
      if (token !== revision || disposed) return;
      currentFile = {path, sha256:doc.sha256, acceptedRevision:doc.acceptedRevision, owner:context.owner, splat:ext === 'ply'};
      studio.hidden = !currentFile.splat;
      show(files, filename, token);
    } catch (error) {
      if (token === revision && !disposed) { phase = 'error'; setStatus(error?.message || String(error)); }
    }
  }

  open.addEventListener('click', choose, {signal});
  studio.addEventListener('click', () => {
    const file = currentFile;
    if (file && !disposed) host.desktop.openAccountFile('splat-studio', file, {matchAppOnly:true});
  }, {signal});
  window.addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type === 'webos-scene-bridge-ready') {
      bridgeReady = true;
      postLoad();
    }
    if (data?.type === 'webos-scene-renderer-error') { phase = 'error'; setStatus(data.message); pending?.finish('Renderer unavailable.'); }
    if (data?.request !== revision) return;
    if (data.type === 'webos-scene-ready') {
      phase = 'ready';
      setStatus('Scene loaded. Drag to orbit. Scroll or pinch to zoom.');
      pending?.finish();
    }
    if (data.type === 'webos-scene-error') {
      phase = 'error';
      setStatus('Could not load scene: ' + data.error + '. Select the model to retry.');
      pending?.finish('The viewer could not render the selected model.');
    }
  }, {signal});
  frame.addEventListener('load', () => {
    const launch = host.w.launchContext;
    if (launch?.path && launch.storage === 'account') openPath(launch.path, launch.sha256);
    else if (host.w.previewBytes) {
      const bytes = new Uint8Array(host.w.previewBytes);
      setStatus('This launch supplied preview bytes without an authorized workspace path. Use Open to choose a file.');
      void bytes;
    } else setStatus('Open a model or try the KiCad library.');
  }, {signal});
  return {element:root, ready:Promise.resolve(), dispose() { disposed = true; pending?.finish("Scene Viewer closed."); controller.abort(); revision++; frame.src = 'about:blank'; root.remove(); }};
}
