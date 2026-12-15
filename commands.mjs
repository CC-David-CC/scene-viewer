// Commands act on this window's visible public library, never arbitrary file paths.
export function registerSceneCommands(host, {root, inspect, picker, details}) {
  const owner = host.storage.signedInSubject?.();
  if (!owner || !host.commands) return;

  function requireFocus() {
    const win = root.closest('.window');
    if (host.signal.aborted || !root.isConnected || owner !== host.storage.signedInSubject() ||
        !win?.classList.contains('focused') || win.hidden || win.classList.contains('rolled') ||
        root.closest('[inert]') || document.hidden || document.querySelector('dialog[open]')) {
      throw Error('Focus this Scene Viewer window first.');
    }
  }

  function register(id, description, properties, run) {
    const required = Object.keys(properties);
    const parameters = {type:'object', properties, required, additionalProperties:false};
    const remove = host.commands.register({id, description, parameters}, async args => {
      if (!args || typeof args !== 'object' || Array.isArray(args) ||
          Reflect.ownKeys(args).length !== required.length ||
          required.some(key => !Object.hasOwn(args, key) || typeof args[key] !== 'string' ||
            !args[key].trim() || args[key].length > properties[key].maxLength)) {
        throw Error('Invalid command arguments.');
      }
      requireFocus();
      const result = await run(args);
      requireFocus();
      return result;
    });
    host.onDispose(remove);
  }

  register('inspect', 'Read the load state, public part and model details visibility.', {}, inspect);
  register('search-models', 'Search the KiCad library and show the first page of matches.',
    {query:{type:'string', minLength:1, maxLength:96}}, ({query}) => picker.search(query, requireFocus));
  register('select-model', 'Load a visible KiCad result by exact ID and wait for the viewer.',
    {id:{type:'string', minLength:1, maxLength:512}}, async ({id}) => {
      await picker.select(id);
      const result = inspect();
      if (result.phase !== 'ready' || result.part?.id !== id) throw Error('Model selection changed.');
      return result;
    });
  register('toggle-details', 'Show or hide the model details panel.', {}, () => {
    details();
    return inspect();
  });
}
