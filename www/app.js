'use strict';
// AppLauncher page: renders sections of bento tiles, launches them through the local server,
// lets you drag to reorder, resize, recolour and edit. Everything personal lives in the data
// folder, served by server.ps1 at /api/data.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SIZES = [['1x1', 'Small'], ['2x1', 'Wide'], ['1x2', 'Tall'], ['2x2', 'Medium'], ['3x2', 'Large'], ['4x2', 'Banner']];
const SIZE_IDS = SIZES.map(s => s[0]);
const COLORS = ['#0a0a0a', '#ffffff', '#e5484d', '#f2994a', '#f2c94c', '#27ae60', '#2d9cdb', '#3b3bd6', '#9b51e0', '#eb5a9b', '#8d6e63', '#5b6b73'];
const DEFAULT_LOOK = { theme: 'system', density: 'cozy', layout: 'boxed', radius: 10, gap: 12, iconSize: 45, hover: 'zoom', glass: 'frosted',
  billboard: 'random', bbHeight: 62, bbOpacity: 85, bbBlur: 0, showDesc: true, showDots: true, showGreeting: true, showChips: true };
const CELL = { compact: 116, cozy: 136, roomy: 164 };

const state = {
  config: {}, sections: [], tiles: [], layout: { sections: [], order: {}, sizes: {}, styles: {} }, icons: {},
  repos: [], status: {}, docker: { available: false, states: {} }, look: { ...DEFAULT_LOOK }, about: null, startup: false,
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
const img = key => state.icons[key] ? `/icons/${state.icons[key]}` : null;

// ---------------------------------------------------------------- data
async function load() {
  const d = await api('/api/data');
  Object.assign(state, { config: d.config || {}, sections: d.sections || [], tiles: d.tiles || [], icons: d.icons || {}, about: d.about, startup: !!d.startup });
  const l = d.layout || {};
  state.layout = { sections: l.sections || [], order: l.order || {}, sizes: l.sizes || {}, styles: l.styles || {} };
  state.look = { ...DEFAULT_LOOK, ...(state.config.appearance || {}) };
  if (state.filter !== 'all' && !state.sections.some(s => s.id === state.filter)) state.filter = 'all';
  applyLook();
  greet();
  render();
  startBillboard();
  if (state.sections.some(s => s.kind === 'github')) loadRepos();
  refreshStatus();
  refreshDocker();
}
async function loadRepos(refresh) {
  try { const g = await api('/api/github' + (refresh ? '?refresh=1' : '')); state.repos = g.repos || []; state.repoError = null; }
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
const findTile = id => { for (const s of state.sections) { const t = tilesOf(s).find(x => x.id === id); if (t) return t; } return null; };

// ---------------------------------------------------------------- look (Settings > Look and Billboard)
function applyLook() {
  const L = state.look, root = document.documentElement, b = document.body;
  root.dataset.theme = L.theme;
  root.style.setProperty('--radius', L.radius + 'px');
  root.style.setProperty('--radius-sm', Math.max(0, Math.round(L.radius * 0.6)) + 'px');
  root.style.setProperty('--gap', L.gap + 'px');
  root.style.setProperty('--icon', L.iconSize + 'px');
  root.style.setProperty('--cell', (CELL[L.density] || 136) + 'px');
  root.style.setProperty('--bb-h', L.bbHeight + 'vh');
  root.style.setProperty('--bb-opacity', L.bbOpacity / 100);
  root.style.setProperty('--bb-blur', L.bbBlur + 'px');
  b.classList.toggle('layout-full', L.layout === 'full');
  b.classList.toggle('hover-fade', L.hover === 'fade');
  b.classList.toggle('hover-off', L.hover === 'off');
  b.classList.toggle('glass-plain', L.glass === 'plain');
  b.classList.toggle('hide-desc', !L.showDesc);
  b.classList.toggle('hide-dots', !L.showDots);
  b.classList.toggle('hide-greeting', !L.showGreeting);
  b.classList.toggle('hide-chips', !L.showChips);
}
// Changes preview at once; they are written to config.json only when Save is pressed.
function setLook(key, value) {
  state.look[key] = value;
  applyLook();
  if (key === 'billboard') startBillboard();
  paintSettings();
}
const greetLines = () => $('#greetText').value.split('\n').map(s => s.trim()).filter(Boolean);
function settingsDirty() {
  const saved = { ...DEFAULT_LOOK, ...(state.config.appearance || {}) };
  if (Object.keys(state.look).some(k => state.look[k] !== saved[k])) return true;
  return greetLines().join('\n') !== (state.config.greetings || []).join('\n');
}
function paintSaveBar() {
  const dirty = settingsDirty();
  $('#setState').textContent = dirty ? 'unsaved' : 'saved';
  $('#setState').classList.toggle('dirty', dirty);
  $('#setSave').disabled = !dirty;
  $('#setDiscard').disabled = !dirty;
}
async function saveSettings() {
  try {
    const r = await api('/api/settings', { appearance: state.look, greetings: greetLines() });
    state.config.appearance = r.config.appearance; state.config.greetings = r.config.greetings;
    state.look = { ...DEFAULT_LOOK, ...(state.config.appearance || {}) };
    applyLook(); paintSettings(); greet(); toast('Settings saved.');
    return true;
  } catch (e) { toast(e.message); return false; }
}
function discardSettings() {
  const bb = state.look.billboard;
  state.look = { ...DEFAULT_LOOK, ...(state.config.appearance || {}) };
  applyLook(); if (bb !== state.look.billboard) startBillboard();
  $('#greetText').value = (state.config.greetings || []).join('\n'); countGreetings();
  paintSettings();
}

// ---------------------------------------------------------------- billboard: an image behind the page that fades into it
let bbFront = 'bbA', bbCurrent = null;
function showBillboard(url) {
  if (!url || url === bbCurrent) return;
  bbCurrent = url;
  const next = bbFront === 'bbA' ? 'bbB' : 'bbA';
  const pre = new Image();
  pre.onload = () => {
    const n = $('#' + next), o = $('#' + bbFront);
    n.style.backgroundImage = `url('${url}')`;
    n.classList.add('on'); o.classList.remove('on');
    bbFront = next;
  };
  pre.src = url;
}
function billboardPool() {
  const pool = [];
  for (const t of state.tiles) { const u = img(t.id + '.thumb') || img(t.id + '.rest'); if (u) pool.push(u); }
  return pool;
}
function startBillboard() {
  const mode = state.look.billboard;
  let url = null;
  if (mode === 'custom') url = img('_billboard');
  else if (mode === 'random' || mode === 'hover') { const p = billboardPool(); if (p.length) url = p[Math.floor(Math.random() * p.length)]; }
  const on = mode !== 'off' && !!url;
  $('#billboard').classList.toggle('hidden', !on);
  document.body.classList.toggle('has-bb', on);
  if (!on) { bbCurrent = null; $$('.billboard .bb').forEach(el => el.classList.remove('on')); return; }
  showBillboard(url);
}
let hoverTimer;
document.addEventListener('mouseover', e => {
  if (state.look.billboard !== 'hover') return;
  const el = e.target.closest?.('.tile');
  if (!el) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => { const id = el.dataset.id; showBillboard(img(id + '.thumb') || img(id + '.rest')); }, 220);
});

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
function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function isDark(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.6;
}
const GH_ICON = '<svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';

function tileHtml(t) {
  const size = sizeOf(t);
  const icon = img(t.id), thumb = img(t.id + '.thumb'), rest = img(t.id + '.rest');
  const style = state.layout.styles[t.id] || {};
  const color = style.color, title = style.label || t.name, lay = style.layout || 'corner';
  let chip;
  if (icon) chip = `<img src="${esc(icon)}" alt="">`;
  else if (t.github) chip = GH_ICON;
  else if (t.icon && [...t.icon].length <= 3) chip = esc(t.icon);
  else chip = esc((t.name || '?').trim().charAt(0).toUpperCase());
  let layer;
  if (thumb) layer = `<div class="thumb" style="background-image:url('${esc(thumb)}')"></div>`;
  else if (rest) layer = `<div class="thumb" style="background-image:url('${esc(rest)}')"></div>`;
  else if (icon) layer = `<div class="thumb soft" style="background-image:url('${esc(icon)}');background-color:hsl(${hue(t.name)} 30% 30%)"></div>`;
  else { const h = hue(t.name || t.id); layer = `<div class="thumb" style="background:linear-gradient(135deg,hsl(${h} 45% 42%),hsl(${(h + 50) % 360} 50% 22%))"></div>`; }
  const cls = ['tile', 's' + size];
  if (rest) cls.push('has-rest');
  if (lay !== 'corner') cls.push('lay-' + lay);
  if (color) cls.push('colored', isDark(color) ? 'on-dark' : 'on-light');
  const st = state.status[t.id];
  const dot = t.github ? 'none' : (st || (t.url ? '' : 'none'));
  const dotTitle = { up: 'Running', stopped: 'Container stopped', '': 'Not answering' }[dot] || '';
  const tools = `<span class="edit-tools"><button data-act="size" title="Next size">${size.replace('x', '×')}</button>${t.github ? '' : '<button data-act="edit" title="Edit">✎</button>'}</span>`;
  return `<div class="${cls.join(' ')}" data-id="${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(title)}"${color ? ` style="background:${esc(color)}"` : ''}>
    ${rest ? `<div class="rest" style="background-image:url('${esc(rest)}')"></div>` : ''}${layer}<div class="shade"></div>
    <div class="icon">${chip}</div>${t.tag && size !== '1x1' && lay === 'corner' ? `<span class="tag">${esc(t.tag)}</span>` : ''}
    <span class="dot ${dot}" title="${dotTitle}"></span>${tools}
    <div class="meta"><div class="title">${esc(title)}</div>${t.desc ? `<div class="desc">${esc(t.desc)}</div>` : ''}</div>
  </div>`;
}

function matches(t) {
  if (!state.query) return true;
  const q = state.query.toLowerCase();
  return (t.name + ' ' + (t.desc || '') + ' ' + (t.tag || '')).toLowerCase().includes(q);
}

function render() {
  const secs = orderedSections();
  const chips = [`<button class="chip-btn ${state.filter === 'all' ? 'on' : ''}" data-filter="all">All</button>`]
    .concat(secs.map(s => `<button class="chip-btn ${state.filter === s.id ? 'on' : ''}" data-filter="${esc(s.id)}">${esc(s.name)}<span class="n">${tilesOf(s).length}</span></button>`));
  $('#chips').innerHTML = chips.join('');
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
      const next = up ? 'up' : (t.container && state.docker.states[t.container] && state.docker.states[t.container] !== 'running' ? 'stopped' : '');
      if (state.status[t.id] !== next) { state.status[t.id] = next; paintDot(t.id); }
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
setInterval(() => { if (!document.hidden) refreshStatus(); }, 30000);
setInterval(() => { if (!document.hidden) refreshDocker(); }, 60000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000) { greet(); if (state.look.billboard === 'random') startBillboard(); }
  refreshStatus();
});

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
  if (state.query) return;   // a filtered grid shows only part of a section: never save that
  for (const g of $$('.grid[data-grid]')) state.layout.order[g.dataset.grid] = $$('.tile', g).map(el => el.dataset.id);
}
let saveTimer;
function saveLayout() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api('/api/layout', { sections: orderedSections().map(s => s.id), order: state.layout.order, sizes: state.layout.sizes, styles: state.layout.styles })
    .catch(e => toast(e.message)), 250);
}
function setSize(id, size) {
  state.layout.sizes[id] = size;
  const el = $(`.tile[data-id="${CSS.escape(id)}"]`);
  if (el) flip(el.parentElement, () => { el.classList.remove(...SIZE_IDS.map(s => 's' + s)); el.classList.add('s' + size); const b = $('[data-act="size"]', el); if (b) b.textContent = size.replace('x', '×'); });
  saveLayout();
}
// per-tile look, Start11 style: colour, own name, and where the icon sits
function setStyle(id, patch) {
  const s = { ...(state.layout.styles[id] || {}), ...patch };
  for (const k of Object.keys(s)) if (!s[k] || (k === 'layout' && s[k] === 'corner')) delete s[k];
  if (Object.keys(s).length) state.layout.styles[id] = s; else delete state.layout.styles[id];
  render(); saveLayout();
}
const setColor = (id, color) => setStyle(id, { color });
const LAYOUTS = [['corner', 'Icon in the corner'], ['center', 'Icon centred, name below'], ['icon', 'Icon only']];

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

// ---------------------------------------------------------------- clicks and keys
document.addEventListener('click', async e => {
  if (suppressClick || e.target.closest('.menu, .settings, dialog')) return;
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
    if (act.dataset.act === 'size') setSize(id, SIZE_IDS[(SIZE_IDS.indexOf(sizeOf(findTile(id))) + 1) % SIZE_IDS.length]);
    if (act.dataset.act === 'edit') openEditor(id);
    return;
  }
  if (tile) { if (state.edit && !findTile(tile.dataset.id)?.github) openEditor(tile.dataset.id); else launch(tile.dataset.id); return; }
  closeMenu();
});
document.addEventListener('keydown', e => {
  if ($('#askDlg').open) return;
  const typing = e.target.matches('input, select, textarea');
  if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if (e.key === 'Escape') { if ($('.menu')) { closeMenu(); return; } if ($('#settings').classList.contains('open')) { openSettings(false); return; } if (state.edit && !typing) { state.edit = false; render(); } }
  if (typing || $('#tileDlg').open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.toLowerCase() === 'e') { state.edit = !state.edit; render(); }
  if (e.key === ',') openSettings(true);
  if (e.key === 'Enter' && e.target.classList?.contains('tile')) launch(e.target.dataset.id);
});
const q = $('#q');
q.addEventListener('input', () => { state.query = q.value.trim(); $('#searchBox').classList.toggle('has-text', !!q.value); render(); });
q.addEventListener('keydown', e => {
  if (e.key === 'Enter') { const first = $('.tile'); if (first) launch(first.dataset.id); }
  if (e.key === 'Escape') { q.value = ''; state.query = ''; $('#searchBox').classList.remove('has-text'); render(); q.blur(); }
});
$('#editBtn').onclick = () => { state.edit = !state.edit; render(); };

// ---------------------------------------------------------------- right-click menu: Open, Resize, Customize, More
function closeMenu() { $$('.menu').forEach(m => m.remove()); $$('.tile.hot').forEach(el => el.classList.remove('hot')); }
const sizeGlyph = s => { const [w, h] = s.split('x').map(Number); let c = ''; for (let r = 0; r < 2; r++) for (let x = 0; x < 4; x++) c += `<i class="${x < w && r < h ? 'f' : ''}"></i>`; return `<span class="size-glyph">${c}</span>`; };
function item(label, act, extra = '') { return `<button class="mi ${extra}" data-m="${act}">${label}</button>`; }
function sub(label, inner) { return `<div class="mi" data-sub>${label}<span class="k">›</span><div class="menu sub">${inner}</div></div>`; }

document.addEventListener('contextmenu', e => {
  e.preventDefault();
  closeMenu();
  const field = e.target.closest('input:not([type=range]):not([type=checkbox]), textarea');
  if (field) { editMenu(field, e.clientX, e.clientY); return; }
  const el = e.target.closest('.tile');
  if (!el || e.target.closest('.settings, dialog')) { if (!e.target.closest('.settings, dialog, .menu')) pageMenu(e.clientX, e.clientY); return; }
  const t = findTile(el.dataset.id);
  if (!t) return;
  const size = sizeOf(t);
  const style = state.layout.styles[t.id] || {};
  const color = style.color || '', lay = style.layout || 'corner';
  const hasRest = !!img(t.id + '.rest'), hasThumb = !!img(t.id + '.thumb'), hasIcon = !!img(t.id);
  const more = [];
  if (t.script && t.url) more.push(item('Open link only', 'url'));
  if (t.publicUrl) more.push(item(t.github ? 'Open homepage' : 'Open public link', 'public'));
  if (t.container && state.status[t.id] === 'stopped') more.push(item('Start container', 'start'));
  if (t.folder) { more.push(item('Open folder', 'folder')); more.push(item('Open in VS Code', 'code')); }
  if (t.repo) more.push(item('Open on GitHub', 'repo'));
  const resize = SIZES.map(([s, n]) => `<button class="mi ${s === size ? 'check' : ''}" data-size="${s}">${sizeGlyph(s)}${n}<span class="k">${s.replace('x', '×')}</span></button>`).join('');
  const swatches = `<div class="label">Tile colour</div><div class="swatches">${COLORS.map(c => `<button data-color="${c}" class="${c === color ? 'on' : ''}" style="background:${c}" title="${c}"></button>`).join('')}
      <button class="more" data-colormore title="Any colour"></button>
      <button class="none" data-color="" title="No colour"></button></div>`;
  const layouts = LAYOUTS.map(([v, n]) => `<button class="mi ${v === lay ? 'check' : ''}" data-layout="${v}">${n}</button>`).join('');
  const custom = '<div class="label">Layout</div>' + layouts + '<hr>' +
    item('Rename tile…', 'rename') + (style.label ? item('Use the app\'s name', 'unname') : '') + '<hr>' + swatches + '<hr>' +
    item('Image at rest…', 'pick-rest') + (hasRest ? item('Remove image at rest', 'reset-rest') : '') +
    item('Hover background…', 'pick-thumb') + (t.github ? '' : item('Capture hover from site', 'capture')) + (hasThumb ? item('Remove hover background', 'reset-thumb') : '') + '<hr>' +
    item('Icon…', 'pick-icon') + (t.github ? '' : item('Find the site icon', 'fetch-icon')) + (hasIcon ? item('Remove icon', 'reset-icon') : '');
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = item('Open', 'main') + '<hr>' + sub('Resize', resize) + sub('Customize', custom) + (more.length ? sub('More', more.join('')) : '') +
    (t.github ? '' : '<hr>' + item('Edit…', 'edit') + item('Remove from AppLauncher', 'remove', 'danger'));
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  const left = Math.min(e.clientX, innerWidth - w - 8), top = Math.min(e.clientY, innerHeight - h - 8);
  m.style.left = left + 'px'; m.style.top = top + 'px';
  const flipSubs = left + w + 240 > innerWidth;
  $$('.sub', m).forEach(s => s.classList.toggle('left', flipSubs));
  el.classList.add('hot');
  // submenus open on hover, like a desktop menu
  for (const s of $$('[data-sub]', m)) {
    s.addEventListener('mouseenter', () => { $$('[data-sub]', m).forEach(x => x.classList.toggle('open', x === s)); const sm = $('.sub', s); const r = sm.getBoundingClientRect(); if (r.bottom > innerHeight - 8) sm.style.top = (innerHeight - 8 - r.bottom - 7) + 'px'; });
    s.addEventListener('click', ev => { if (ev.target === s) s.classList.toggle('open'); });
  }
  m.addEventListener('mouseover', ev => { const mi = ev.target.closest('.mi'); if (mi && !mi.closest('.sub') && !mi.hasAttribute('data-sub')) $$('[data-sub]', m).forEach(x => x.classList.remove('open')); });
  m.addEventListener('click', async ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    ev.stopPropagation();
    if (b.dataset.size) { closeMenu(); setSize(t.id, b.dataset.size); return; }
    if (b.dataset.layout) { closeMenu(); setStyle(t.id, { layout: b.dataset.layout }); return; }
    if (b.dataset.color !== undefined) { closeMenu(); setColor(t.id, b.dataset.color); return; }
    if (b.hasAttribute('data-colormore')) { const r = m.getBoundingClientRect(); closeMenu(); colorPicker(color || '#3b3bd6', r.left, r.top, c => setColor(t.id, c)); return; }
    const a = b.dataset.m;
    closeMenu();
    if (!a) return;
    if (a === 'edit') openEditor(t.id);
    else if (a === 'rename') { const v = await ask({ title: 'Rename tile', text: 'The text shown on this tile. The app itself keeps its name.', input: style.label || t.name, ok: 'Rename' }); if (v !== null) setStyle(t.id, { label: v === t.name ? '' : v.slice(0, 60) }); }
    else if (a === 'unname') setStyle(t.id, { label: '' });
    else if (a === 'start') startContainer(t);
    else if (a === 'remove') removeTile(t.id);
    else if (a.startsWith('pick-')) chooseImage(t.id, a.slice(5));
    else if (a.startsWith('reset-')) { try { state.icons = (await api('/api/icon/reset', { id: t.id, kind: a.slice(6) })).icons; render(); startBillboardIfNeeded(); } catch (err) { toast(err.message); } }
    else if (a === 'capture' || a === 'fetch-icon') {
      try {
        await api('/api/icon/fetch', { id: t.id, force: true, thumbs: a === 'capture' });
        toast(a === 'capture' ? `Capturing ${t.name}…` : `Looking for ${t.name}'s icon…`);
        setTimeout(reloadIcons, 5000); setTimeout(reloadIcons, 15000);
      } catch (err) { toast(err.message); }
    }
    else launch(t.id, a);
  });
});
window.addEventListener('blur', closeMenu);
window.addEventListener('scroll', closeMenu, { passive: true });
function startBillboardIfNeeded() { if (state.look.billboard !== 'off') startBillboard(); }

// images from the menu: a hidden file input, aimed at one tile and one kind
let pickTarget = null;
function chooseImage(id, kind) { pickTarget = { id, kind }; $('#filePick').click(); }
$('#filePick').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !pickTarget) return;
  const { id, kind } = pickTarget; pickTarget = null;
  try {
    if (id === null) { await saveTile(); await upload(editing, kind, f); paintDrops(); }
    else await upload(id, kind, f);
    if (dlg.open) paintDrops();
    render(); startBillboardIfNeeded();
  } catch (err) { toast(err.message, null, null, 5000); }
});
async function removeTile(id) {
  const t = state.tiles.find(x => x.id === id);
  if (!t || !await ask({ title: `Remove ${t.name}?`, text: 'Its icon and images go too. The app itself is not touched.', ok: 'Remove', danger: true })) return;
  try { await api('/api/tile/delete', { id }); state.tiles = state.tiles.filter(x => x.id !== id); if ($('#tileDlg').open) $('#tileDlg').close(); render(); }
  catch (err) { toast(err.message, null, null, 5000); }
}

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
      const name = await ask({ title: 'Rename section', input: s.name, ok: 'Rename' });
      if (!name) return;
      await api('/api/section/save', { id, name }); s.name = name; render(); return;
    }
    if (what === 'user') {
      const user = await ask({ title: 'GitHub user', text: 'Whose public repos to show. Yours include private ones when the GitHub CLI is signed in.', input: s.user || '', placeholder: 'user name', ok: 'Save' });
      if (!user) return;
      await api('/api/section/save', { id, name: s.name, user }); s.user = user; await loadRepos(true); return;
    }
    if (what === 'delete') {
      if (!await ask({ title: `Delete ${s.name}?`, text: 'Only an empty section can be deleted.', ok: 'Delete', danger: true })) return;
      await api('/api/section/delete', { id });
      state.sections = state.sections.filter(x => x.id !== id); render();
    }
  } catch (e) { toast(e.message, null, null, 5000); }
}
async function addSection(kind) {
  const name = await ask({ title: kind === 'github' ? 'New GitHub section' : 'New section', input: kind === 'github' ? 'GitHub' : '', placeholder: 'Section name', ok: 'Next' });
  if (!name) return;
  let user;
  if (kind === 'github') { user = await ask({ title: 'GitHub user', text: 'Whose repos to show.', input: '', placeholder: 'user name', ok: 'Add section' }); if (!user) return; }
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
const DROP_TEXT = { icon: 'Icon', rest: 'Image at rest', thumb: 'Hover background' };
function paintDrops() {
  for (const el of $$('.drop', form)) {
    const kind = el.dataset.kind;
    const u = editing && img(editing + (kind === 'icon' ? '' : '.' + kind));
    el.classList.toggle('has', !!u);
    el.style.backgroundImage = u ? `url('${u}')` : '';
    el.querySelector('span').textContent = u ? DROP_TEXT[kind] : DROP_TEXT[kind] + ': drop an image';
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
  if (!form.name.value.trim()) { $('#tileErr').textContent = 'Give the tile a name.'; form.name.focus(); return; }
  try { await saveTile(); dlg.close(); render(); refreshStatus(); }
  catch (err) { $('#tileErr').textContent = err.message; }
});
$('#tileCancel').onclick = () => dlg.close();
$('#tileDelete').onclick = () => removeTile(editing);
for (const b of $$('[data-pick]')) b.onclick = async () => {
  try { const r = await api('/api/pick', { kind: b.dataset.pick }); if (r.path) form[b.dataset.for].value = r.path; }
  catch (err) { $('#tileErr').textContent = err.message; }
};
for (const drop of $$('.drop', form)) {
  const kind = drop.dataset.kind;
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async e => {
    e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (!f) return;
    try { if (!editing) await saveTile(); await upload(editing, kind, f); paintDrops(); render(); }
    catch (err) { $('#tileErr').textContent = err.message; }
  });
  drop.addEventListener('click', async e => {
    const b = e.target.closest('[data-img]');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.img === 'choose') { pickTarget = { id: editing, kind }; $('#filePick').click(); }
    if (b.dataset.img === 'reset' && editing) { try { state.icons = (await api('/api/icon/reset', { id: editing, kind })).icons; paintDrops(); render(); } catch (err) { $('#tileErr').textContent = err.message; } }
    if (b.dataset.img === 'fetch') {
      try {
        await saveTile();
        await api('/api/icon/fetch', { id: editing, force: true, thumbs: kind === 'thumb' });
        $('#tileErr').textContent = kind === 'thumb' ? 'Capturing the page in the background. It shows up in a few seconds.' : 'Looking for the site icon in the background.';
        setTimeout(reloadIcons, 5000); setTimeout(reloadIcons, 15000);
      } catch (err) { $('#tileErr').textContent = err.message; }
    }
  });
}
async function reloadIcons() { try { const d = await api('/api/data'); state.icons = d.icons || {}; if (dlg.open) paintDrops(); render(); } catch { } }

// images dropped straight onto a tile become its hover background
document.addEventListener('dragover', e => { if (e.target.closest('.tile') && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', async e => {
  const el = e.target.closest('.tile');
  if (!el || !e.dataTransfer.files.length) return;
  e.preventDefault();
  const t = findTile(el.dataset.id);
  if (!t) return;
  try { await upload(t.id, 'thumb', e.dataTransfer.files[0]); render(); toast(`New hover background for ${t.name}`); }
  catch (err) { toast(err.message, null, null, 5000); }
});

// ---------------------------------------------------------------- settings drawer
async function openSettings(open) {
  if (!open && $('#settings').classList.contains('open') && settingsDirty()) {
    const save = await ask({ title: 'Save your changes?', text: 'Your settings have changes that are not saved yet.', ok: 'Save' });
    if (save) { if (!(await saveSettings())) return; } else discardSettings();
  }
  $('#settings').classList.toggle('open', open);
  $('#settings').setAttribute('aria-hidden', String(!open));
  $('#setScrim').classList.toggle('open', open);
  if (open) { paintSettings(); paintCredits(); $('#greetText').value = (state.config.greetings || []).join('\n'); countGreetings(); }
}
$('#setBtn').onclick = () => openSettings(true);
$('#setClose').onclick = () => openSettings(false);
$('#setScrim').onclick = () => openSettings(false);
$('#setTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  $$('#setTabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.set').forEach(s => s.classList.toggle('on', s.dataset.set === b.dataset.tab));
});
function paintSettings() {
  for (const seg of $$('.settings .seg[data-key]')) for (const b of $$('button', seg)) b.classList.toggle('on', String(state.look[seg.dataset.key]) === b.dataset.v);
  for (const r of $$('.settings input[type=range][data-key]')) { r.value = state.look[r.dataset.key]; r.nextElementSibling.value = r.value + (r.dataset.key.startsWith('bbH') || r.dataset.key === 'bbOpacity' ? '%' : 'px'); }
  for (const c of $$('.settings input[type=checkbox][data-key]')) c.checked = !!state.look[c.dataset.key];
  $('#startupToggle').checked = state.startup;
  paintSaveBar();
}
$('#settings').addEventListener('click', e => {
  const b = e.target.closest('.seg[data-key] button');
  if (b) setLook(b.parentElement.dataset.key, b.dataset.v);
});
$('#settings').addEventListener('input', e => {
  const k = e.target.dataset.key;
  if (!k) return;
  if (e.target.type === 'range') setLook(k, Number(e.target.value));
  if (e.target.type === 'checkbox') setLook(k, e.target.checked);
});
$('#startupToggle').addEventListener('change', async e => {
  try { const r = await api('/api/settings', { openAtLogon: e.target.checked }); state.startup = r.startup; toast(r.startup ? 'AppLauncher opens when you log in.' : 'AppLauncher no longer opens at logon.'); }
  catch (err) { toast(err.message); e.target.checked = !e.target.checked; }
});
$('#openData').onclick = () => api('/api/open-data', {}).catch(e => toast(e.message));
$('#ghRefresh').onclick = () => { toast('Fetching repos…'); loadRepos(true); };
$('#recapture').onclick = async () => {
  if (!await ask({ title: 'Recapture every tile?', text: 'Takes a new screenshot of every tile that has a page. It replaces the current hover backgrounds and runs for a few minutes in the background.', ok: 'Recapture' })) return;
  try { await api('/api/icon/fetch', { force: true, thumbs: true }); toast('Recapturing in the background. Reopen AppLauncher in a few minutes.', null, null, 6000); }
  catch (e) { toast(e.message); }
};
$('#bbUpload').onclick = () => { pickTarget = { id: '_billboard', kind: 'icon' }; $('#filePick').click(); setLook('billboard', 'custom'); };
$('#bbReset').onclick = async () => { try { state.icons = (await api('/api/icon/reset', { id: '_billboard', kind: 'icon' })).icons; startBillboard(); } catch (e) { toast(e.message); } };
function countGreetings() { const n = $('#greetText').value.split('\n').filter(s => s.trim()).length; $('#greetCount').textContent = `${n} greeting${n === 1 ? '' : 's'}, one per line, picked at random`; }
$('#greetText').addEventListener('input', () => { countGreetings(); paintSaveBar(); });
$('#setSave').onclick = saveSettings;
$('#setDiscard').onclick = discardSettings;
$('#greetTry').onclick = () => greet();

function safeLink(u) { return /^(https:\/\/|mailto:)/.test(u || '') ? u : null; }
function paintCredits() {
  const a = state.about || {};
  const links = [['website', 'Website'], ['repo', 'GitHub'], ['feedback', 'Send feedback']]
    .map(([k, l]) => safeLink(a[k]) ? `<a href="${esc(a[k])}" target="_blank" rel="noopener noreferrer">${l} ↗</a>` : '').join('');
  const built = (a.builtWith || []).map(b => `<li>${safeLink(b.url) ? `<a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">${esc(b.name)}</a>` : esc(b.name)}<span>${esc(b.what)}</span></li>`).join('');
  $('#credits').innerHTML = `
    <div class="credit"><span class="eyebrow">Made by</span>
      <p class="credit-name">${esc(a.name || 'You')}</p><span class="credit-role">${esc(a.role || '')}${a.role ? ' · ' : ''}AppLauncher</span>
      ${a.bio ? `<p class="credit-bio">${esc(a.bio)}</p>` : ''}<div class="credit-links">${links}</div></div>
    <div class="credit"><span class="eyebrow">Built with ❤️</span><ul class="built">${built}</ul></div>
    <div class="version">AppLauncher ${esc(state.version || '')} · ${esc(a.license || 'MIT')} license · your data never leaves this PC</div>`;
}

load().then(() => api('/api/ping').then(p => (state.version = p.version)))
  .catch(e => { $('#sections').innerHTML = `<div class="empty">Could not reach the AppLauncher server: ${esc(e.message)}</div>`; });


// ================================================================ in-app popups
// Nothing the browser draws itself should ever show: no alert, confirm or prompt boxes, no browser
// right-click menu, no native dropdown list, colour picker, tooltip, form bubble or autofill list.

// ask(): a confirm box when there is no input, a prompt box when there is. Resolves true/false or the text.
const askDlg = $('#askDlg');
function ask({ title, text = '', input, placeholder = '', ok = 'OK', danger = false }) {
  return new Promise(resolve => {
    $('#askTitle').textContent = title;
    $('#askText').textContent = text;
    const field = $('#askInput');
    const prompting = input !== undefined;
    field.classList.toggle('hidden', !prompting);
    field.value = prompting ? input : '';
    field.placeholder = placeholder;
    const okBtn = $('#askOk');
    okBtn.textContent = ok;
    okBtn.className = 'btn ' + (danger ? 'danger-fill' : 'dark');
    let done = false;
    const finish = v => { if (done) return; done = true; askDlg.close(); resolve(v); };
    $('#askForm').onsubmit = e => { e.preventDefault(); finish(prompting ? (field.value.trim() || null) : true); };
    $('#askCancel').onclick = () => finish(prompting ? null : false);
    askDlg.oncancel = e => { e.preventDefault(); finish(prompting ? null : false); };
    askDlg.showModal();
    (prompting ? field : okBtn).focus();
    if (prompting) field.select();
  });
}

// a small menu at the pointer, made of [label, action, extra class] rows ('-' for a divider)
function popMenu(rows, x, y, cls = '') {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu ' + cls;
  m.innerHTML = rows.map((r, i) => r === '-' ? '<hr>' : `<button class="mi ${r[2] || ''}" data-i="${i}">${r[0]}${r[3] ? `<span class="k">${r[3]}</span>` : ''}</button>`).join('');
  document.body.appendChild(m);
  m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
  m.addEventListener('mousedown', ev => ev.preventDefault());   // keep focus in the field being edited
  m.addEventListener('click', ev => {
    const b = ev.target.closest('[data-i]');
    if (!b) return;
    ev.stopPropagation();
    closeMenu();
    rows[b.dataset.i][1]();
  });
  return m;
}

// right-click on empty page
function pageMenu(x, y) {
  popMenu([
    [state.edit ? 'Done editing' : 'Edit layout', () => { state.edit = !state.edit; render(); }, '', 'E'],
    ['Search', () => { $('#q').focus(); }, '', '/'],
    ['Settings', () => openSettings(true), '', ','],
    '-',
    ['New section', () => addSection('tiles')],
    ['Check what is running', () => { refreshStatus(); refreshDocker(); toast('Checking…'); }],
    ['Reload', () => location.reload(), '', 'Ctrl+R'],
  ], x, y);
}

// right-click in a text field
function editMenu(field, x, y) {
  field.focus();
  const sel = field.selectionStart !== field.selectionEnd;
  const write = !field.readOnly && !field.disabled;
  const insert = text => { field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); };
  popMenu([
    ['Cut', () => { if (!sel || !write) return; navigator.clipboard.writeText(field.value.slice(field.selectionStart, field.selectionEnd)); insert(''); }, sel && write ? '' : 'off', 'Ctrl+X'],
    ['Copy', () => { if (sel) navigator.clipboard.writeText(field.value.slice(field.selectionStart, field.selectionEnd)); }, sel ? '' : 'off', 'Ctrl+C'],
    ['Paste', async () => { if (!write) return; try { insert(await navigator.clipboard.readText()); } catch { toast('Press Ctrl+V to paste here.'); } }, write ? '' : 'off', 'Ctrl+V'],
    '-',
    ['Select all', () => field.select(), '', 'Ctrl+A'],
  ], x, y);
}

// dropdowns: keep the <select> (forms read its value), open our list instead of the browser's
function openSelect(sel) {
  const r = sel.getBoundingClientRect();
  const opts = [...sel.options];
  const m = popMenu(opts.map(o => [esc(o.text), () => { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); sel.focus(); }, o.value === sel.value ? 'check' : '']), r.left, r.bottom + 4, 'select-menu');
  m.style.minWidth = r.width + 'px';
  if (r.bottom + 4 + m.offsetHeight > innerHeight - 8) m.style.top = Math.max(8, r.top - m.offsetHeight - 4) + 'px';
  m.querySelector('.check')?.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('mousedown', e => {
  const sel = e.target.closest('select');
  if (!sel || e.button !== 0) return;
  e.preventDefault();
  if ($('.select-menu')) { closeMenu(); return; }
  sel.focus();
  openSelect(sel);
});
document.addEventListener('keydown', e => {
  if (e.target.tagName !== 'SELECT') return;
  if (e.key === ' ' || e.key === 'Enter' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) || e.key === 'F4') { e.preventDefault(); openSelect(e.target); }
}, true);

// colour picker: saturation and brightness square, hue strip, hex field
function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}
function hsvToHex(h, s, v) {
  const f = k => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)); };
  return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function colorPicker(start, x, y, onPick) {
  closeMenu();
  let [h, s, v] = hexToHsv(start);
  const m = document.createElement('div');
  m.className = 'menu picker';
  m.innerHTML = `<div class="sv"><span class="knob"></span></div><div class="hue"><span class="knob"></span></div>
    <div class="row2"><span class="chip"></span><input maxlength="7" spellcheck="false" autocomplete="off"><button class="btn dark">Use</button></div>`;
  document.body.appendChild(m);
  m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
  const sv = $('.sv', m), hue = $('.hue', m), hex = $('input', m), chip = $('.chip', m);
  let live, timer;
  const paint = (fromField) => {
    sv.style.backgroundColor = `hsl(${h} 100% 50%)`;
    $('.knob', sv).style.left = s * 100 + '%'; $('.knob', sv).style.top = (1 - v) * 100 + '%';
    $('.knob', hue).style.left = h / 360 * 100 + '%';
    live = hsvToHex(h, s, v);
    chip.style.background = live;
    if (!fromField) hex.value = live.toUpperCase();
    clearTimeout(timer); timer = setTimeout(() => onPick(live), 120);   // preview on the tile as you drag
  };
  const dragOn = (el, fn) => el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    const move = ev => { const r = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); paint(); };
    move(e);
    el.onpointermove = move;
    el.onpointerup = () => { el.onpointermove = null; };
  });
  dragOn(sv, (fx, fy) => { s = fx; v = 1 - fy; });
  dragOn(hue, fx => { h = fx * 359.9; });
  hex.addEventListener('input', () => { const t = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(t)) { [h, s, v] = hexToHsv('#' + t.replace('#', '')); paint(true); } });
  hex.addEventListener('keydown', e => { if (e.key === 'Enter') { closeMenu(); } });
  $('.btn', m).onclick = () => closeMenu();
  m.addEventListener('click', e => e.stopPropagation());
  paint();
  hex.focus(); hex.select();
}

// tooltips: every title= becomes ours
const tip = $('#tip');
let tipEl = null, tipTimer;
function hideTip() { clearTimeout(tipTimer); tip.classList.remove('on'); tipEl = null; }
document.addEventListener('mouseover', e => {
  const el = e.target.closest?.('[title], [data-tip]');
  if (el && el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
  if (el === tipEl) return;
  hideTip();
  if (!el || !el.dataset.tip || drag) return;
  tipEl = el;
  tipTimer = setTimeout(() => {
    if (tipEl !== el || !document.contains(el)) return;
    tip.textContent = el.dataset.tip;
    const r = el.getBoundingClientRect();
    tip.style.left = '0px'; tip.style.top = '0px';
    const w = tip.offsetWidth, ht = tip.offsetHeight;
    let top = r.bottom + 8;
    if (top + ht > innerHeight - 8) top = r.top - ht - 8;
    tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px';
    tip.style.top = top + 'px';
    tip.classList.add('on');
  }, 450);
});
document.addEventListener('pointerdown', hideTip, true);
window.addEventListener('blur', hideTip);

// no browser autofill lists on any field
const noAutofill = root => $$('input, textarea', root).forEach(i => { if (!i.hasAttribute('autocomplete')) i.setAttribute('autocomplete', 'off'); });
noAutofill(document);

// ================================================================ window frame
// The title bar takes the colour at the top of the page (the billboard when it shows), so the
// frame reads as part of AppLauncher. Installed as an app, the page draws its own title bar.
const themeMeta = $('#themeColor');
function toHex(r, g, b) { return '#' + [r, g, b].map(x => Math.round(x).toString(16).padStart(2, '0')).join(''); }
function paintThemeColor() {
  const page = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
  const front = $('.bb.on');
  const url = document.body.classList.contains('has-bb') && front && front.style.backgroundImage.match(/url\("?(.+?)"?\)/)?.[1];
  if (!url) { themeMeta.content = toHex(...page); return; }
  const im = new Image();
  im.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = 24; c.height = 4;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, 0, im.naturalWidth, Math.max(1, im.naturalHeight * 0.06), 0, 0, 24, 4);
      const d = x.getImageData(0, 0, 24, 4).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4, k = state.look.bbOpacity / 100;
      // the billboard sits on the page at its chosen strength, under a light scrim
      themeMeta.content = toHex(...[r / n, g / n, b / n].map((v, i) => (v * k + page[i] * (1 - k)) * 0.85));
    } catch { themeMeta.content = toHex(...page); }
  };
  im.src = url;
}
new MutationObserver(paintThemeColor).observe(document.body, { attributes: true, attributeFilter: ['class'] });
for (const el of $$('.billboard .bb')) new MutationObserver(paintThemeColor).observe(el, { attributes: true, attributeFilter: ['class'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(paintThemeColor, 50));
new MutationObserver(() => setTimeout(paintThemeColor, 50)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
setTimeout(paintThemeColor, 0);

// install as an app, for the frameless window
let installEvt = null;
const installed = () => matchMedia('(display-mode: window-controls-overlay), (display-mode: standalone)').matches;
function paintInstall() {
  const btn = $('#installBtn'), note = $('#installNote');
  if (installed()) { btn.classList.add('hidden'); note.textContent = 'Installed. Drag the window by its top edge.'; return; }
  btn.classList.remove('hidden');
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; paintInstall(); });
addEventListener('appinstalled', () => { toast('Installed. AppLauncher now opens frameless.', null, null, 5000); paintInstall(); });
$('#installBtn').onclick = async () => {
  if (!installEvt) { toast('Chrome has not offered the install yet. Reload AppLauncher and try again.', null, null, 5000); return; }
  installEvt.prompt();
  const { outcome } = await installEvt.userChoice;
  installEvt = null;
  if (outcome !== 'accepted') toast('Not installed.');
};
paintInstall();
