import {cp, mkdir, rm, copyFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root = path.dirname(fileURLToPath(import.meta.url));
const upstream = path.join(root, 'upstream');
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, {cwd:upstream, stdio:'inherit'});
  if (result.status !== 0) throw Error(`${cmd} ${args.join(' ')} failed (${result.status ?? result.signal})`);
};
run('npm', ['ci']);
run('npm', ['run', 'build']);
const dist = path.join(root, 'dist');
await rm(dist, {recursive:true, force:true});
await mkdir(dist, {recursive:true});
await copyFile(path.join(root, 'index.mjs'), path.join(dist, 'index.mjs'));
await copyFile(path.join(root, 'scene-viewer.css'), path.join(dist, 'scene-viewer.css'));
await cp(path.join(upstream, 'dist'), path.join(dist, 'upstream'), {recursive:true});
