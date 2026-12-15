import test from 'node:test';
import assert from 'node:assert/strict';
import {registerSceneCommands} from '../commands.mjs';

function setup() {
  const handlers = new Map();
  const releases = [];
  const win = {hidden:false, classList:{contains:name=>name === 'focused'}};
  const root = {isConnected:true, closest:key=>key === '.window' ? win : null};
  const host = {
    subject:'user',
    storage:{signedInSubject:()=>host.subject},
    commands:{register:({id},fn)=>{ handlers.set(id,fn); return () => handlers.delete(id); }},
    onDispose:fn=>releases.push(fn),
    signal:new AbortController().signal
  };
  const state = {phase:'idle',part:null,details:false};
  const api = {
    root,
    inspect:()=>({...state}),
    details:()=>{ state.details = !state.details; },
    picker:{search:query=>query, select:async id=>Object.assign(state,{phase:'ready',part:{id}})}
  };
  return {handlers, win, host, api, releases, state};
}

test('guest exclusion and disposal', () => {
  const {host, api, releases, handlers} = setup();
  host.subject = '';
  registerSceneCommands(host, api);
  assert.equal(handlers.size, 0);
  host.subject = 'user';
  registerSceneCommands(host, api);
  assert.equal(handlers.size, 4);
  releases.forEach(fn=>fn());
  assert.equal(handlers.size, 0);
});

test('reject invalid arguments, hidden windows and changed sessions', async t => {
  const {host, api, handlers, win} = setup();
  globalThis.document = {hidden:false, querySelector:()=>null};
  t.after(()=>{ delete globalThis.document; });
  registerSceneCommands(host, api);
  const search = handlers.get('search-models');
  for (const args of [null, [], {}, {query:''}, {query:' '}, {query:'a'.repeat(97)}, {query:'x', path:'x'}]) {
    await assert.rejects(search(args), /Invalid/);
  }
  win.hidden = true;
  await assert.rejects(search({query:'LED'}), /Focus/);
  win.hidden = false;
  assert.equal(await search({query:'LED'}), 'LED');
  api.picker.search = () => { host.subject = 'different'; };
  await assert.rejects(search({query:'LED'}), /Focus/);
});

test('wait for ready, reject superseded selection, and report details state', async t => {
  const {host, api, handlers, state} = setup();
  globalThis.document = {hidden:false, querySelector:()=>null};
  t.after(()=>{ delete globalThis.document; });
  registerSceneCommands(host, api);
  const select = handlers.get('select-model');
  assert.equal((await select({id:'LED'})).part.id, 'LED');
  assert.equal((await handlers.get('toggle-details')({})).details, true);
  api.picker.select = async () => {state.phase='loading';};
  await assert.rejects(select({id:'LED'}), /changed/);
  api.picker.select = async () => {state.phase='ready';state.part={id:'other'};};
  await assert.rejects(select({id:'LED'}), /changed/);
});
