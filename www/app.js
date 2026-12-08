'use strict';
// AppLauncher page: renders sections of bento tiles, launches them through the local server,
// lets you drag to reorder, resize and edit. Everything personal lives in the data folder,
// served by server.ps1 at /api/data.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SIZES = ['1x1', '2x1', '2x2'];

const state = {
  config: {}, sections: [], tiles: [], layout: { sections: [], order: {}, sizes: {} }, icons: {},
  repos: [], status: {}, docker: { available: false, states: {} },
  filter: localStorage.getItem('al.filter') || 'all', query: '', edit: false,
};

// ---------------------------------------------------------------- server
async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'X-AppLauncher': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
async function upload(id, kind, file) {
  const r = await fetch(`/api/icon?id=${encodeURIComponent(id)}&kind=${kind}`, { method: 'POST', headers: { 'X-AppLauncher': '1' }, body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  state.icons = j.icons;
}

// ---------------------------------------------------------------- data
async function load() {
  const d = await api('/api/data');
  Object.assign(state, { config: d.config || {}, sections: d.sections || [], tiles: d.tiles || [], icons: d.icons || {} });
  const l = d.layout || {};
  state.layout = { sections: l.sections || [], order: l.order || {}, sizes: l.sizes || {} };
  if (state.filter !== 'all' && !state.sections.some(s => s.id === state.filter)) state.filter = 'all';
  greet();
  render();
  if (state.sections.some(s => s.kind === 'github')) loadRepos();
  refreshStatus();
  refreshDocker();
}
async function loadRepos(refresh) {
  try { const g = await api('/api/github' + (refresh ? '?refresh=1' : '')); state.repos = g.repos || []; }
  catch (e) { state.repos = []; state.repoError = e.message; }
  render();
}

function orderedSections() {
  const ids = state.layout.sections.filter(id => state.sections.some(s => s.id === id));
  for (const s of state.sections) if (!ids.includes(s.id)) ids.push(s.id);
  return ids.map(id => state.sections.find(s => s.id === id));
}
function repoTiles(sec) {
  return state.repos
    .filter(r => (sec.showForks || !r.fork) && (sec.showArchived || !r.archived))
    .map(r => ({ id: 'gh-' + r.name, section: sec.id, name: r.name, desc: r.description || '', size: '1x1', url: r.url, publicUrl: r.homepage || '',
                 tag: r.private ? 'private' : (r.language || ''), github: true }));
}
function tilesOf(sec) {
  const all = sec.kind === 'github' ? repoTiles(sec) : state.tiles.filter(t => t.section === sec.id);
  const order = state.layout.order[sec.id] || [];
  const byId = new Map(all.map(t => [t.id, t]));
  const out = order.filter(id => byId.has(id)).map(id => byId.get(id));
  for (const t of all) if (!order.includes(t.id)) out.push(t);
  return out;
}
const sizeOf = t => state.layout.sizes[t.id] || t.size || '1x1';
const findTile = id => {
  for (const s of state.sections) { const t = tilesOf(s).find(x => x.id === id); if (t) return t; }
  return null;
};

// ---------------------------------------------------------------- greeting
function greet() {
  const list = (state.config.greetings || []).filter(Boolean);
  if (!list.length) { $('#greeting').textContent = 'Your apps, one click away.'; return; }
  const last = Number(localStorage.getItem('al.greet'));
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === last) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
  localStorage.setItem('al.greet', String(i));
  $('#greeting').textContent = list[i];
}

// ---------------------------------------------------------------- render
function hue(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const GH_ICON = '<svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';

function tileHtml(t) {
  const size = sizeOf(t);
  const icon = state.icons[t.id], thumb = state.icons[t.id + '.thumb'];
  let chip;
  if (icon) chip = `<img src="/icons/${esc(icon)}" alt="">`;
  else if (t.github) chip = GH_ICON;
  else if (t.icon && [...t.icon].length <= 3) chip = esc(t.icon);
  else chip = esc((t.name || '?').trim().charAt(0).toUpperCase());
  let layer;
  if (thumb) layer = `<div class="thumb" style="background-image:url('/icons/${esc(thumb)}')"></div>`;
  else if (icon) layer = `<div class="thumb soft" style="background-image:url('/icons/${esc(icon)}');background-color:hsl(${hue(t.name)} 30% 30%)"></div>`;
  else { const h = hue(t.name || t.id); layer = `<div class="thumb tint" style="background:linear-gradient(135deg,hsl(${h} 45% 42%),hsl(${(h + 50) % 360} 50% 22%))"></div>`; }
  const st = state.status[t.id];
  const dot = t.github ? 'none' : (st || (t.url ? '' : 'none'));
  const dotTitle = { up: 'Running', stopped: 'Container stopped', '': 'Not answering' }[dot] || '';
  const tools = t.github ? `<span class="edit-tools"><button data-act="size" title="Size">${size.replace('x', '×')}</button></span>`
    : `<span class="edit-tools"><button data-act="size" title="Size">${size.replace('x', '×')}</button><button data-act="edit" title="Edit">✎</button></span>`;
  return `<div class="tile s${size}" data-id="${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(t.name)}">
    ${layer}<div class="shade"></div>
    <div class="icon">${chip}</div>${t.tag && size !== '1x1' ? `<span class="tag">${esc(t.tag)}</span>` : ''}
    <span class="dot ${dot}" title="${dotTitle}"></span>${tools}
    <div class="meta"><div class="title">${esc(t.name)}</div>${t.desc ? `<div class="desc">${esc(t.desc)}</div>` : ''}</div>
  </div>`;
}

function matches(t) {
  if (!state.query) return true;
  const q = state.query.toLowerCase();
  return (t.name + ' ' + (t.desc || '') + ' ' + (t.tag || '')).toLowerCase().includes(q);
}

function render() {
  const secs = orderedSections();
  // chips
  const chips = [`<button class="chip-btn ${state.filter === 'all' ? 'on' : ''}" data-filter="all">All</button>`]
    .concat(secs.map(s => `<button class="chip-btn ${state.filter === s.id ? 'on' : ''}" data-filter="${esc(s.id)}">${esc(s.name)}<span class="n">${tilesOf(s).length}</span></button>`));
  $('#chips').innerHTML = chips.join('');
  // sections
  const html = [];
  for (const s of secs) {
    if (state.filter !== 'all' && state.filter !== s.id) continue;
    const list = tilesOf(s).filter(matches);
    if (state.query && !list.length) continue;
    const tools = state.edit ? `<span class="tools">
        <button data-sec="up" title="Move section up">↑</button><button data-sec="down" title="Move section down">↓</button>
        <button data-sec="rename">Rename</button>${s.kind === 'github' ? '<button data-sec="user">User</button><button data-sec="refresh">Refresh</button>' : ''}<button data-sec="delete">Delete</button></span>`
      : (s.kind === 'github' ? '<span class="tools"><button data-sec="refresh" title="Fetch the repo list again">Refresh</button></span>' : '');
    let body = list.map(tileHtml).join('');
    if (state.edit && s.kind !== 'github' && !state.query) body += `<button class="add-tile" data-add="${esc(s.id)}" title="Add a tile">+</button>`;
    let note = '';
    if (s.kind === 'github' && !s.user) note = '<div class="section-note">Edit, then User, to set whose repos to show.</div>';
    else if (s.kind === 'github' && state.repoError && !state.repos.length) note = `<div class="section-note">${esc(state.repoError)}</div>`;
    html.push(`<section class="section" data-sec-id="${esc(s.id)}">
      <div class="section-head"><h2>${esc(s.name)}</h2><span class="count">${list.length}</span>${tools}</div>${note}
      <div class="grid" data-grid="${esc(s.id)}">${body}</div></section>`);
  }
  if (!html.length) html.push(`<div class="empty">${state.query ? 'Nothing matches.' : 'No tiles yet. Press Edit, then + to add one.'}</div>`);
  $('#sections').innerHTML = html.join('');
  $('#app').classList.toggle('edit', state.edit);
  $('#editBtn').classList.toggle('on', state.edit);
  $('#editBtn').textContent = state.edit ? 'Done' : 'Edit';
  $('#addSectionWrap').classList.toggle('hidden', !state.edit);
}

// ---------------------------------------------------------------- status: does each address answer?
async function checkUrl(url) {
  try { await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(2500) }); return true; }
  catch { return false; }
}
async function refreshStatus() {
  const list = state.tiles.filter(t => t.url);
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const t = list[i++];
      const up = await checkUrl(t.url);
      const prev = state.status[t.id];
      const next = up ? 'up' : (t.container && state.docker.states[t.container] && state.docker.states[t.container] !== 'running' ? 'stopped' : '');
      if (prev !== next) { state.status[t.id] = next; paintDot(t.id); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}
function paintDot(id) {
  const el = $(`.tile[data-id="${CSS.escape(id)}"] .dot`);
  if (!el) return;
  const st = state.status[id];
  el.className = 'dot ' + (st || '');
  el.title = { up: 'Running', stopped: 'Container stopped' }[st] || 'Not answering';
}
async function refreshDocker() {
  if (!state.tiles.some(t => t.container)) return;
  try { state.docker = await api('/api/docker'); } catch { return; }
  for (const t of state.tiles) if (t.container && state.status[t.id] !== 'up') {
    const s = state.docker.states[t.container];
    state.status[t.id] = s && s !== 'running' ? 'stopped' : (state.status[t.id] || '');
    paintDot(t.id);
  }
}
setInterval(() => { if (!document.hidden) { refreshStatus(); } }, 30000);
setInterval(() => { if (!document.hidden) { refreshDocker(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { greetIfLongAway(); refreshStatus(); } });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); });
function greetIfLongAway() { if (hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000) greet(); }

// ---------------------------------------------------------------- toast
let toastTimer;
function toast(text, button, onClick, ms = 3200) {
  $('.toast')?.remove();
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast' + (button ? '' : ' plain');
  el.innerHTML = `<span>${esc(text)}</span>${button ? `<button>${esc(button)}</button>` : ''}`;
  if (button) el.querySelector('button').onclick = () => { el.remove(); onClick(); };
  document.body.appendChild(el);
  if (ms) toastTimer = setTimeout(() => el.remove(), button ? ms * 3 : ms);
}

// ---------------------------------------------------------------- launching
async function waitUp(url, seconds) {
  for (let i = 0; i < seconds; i++) { if (await checkUrl(url)) return true; await new Promise(r => setTimeout(r, 1000)); }
  return false;
}
async function launch(id, action = 'main') {
  const t = findTile(id);
  if (!t) return;
  try {
    const res = await api('/api/launch', { id, action, up: state.status[id] === 'up' });
    if (res.needsStart) {
      toast(`${t.name} is stopped.`, 'Start it', () => startContainer(t), 6000);
    } else if (res.waitFor) {
      toast(`Starting ${t.name}…`, null, null, 0);
      if (await waitUp(res.waitFor, 90)) { state.status[id] = 'up'; paintDot(id); await api('/api/launch', { id, action: 'url' }); toast(`${t.name} is ready.`); }
      else toast(`${t.name} started, but ${res.waitFor} is not answering yet.`);
    } else toast(`Opening ${t.name}`);
  } catch (e) { toast(e.message, null, null, 5000); }
}
async function startContainer(t) {
  try {
    toast(`Starting ${t.name}…`, null, null, 0);
    await api('/api/docker/start', { id: t.id });
    if (await waitUp(t.url, 90)) { state.status[t.id] = 'up'; paintDot(t.id); await api('/api/launch', { id: t.id, action: 'url' }); toast(`${t.name} is ready.`); }
    else toast(`${t.name} started, but it is not answering yet.`);
    refreshDocker();
  } catch (e) { toast(e.message, null, null, 5000); }
}

// ---------------------------------------------------------------- layout saving
function readLayoutFromDom() {
  for (const g of $$('.grid[data-grid]')) {
    if (state.query) continue;   // a filtered grid shows only part of a section: never save that
    state.layout.order[g.dataset.grid] = $$('.tile', g).map(el => el.dataset.id);
  }
}
let saveTimer;
function saveLayout() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api('/api/layout', { sections: orderedSections().map(s => s.id), order: state.layout.order, sizes: state.layout.sizes }).catch(e => toast(e.message)), 250);
}
function setSize(id, size) {
  state.layout.sizes[id] = size;
  const el = $(`.tile[data-id="${CSS.escape(id)}"]`);
  if (el) flip(el.parentElement, () => { el.classList.remove('s1x1', 's2x1', 's2x2'); el.classList.add('s' + size); const b = $('[data-act="size"]', el); if (b) b.textContent = size.replace('x', '×'); });
  saveLayout();
}

// FLIP: record where tiles are, change the DOM, then slide each tile from its old place to its new one
function flip(grid, mutate) {
  const els = $$('.tile, .add-tile', grid);
  const first = new Map(els.map(el => [el, el.getBoundingClientRect()]));
  mutate();
  for (const el of els) {
    const a = first.get(el), b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(() => { el.style.transition = 'transform 260ms cubic-bezier(0.2, 0.7, 0.2, 1)'; el.style.transform = ''; });
  }
}

// ---------------------------------------------------------------- drag to reorder (mouse, pen and touch)
let drag = null, suppressClick = false;
document.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const tile = e.target.closest('.tile');
  if (!tile || e.target.closest('.edit-tools')) return;
  drag = { tile, grid: tile.parentElement, x: e.clientX, y: e.clientY, started: false, pointerId: e.pointerId };
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.started) {
    if (Math.hypot(dx, dy) < 7 || state.query) return;
    drag.started = true;
    const r = drag.tile.getBoundingClientRect();
    drag.ghost = drag.tile.cloneNode(true);
    drag.ghost.classList.add('ghost');
    Object.assign(drag.ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    drag.ox = r.left; drag.oy = r.top;
    document.body.appendChild(drag.ghost);
    drag.tile.classList.add('placeholder');
    closeMenu();
  }
  drag.ghost.style.left = drag.ox + dx + 'px';
  drag.ghost.style.top = drag.oy + dy + 'px';
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tile');
  if (!over || over === drag.tile || over.parentElement !== drag.grid) return;
  const tiles = $$('.tile', drag.grid);
  const from = tiles.indexOf(drag.tile), to = tiles.indexOf(over);
  const r = over.getBoundingClientRect();
  // only swap once the pointer is past the middle of the target, so tiles do not flicker back and forth
  const past = to > from ? (e.clientX > r.left + r.width / 2 || e.clientY > r.top + r.height * 0.75) : (e.clientX < r.left + r.width / 2 || e.clientY < r.top + r.height * 0.25);
  if (!past) return;
  flip(drag.grid, () => { if (to > from) over.after(drag.tile); else over.before(drag.tile); });
});
function endDrag() {
  if (!drag) return;
  if (drag.started) {
    drag.ghost.remove();
    drag.tile.classList.remove('placeholder');
    suppressClick = true; setTimeout(() => (suppressClick = false), 0);
    readLayoutFromDom();
    saveLayout();
  }
  drag = null;
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------- clicks
document.addEventListener('click', async e => {
  if (suppressClick) return;
  const chip = e.target.closest('[data-filter]');
  if (chip) { state.filter = chip.dataset.filter; localStorage.setItem('al.filter', state.filter); render(); return; }
  const add = e.target.closest('[data-add]');
  if (add) { openEditor(null, add.dataset.add); return; }
  const secBtn = e.target.closest('[data-sec]');
  if (secBtn) { sectionAction(secBtn.closest('.section').dataset.secId, secBtn.dataset.sec); return; }
  const act = e.target.closest('[data-act]');
  const tile = e.target.closest('.tile');
  if (act && tile) {
    const id = tile.dataset.id;
    if (act.dataset.act === 'size') setSize(id, SIZES[(SIZES.indexOf(sizeOf(findTile(id))) + 1) % SIZES.length]);
    if (act.dataset.act === 'edit') openEditor(id);
    return;
  }
  if (tile && !e.target.closest('.menu')) { if (state.edit && !findTile(tile.dataset.id)?.github) openEditor(tile.dataset.id); else launch(tile.dataset.id); return; }
  if (!e.target.closest('.menu')) closeMenu();
});
document.addEventListener('keydown', e => {
  const typing = e.target.matches('input, select, textarea');
  if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if (e.key === 'Escape') { closeMenu(); if (state.edit && !typing) { state.edit = false; render(); } }
  if (e.key.toLowerCase() === 'e' && !typing && !e.ctrlKey && !$('#tileDlg').open) { state.edit = !state.edit; render(); }
  if (e.key === 'Enter' && e.target.classList?.contains('tile')) launch(e.target.dataset.id);
});
$('#q').addEventListener('input', e => { state.query = e.target.value.trim(); render(); });
$('#q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { const first = $('.tile'); if (first) launch(first.dataset.id); }
  if (e.key === 'Escape') { e.target.value = ''; state.query = ''; render(); e.target.blur(); }
});
$('#editBtn').onclick = () => { state.edit = !state.edit; render(); };

// ---------------------------------------------------------------- right-click menu
function closeMenu() { $('.menu')?.remove(); $$('.tile.hot').forEach(el => el.classList.remove('hot')); }
document.addEventListener('contextmenu', e => {
  const el = e.target.closest('.tile');
  if (!el) return;
  e.preventDefault();
  closeMenu();
  const t = findTile(el.dataset.id);
  if (!t) return;
  const items = [];
  items.push(['main', 'Open']);
  if (t.script && t.url) items.push(['url', 'Open link only']);
  if (t.publicUrl) items.push(['public', t.github ? 'Open homepage' : 'Open public link']);
  if (t.container && state.status[t.id] === 'stopped') items.push(['start', 'Start container']);
  if (t.folder) { items.push(['folder', 'Open folder']); items.push(['code', 'Open in VS Code']); }
  if (t.repo) items.push(['repo', 'Open on GitHub']);
  const size = sizeOf(t);
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map(([a, l]) => `<button data-m="${a}">${l}</button>`).join('') +
    `<hr><div class="sizes">${SIZES.map(s => `<button data-size="${s}" class="${s === size ? 'on' : ''}">${s.replace('x', '×')}</button>`).join('')}</div>` +
    (t.github ? '' : '<hr><button data-m="edit">Edit…</button>');
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(e.clientX, innerWidth - w - 8) + 'px';
  m.style.top = Math.min(e.clientY, innerHeight - h - 8) + 'px';
  el.classList.add('hot');
  m.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    ev.stopPropagation();
    closeMenu();
    if (b.dataset.size) setSize(t.id, b.dataset.size);
    else if (b.dataset.m === 'edit') openEditor(t.id);
    else if (b.dataset.m === 'start') startContainer(t);
    else launch(t.id, b.dataset.m);
  });
});
window.addEventListener('blur', closeMenu);
window.addEventListener('scroll', closeMenu, { passive: true });

// ---------------------------------------------------------------- sections
async function sectionAction(id, what) {
  const s = state.sections.find(x => x.id === id);
  try {
    if (what === 'refresh') { toast('Fetching repos…'); await loadRepos(true); return; }
    if (what === 'up' || what === 'down') {
      const ids = orderedSections().map(x => x.id);
      const i = ids.indexOf(id), j = what === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      state.layout.sections = ids;
      render(); saveLayout(); return;
    }
    if (what === 'rename') {
      const name = prompt('Section name', s.name);
      if (!name) return;
      await api('/api/section/save', { id, name }); s.name = name; render(); return;
    }
    if (what === 'user') {
      const user = prompt('GitHub user name', s.user || '');
      if (!user) return;
      await api('/api/section/save', { id, name: s.name, user }); s.user = user; await loadRepos(true); return;
    }
    if (what === 'delete') {
      if (!confirm(`Delete the section "${s.name}"? Only an empty section can be deleted.`)) return;
      await api('/api/section/delete', { id });
      state.sections = state.sections.filter(x => x.id !== id); render();
    }
  } catch (e) { toast(e.message, null, null, 5000); }
}
async function addSection(kind) {
  const name = prompt(kind === 'github' ? 'Name for the GitHub section' : 'Section name', kind === 'github' ? 'GitHub' : '');
  if (!name) return;
  let user;
  if (kind === 'github') { user = prompt('GitHub user name'); if (!user) return; }
  try { const r = await api('/api/section/save', { name, kind, user }); state.sections.push(r.section); render(); if (kind === 'github') loadRepos(true); }
  catch (e) { toast(e.message, null, null, 5000); }
}
$('#addSection').onclick = () => addSection('tiles');
$('#addGithub').onclick = () => addSection('github');

// ---------------------------------------------------------------- tile editor
const dlg = $('#tileDlg'), form = $('#tileForm');
let editing = null;   // tile id, or null for a new tile
const FIELDS = ['name', 'desc', 'section', 'size', 'url', 'publicUrl', 'script', 'args', 'container', 'folder', 'repo'];

function openEditor(id, section) {
  editing = id;
  const t = id ? state.tiles.find(x => x.id === id) : { section, size: '1x1' };
  if (!t) return;
  form.section.innerHTML = state.sections.filter(s => s.kind !== 'github').map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  for (const f of FIELDS) form[f].value = f === 'size' ? sizeOf(t) : (t[f] || '');
  $('#tileDlgTitle').textContent = id ? 'Edit tile' : 'New tile';
  $('#tileDelete').classList.toggle('hidden', !id);
  $('#tileErr').textContent = '';
  paintDrops();
  dlg.showModal();
  form.name.focus();
}
function paintDrops() {
  for (const [el, key] of [[$('#iconDrop'), editing], [$('#thumbDrop'), editing && editing + '.thumb']]) {
    const f = key && state.icons[key];
    el.classList.toggle('has', !!f);
    el.style.backgroundImage = f ? `url('/icons/${f}')` : '';
    el.querySelector('span').textContent = el.dataset.kind === 'icon' ? (f ? 'Icon' : 'Icon: drop an image') : (f ? 'Thumbnail, shown on hover' : 'Thumbnail, shown on hover: drop an image');
    $$('button', el).forEach(b => (b.disabled = !editing));
  }
}
async function saveTile() {
  const tile = { id: editing || undefined };
  for (const f of FIELDS) tile[f] = form[f].value;
  const r = await api('/api/tile/save', { tile });
  const i = state.tiles.findIndex(x => x.id === r.tile.id);
  if (i >= 0) state.tiles[i] = r.tile; else state.tiles.push(r.tile);
  state.layout.sizes[r.tile.id] = r.tile.size;
  saveLayout();
  editing = r.tile.id;
  return r.tile;
}
form.addEventListener('submit', async e => {
  e.preventDefault();
  try { await saveTile(); dlg.close(); render(); refreshStatus(); }
  catch (err) { $('#tileErr').textContent = err.message; }
});
$('#tileCancel').onclick = () => dlg.close();
$('#tileDelete').onclick = async () => {
  const t = state.tiles.find(x => x.id === editing);
  if (!t || !confirm(`Delete the tile "${t.name}"? Its icon and thumbnail go too. The app itself is not touched.`)) return;
  try { await api('/api/tile/delete', { id: t.id }); state.tiles = state.tiles.filter(x => x.id !== t.id); dlg.close(); render(); }
  catch (err) { $('#tileErr').textContent = err.message; }
};
for (const b of $$('[data-pick]')) b.onclick = async () => {
  try { const r = await api('/api/pick', { kind: b.dataset.pick }); if (r.path) form[b.dataset.for].value = r.path; }
  catch (err) { $('#tileErr').textContent = err.message; }
};

// images: drop, choose, fetch from the site, remove
let pickKind = 'icon';
for (const drop of $$('.drop')) {
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async e => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (f) await setImage(drop.dataset.kind, f);
  });
  drop.addEventListener('click', async e => {
    const b = e.target.closest('[data-img]');
    if (!b) return;
    e.preventDefault();
    const kind = drop.dataset.kind;
    if (b.dataset.img === 'choose') { pickKind = kind; $('#filePick').click(); }
    if (b.dataset.img === 'reset') { try { const r = await api('/api/icon/reset', { id: editing, kind }); state.icons = r.icons; paintDrops(); render(); } catch (err) { $('#tileErr').textContent = err.message; } }
    if (b.dataset.img === 'fetch') {
      try {
        await saveTile();
        await api('/api/icon/fetch', { id: editing, force: true, thumbs: kind === 'thumb' });
        $('#tileErr').textContent = kind === 'thumb' ? 'Capturing the page in the background. It shows up in a few seconds.' : 'Looking for the site icon in the background.';
        setTimeout(reloadIcons, 4000); setTimeout(reloadIcons, 12000);
      } catch (err) { $('#tileErr').textContent = err.message; }
    }
  });
}
$('#filePick').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await setImage(pickKind, f); });
async function setImage(kind, file) {
  try {
    if (!editing) await saveTile();
    await upload(editing, kind, file);
    paintDrops(); render();
  } catch (err) { $('#tileErr').textContent = err.message; }
}
async function reloadIcons() { try { const d = await api('/api/data'); state.icons = d.icons || {}; if (dlg.open) paintDrops(); render(); } catch { } }

// images dropped straight onto a tile become its thumbnail
document.addEventListener('dragover', e => { if (e.target.closest('.tile') && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', async e => {
  const el = e.target.closest('.tile');
  if (!el || !e.dataTransfer.files.length) return;
  e.preventDefault();
  const t = findTile(el.dataset.id);
  if (!t || t.github) return;
  try { await upload(t.id, 'thumb', e.dataTransfer.files[0]); render(); toast(`New thumbnail for ${t.name}`); }
  catch (err) { toast(err.message, null, null, 5000); }
});

load().catch(e => { $('#sections').innerHTML = `<div class="empty">Could not reach the AppLauncher server: ${esc(e.message)}</div>`; });
