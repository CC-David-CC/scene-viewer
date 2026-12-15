const libraryRoot = '/assets/model-library/';
const catalogUrl = libraryRoot + 'kicad-3d-glb.json';
const pageSize = 40;
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const safePath = /^electronics\/kicad\/(?:[\w+-][\w.+-]*\/)+[\w+-][\w.+-]*\.glb$/;
const sha256 = /^[0-9a-f]{64}$/;

async function readCatalog(signal) {
  const response = await fetch(catalogUrl, {signal});
  if (!response.ok) throw Error('The KiCad library is unavailable.');
  const catalog = await response.json();
  if (catalog.schema !== 'webos-glb-catalog/1' || catalog.tier !== 'web' ||
      !/^[0-9a-f]{40,64}$/.test(catalog.revision) ||
      !Array.isArray(catalog.assets) || catalog.assets.length !== catalog.count ||
      catalog.assets.some(part => !safePath.test(part.path) || !sha256.test(part.sha256) ||
        !Number.isSafeInteger(part.bytes) || part.bytes < 12 ||
        !['id', 'title', 'category'].every(field => typeof part[field] === 'string' && part[field]))) {
    throw Error('The KiCad catalog could not be read.');
  }
  return catalog;
}

export async function readKiCadModel(revision, part, signal) {
  const path = part.path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(libraryRoot + revision + '/' + path, {signal});
  if (!response.ok) throw Error('The selected KiCad model is unavailable.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== part.bytes) throw Error('The KiCad model failed its size check.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== part.sha256) throw Error('The KiCad model failed its checksum.');
  return {name:part.path.split('/').at(-1), bytes};
}

export function mountKiCadPicker({trigger, signal, onSelect}) {
  const panel = make('section', {className:'scene-kicad-picker', hidden:true});
  panel.setAttribute('aria-label','KiCad models');
  const filters = make('div', {className:'scene-kicad-filters'});
  const search = make('input', {type:'search', placeholder:'Part name, package, or ID'});
  search.setAttribute('aria-label','Search KiCad models');
  const category = make('select');
  category.setAttribute('aria-label','KiCad category');
  const close = make('button', {type:'button', textContent:'Close library'});
  const notice = make('div', {role:'status'});
  const list = make('ul');
  const paging = make('div', {className:'scene-kicad-paging'});
  const previous = make('button', {type:'button', textContent:'Previous'});
  const next = make('button', {type:'button', textContent:'Next'});
  paging.append(previous, next);
  filters.append(search, category, close);
  panel.append(filters, notice, list, paging);
  trigger.setAttribute('aria-expanded','false');

  let catalog, loading, matches = [], page = 0;
  function choose(part, waitForRender = false) {
    setOpen(false);
    return onSelect(catalog.revision, part, waitForRender);
  }

  function visibleParts() {
    return matches.slice(page * pageSize, (page + 1) * pageSize);
  }

  function showPage() {
    const start = page * pageSize;
    const parts = visibleParts();
    list.replaceChildren();
    for (const part of parts) {
      const row = make('li');
      const select = make('button', {type:'button', textContent:part.title});
      select.addEventListener('click', () => choose(part));
      row.append(select);
      list.append(row);
    }
    const total = matches.length.toLocaleString();
    notice.textContent = parts.length ? `${start + 1}–${start + parts.length} of ${total} models` : 'No matching KiCad models.';
    previous.disabled = page === 0;
    next.disabled = start + pageSize >= matches.length;
    paging.hidden = matches.length <= pageSize;
    list.scrollTop = 0;
  }

  function filter() {
    if (!catalog) return;
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    matches = catalog.assets.filter(part =>
      (!category.value || part.category === category.value) && terms.every(term => part.searchText.includes(term)));
    page = 0;
    showPage();
  }

  async function setOpen(open) {
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) {
      trigger.focus();
      return;
    }
    search.focus();
    if (catalog || loading) return;
    search.disabled = category.disabled = true;
    paging.hidden = true;
    notice.textContent = 'Loading KiCad catalog…';
    loading = readCatalog(signal);
    try {
      catalog = await loading;
      for (const part of catalog.assets) {
        part.searchText = [part.title, part.category, part.id, part.package, part.source_file].join(' ').toLowerCase();
      }
      const categories = [...new Set(catalog.assets.map(part => part.category))].sort();
      category.replaceChildren(new Option('All categories',''), ...categories.map(name => new Option(name.replaceAll('_',' '),name)));
      search.disabled = category.disabled = false;
      filter();
      if (!panel.hidden && document.activeElement === document.body) search.focus();
    } catch (error) {
      if (!signal.aborted) notice.textContent = error.message + ' Close and reopen the library to retry.';
    } finally {
      loading = null;
    }
  }

  trigger.addEventListener('click', () => setOpen(panel.hidden), {signal});
  close.addEventListener('click', () => setOpen(false), {signal});
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    setOpen(false);
  }, {signal});
  search.addEventListener('input', filter, {signal});
  category.addEventListener('change', filter, {signal});
  previous.addEventListener('click', () => { page--; showPage(); }, {signal});
  next.addEventListener('click', () => { page++; showPage(); }, {signal});
  return {
    panel,
    async search(query, check) {
      if (loading) throw Error('The catalog is still loading.');
      await setOpen(true);
      check();
      if (signal.aborted || !catalog || panel.hidden) throw Error('The library is unavailable.');
      search.value = query;
      category.value = '';
      filter();
      return {total:matches.length, parts:visibleParts().map(({id, title}) => ({id, title}))};
    },
    select(id) {
      const parts = visibleParts().filter(item => item.id === id);
      if (signal.aborted || panel.hidden || !catalog || parts.length !== 1) {
        throw Error('Select one of the visible library results.');
      }
      return choose(parts[0], true);
    }
  };
}
