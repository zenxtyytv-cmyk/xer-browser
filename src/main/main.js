const { app, BrowserWindow, BrowserView, ipcMain, session, Menu, shell } = require('electron');
const path = require('path');
const { isBlocked } = require('./blocklist');
const claude = require('./claude');
const store = require('./store');
const cleardata = require('./cleardata');
const gaming = require('./gaming');
const { suggest: suggestRank } = require('./suggest');
const network = require('./network');
const os = require('os');
const localai = require('./localai');
const modelhub = require('./modelhub');
const gamelib = require('./gamelib');
const ollama = require('./ollama');
const actions = require('./actions');
const widgets = require('./widgets');
const downloads = require('./downloads');
const { PinState } = require('./pins');
const { GroupState, COLORS: GROUP_COLORS } = require('./groups');
const { SplitState } = require('./split');
const { TabOrder } = require('./taborder');
const { AudioState } = require('./tabmute');
const readerSafe = require('./readersafe');
const exts = require('./extensions');
const sperm = require('./sitepermissions');
const zoomx = require('./zoom');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const fetch = require('cross-fetch');
const fsx = require('fs');
const READABILITY_SRC = fsx.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8');
const pathx = require('path');

let bookmarks = [], history = [], sitePerms = {}, siteZoom = {};

// ---- Disable Chromium/Google telemetry & background services ----
[
  ['disable-background-networking'], ['disable-sync'], ['disable-breakpad'],
  ['disable-component-update'], ['disable-domain-reliability'],
  ['no-pings'], ['metrics-recording-only'], ['no-default-browser-check'],
  ['disable-features', 'InterestFeedContentSuggestions,OptimizationHints,Translate,MediaRouter,FederatedLearningOfCohortsAPI,InterestCohortAPI,AttributionReportingCrossAppWeb'],
].forEach(([k, v]) => app.commandLine.appendSwitch(k, v));
// Gaming profile is read from disk synchronously BEFORE app is ready (switches can't change later).
let gameCfg = gaming.normalize(null);
try {
  const fsEarly = require('fs'), pEarly = require('path');
  gameCfg = gaming.normalize(JSON.parse(fsEarly.readFileSync(pEarly.join(app.getPath('userData'), 'gaming.json'), 'utf8')));
} catch {}
{
  let feats = 'DnsOverHttps';
  for (const [k, v] of gaming.switches(gameCfg)) {
    if (k === 'enable-features') feats = gaming.mergeFeatureSwitches(feats, v);   // merge, never override
    else if (v === undefined) app.commandLine.appendSwitch(k); else app.commandLine.appendSwitch(k, v);
  }
  app.commandLine.appendSwitch('enable-features', feats);
}
let gameMode = !!gameCfg.enabled; // live state; Ctrl+Shift+G toggles overlay/prompt behavior instantly

// ---- Games library + play time ----
let gameLib = gamelib.normalizeLibrary(null);
const saveLib = () => store.save('gamelib', { hidden: gameLib.hidden, custom: gameLib.custom, stats: gameLib.stats });
const playing = new Map(); // tab id -> { gameId, since }
function endPlay(id, now = Date.now()) {
  const p = playing.get(id); if (!p) return; playing.delete(id);
  gameLib = gamelib.addSession(gameLib, p.gameId, now - p.since, now); saveLib();
  try { win.webContents.send('games:changed'); } catch {}
}
function trackPlay(id) {                 // call after any navigation / load in tab id
  const v = tabs.get(id); if (!v) return; let url = ''; try { url = v.webContents.getURL(); } catch {}
  const m = /^https?:/.test(url) ? gamelib.matchGame(gameLib.games, url) : null;
  const cur = playing.get(id);
  if (cur && (!m || m.id !== cur.gameId)) endPlay(id);
  if (m && !playing.get(id)) playing.set(id, { gameId: m.id, since: Date.now() });
}


let win;
const tabs = new Map(); // id -> BrowserView
const pins = new PinState(); // pinned tab ids
const groups = new GroupState(); // v0.7: tab groups
const split = new SplitState(); // v1.0: split view (two tabs side by side)
const order = new TabOrder(); // v0.8: user-controlled tab order (drag and drop)
const audio = new AudioState(); // v2.3: which tabs are playing sound / muted
// Final tab-bar order: pinned first, then tabs with group members kept adjacent.
const orderedIds = () => { const all = pins.order(order.order([...tabs.keys()])); const np = all.filter(i => !pins.is(i)); return all.filter(i => pins.is(i)).concat(groups.order(np)); };
let activeId = null;
let nextId = 1;
let sidebarOpen = false;
const TOOLBAR_H = 84;
const SIDEBAR_W = 360;
const stats = { blocked: 0 };

// v0.5: per-tab favicons and closed-tab stack (Ctrl+Shift+T). Pins live in pins.js, downloads in downloads.js.
const favicons = new Map(); // id -> favicon url
const closedStack = []; // [{url, title}] most-recent-last

// The rectangle available to web pages (below the toolbar, left of the sidebar). One definition, used by layout and divider drag.
function contentArea() {
  const [w, h] = win.getContentSize();
  return { x: 0, y: TOOLBAR_H, width: w - (sidebarOpen ? SIDEBAR_W : 0), height: h - TOOLBAR_H };
}

function layout() {
  if (!win) return;
  const area = contentArea();
  if (split.active && tabs.has(split.left) && tabs.has(split.right)) {
    const b = split.bounds(area);
    tabs.get(split.left).setBounds(b.left); tabs.get(split.right).setBounds(b.right);
  } else {
    const view = tabs.get(activeId);
    if (view) view.setBounds(area);
  }
  win.webContents.send('layout', { sidebarOpen, sidebarW: SIDEBAR_W, split: split.toJSON(), area });
}

function pushTabs() {
  scheduleSessionSave();
  win.webContents.send('tabs', {
    activeId,
    groups: groups.list(),
    split: split.toJSON(),
    tabs: orderedIds().map(id => {
      const v = tabs.get(id);
      return { id, title: v.webContents.getTitle() || 'New Tab', url: v.webContents.getURL(),
        pinned: pins.is(id), groupId: groups.groupOf(id), favicon: favicons.get(id) || '', loading: v.webContents.isLoading(),
        audible: audio.isPlaying(id), muted: audio.isMuted(id) };
    }),
    blocked: stats.blocked
  });
}

const { normalize, isLocalHttp, upgradeTarget } = require('./urlinput');
const pdfx = require('./pdfexport');
const bm = require('./bookmarks');

function newTab(url, opts = {}) {
  const id = nextId++;
  const view = new BrowserView({
    webPreferences: { partition: 'persist:xer', contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'preload-internal.js'), backgroundThrottling: !gameCfg.keepAlive }
  });
  tabs.set(id, view);
  if (opts.after != null && tabs.has(opts.after)) order.addAfter(id, opts.after); else order.add(id);
  const wc = view.webContents;
  // A link that opens a new tab joins the opener's group (like Chrome/Edge); pinned openers don't group.
  wc.setWindowOpenHandler(({ url }) => { const nid = newTab(url, { after: id }); const g = groups.groupOf(id); if (g != null) { groups.assign(nid, g); pushTabs(); } return { action: 'deny' }; });
  ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']
    .forEach(e => wc.on(e, pushTabs));
  // v0.5: favicon capture
  wc.on('page-favicon-updated', (_, urls) => {
    if (urls && urls.length) { favicons.set(id, urls[0]); pushTabs(); }
  });
  // v2.3: tab audio indicator. Chromium tells us when a tab starts/stops making sound.
  wc.on('media-started-playing', () => { if (audio.setPlaying(id, true)) pushTabs(); });
  wc.on('media-paused', () => { if (audio.setPlaying(id, false)) pushTabs(); });
  // Auto-upgrade http -> https
  wc.on('did-finish-load', () => { if (gameMode && !gameCfg.hideOverlayDefault && id === activeId && /^https?:/.test(wc.getURL())) { wc.executeJavaScript(gaming.overlayScript()).catch(() => {}); } });
  wc.on('did-navigate', () => trackPlay(id));
  wc.on('did-navigate-in-page', () => trackPlay(id));
  wc.on('did-navigate', (_, u) => {
    if (!/^https?:/i.test(u)) return; // only real web pages, not reader/error/data pages
    history.unshift({ url: u, title: wc.getTitle(), t: Date.now() });
    history = history.slice(0, 2000); store.save('history', history);
  });
  wc.on('did-fail-load', (_, code, desc, u, isMain) => {
    if (isMain && code !== -3) wc.loadURL('data:text/html,' + encodeURIComponent(
      `<body style="background:#0b0b10;color:#e8e8f0;font-family:system-ui;display:grid;place-items:center;height:100vh"><div><h2>Can't reach this page</h2><p style="color:#9a9ab0">${String(desc).replace(/</g,'&lt;')}</p><p style="color:#9a9ab0">${String(u).replace(/</g,'&lt;')}</p></div>`));
  });
  // HTTPS upgrade for link clicks AND server redirects (an http:// redirect used to slip through will-navigate).
  const upgradeNav = (e, u) => { const t = upgradeTarget(u); if (t) { e.preventDefault(); wc.loadURL(t); } };
  wc.on('will-navigate', upgradeNav);
  wc.on('will-redirect', upgradeNav);
  // v2.0: per-site zoom. Chromium resets zoom per page load, so re-apply the level saved for this host.
  const applyZoom = (_e, u) => { const t = typeof u === 'string' ? u : wc.getURL(); try { wc.setZoomLevel(zoomx.levelFor(siteZoom, t)); } catch {} };
  wc.on('did-navigate', applyZoom); wc.on('did-navigate-in-page', (e, u, isMain) => { if (isMain !== false) applyZoom(e, u); });
  switchTab(id);
  wc.loadURL((url && normalize(url)) || 'file://' + path.join(__dirname, '../renderer/newtab.html'));
  return id;
}

function leaveSplit() {
  if (!split.active) return;
  const other = [split.left, split.right].filter(i => i !== activeId);
  split.close();
  other.forEach(i => { const v = tabs.get(i); if (v) try { win.removeBrowserView(v); } catch {} });
}

function switchTab(id) {
  if (!tabs.has(id)) return;
  // Clicking a tab that is part of the split just moves focus between the panes.
  if (split.has(id) && split.has(activeId)) {
    split.setFocus(id); activeId = id; layout(); pushTabs(); return;
  }
  if (split.active && !split.has(id)) leaveSplit();
  if (activeId && tabs.get(activeId)) win.removeBrowserView(tabs.get(activeId));
  activeId = id;
  if (gameMode && !gameCfg.hideOverlayDefault) { const w2 = tabs.get(id)?.webContents; if (w2 && /^https?:/.test(w2.getURL())) w2.executeJavaScript(gaming.overlayScript()).catch(() => {}); }
  win.addBrowserView(tabs.get(id));
  layout(); pushTabs();
}

function closeTab(id) {
  const v = tabs.get(id); if (!v) return;
  endPlay(id);   // count play time before the tab goes away
  // v0.5: remember closed tab for Ctrl+Shift+T (skip internal pages)
  try {
    const u = v.webContents.getURL();
    if (/^https?:/.test(u)) {
      closedStack.push({ url: u, title: v.webContents.getTitle() });
      if (closedStack.length > 25) closedStack.shift();
    }
  } catch {}
  // Remember where the tab sat so focus lands on its neighbor (like every other browser), not the last tab.
  const before = orderedIds(); const pos = before.indexOf(id);
  const survivor = split.remove(id);
  win.removeBrowserView(v); v.webContents.destroy(); tabs.delete(id);
  if (survivor != null && tabs.has(survivor)) { activeId = survivor; layout(); }
  order.remove(id); pins.prune(tabs.keys()); groups.prune(tabs.keys()); audio.prune(tabs.keys()); favicons.delete(id);
  if (activeId === id) {
    activeId = null;
    const after = orderedIds();
    const next = after.length ? after[Math.min(pos, after.length - 1)] : null;
    next ? switchTab(next) : newTab();
  } else pushTabs();
}

function toggleSplit(id = activeId) {
  if (split.active) { // un-split: keep the focused pane, hide the other
    const keep = split.focusedId() ?? activeId;
    [split.left, split.right].forEach(i => { const v = tabs.get(i); if (v) try { win.removeBrowserView(v); } catch {} });
    split.close(); activeId = keep;
    if (tabs.has(keep)) win.addBrowserView(tabs.get(keep));
    layout(); pushTabs(); return false;
  }
  const partner = SplitState.pickPartner(id, orderedIds());
  if (partner == null) return false; // need a second tab to split with
  split.open(id, partner);
  win.addBrowserView(tabs.get(id)); win.addBrowserView(tabs.get(partner));
  activeId = id; layout(); pushTabs(); return true;
}

function reopenClosedTab() {
  while (closedStack.length) {
    const t = closedStack.pop();
    if (t.url && /^https?:/.test(t.url)) { newTab(t.url); return true; }
  }
  return false;
}

function duplicateTab(id) {
  const v = tabs.get(id); if (!v) return;
  try { const nid = newTab(v.webContents.getURL(), { after: id }); const g = groups.groupOf(id); if (g != null) { groups.assign(nid, g); pushTabs(); } } catch {}
}

// v0.5: session restore (Firefox-style) — save open web tabs on quit, reopen on start
// Session format v3: [{url, pinned, group?: {key, name, color, collapsed}}]. Older sessions (plain URL strings) still load.
let sessionTimer = null;
let sessionAllowEmpty = false; // set true only when the user deliberately closes every tab
let quitting = false;
function saveSession() {
  const rows = orderedIds().map(id => {
    let url = ''; try { url = tabs.get(id).webContents.getURL(); } catch {}
    const g = groups.get(groups.groupOf(id));
    return g ? { url, pinned: pins.is(id), group: { key: g.id, name: g.name, color: g.color, collapsed: g.collapsed } } : { url, pinned: pins.is(id) };
  }).filter(r => /^https?:/.test(r.url));
  // During shutdown the tabs may already be torn down. Never replace a good session with an empty one.
  if (!rows.length && !sessionAllowEmpty) return;
  store.save('session', rows.slice(0, 40));
}
// Debounced autosave so a crash or kill does not lose your tabs.
function scheduleSessionSave() {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => { if (!quitting) { try { saveSession(); } catch {} } }, 1500);
}

function restoreSession() {
  const rows = store.load('session', []);
  if (!Array.isArray(rows)) return false;
  const norm = rows.map(r => typeof r === 'string' ? { url: r, pinned: false } : r)
    .filter(r => r && /^https?:/.test(r.url)).slice(0, 40);
  if (!norm.length) return false;
  const gmap = new Map(); // saved group key -> live group id
  norm.forEach(r => {
    const id = newTab(r.url);
    if (r.pinned) { pins.toggle(id); return; }
    const g = r.group;
    if (g && typeof g === 'object') {
      if (!gmap.has(g.key)) { const gid = groups.create([id], g.name, g.color); if (g.collapsed) groups.toggleCollapsed(gid); gmap.set(g.key, gid); }
      else groups.assign(id, gmap.get(g.key));
    }
  });
  pushTabs();
  return true;
}

async function setupAdblock(ses) {
  try {
    const cache = pathx.join(app.getPath('userData'), 'adblock-engine.bin');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cache,
      read: async (p) => fsx.promises.readFile(p),
      write: async (p, buf) => fsx.promises.writeFile(p, buf)
    });
    blocker.enableBlockingInSession(ses);
    blocker.on('request-blocked', () => { stats.blocked++; });
    console.log('[xer] adblock engine ready');
  } catch (e) { console.log('[xer] adblock engine unavailable, using built-in list:', e.message); }
}

let extBoot = null; // set by setupIpc(): loads enabled extensions at startup
function setupPrivacy() {
  const ses = session.fromPartition('persist:xer');
  setupAdblock(ses);
  downloads.attach(ses,
    list => { if (win && !win.isDestroyed()) win.webContents.send('downloads', list); },
    list => store.save('downloads', list));
  ses.webRequest.onBeforeRequest((d, cb) => {
    if (isBlocked(d.url)) { stats.blocked++; return cb({ cancel: true }); }
    cb({});
  });
  ses.webRequest.onBeforeSendHeaders((d, cb) => {
    const h = d.requestHeaders;
    h['DNT'] = '1'; h['Sec-GPC'] = '1';
    delete h['X-Client-Data']; // Chrome variations tracking header
    // Strip cross-origin referrers down to origin
    if (h['Referer']) { try { const r = new URL(h['Referer']); if (r.origin !== new URL(d.url).origin) h['Referer'] = r.origin + '/'; } catch {} }
    cb({ requestHeaders: h });
  });
  ses.setPermissionRequestHandler((wc, perm, cb) => {
    let host = ''; try { host = new URL(wc.getURL()).hostname; } catch {}
    const key = host + '|' + perm;
    if (key in sitePerms) return cb(sitePerms[key]);
    // Game Mode: a modal dialog would steal focus mid-game. Deny unknown requests quietly (never auto-grant).
    if (gameMode && gameCfg.blockPrompts) { try { win.webContents.send('game:denied', { host, perm }); } catch {} return cb(false); }
    const { dialog } = require('electron');
    dialog.showMessageBox(win, { type: 'question', buttons: ['Allow', 'Block'], defaultId: 1, cancelId: 1,
      message: `${host} wants permission: ${perm}`, checkboxLabel: 'Remember my choice', checkboxChecked: true })
      .then(r => { const ok = r.response === 0; if (r.checkboxChecked) { sitePerms[key] = ok; store.save('perms', sitePerms); } cb(ok); });
  });
  ses.setSpellCheckerEnabled(false);

}

async function pageContext() {
  const v = tabs.get(activeId); if (!v) return null;
  const wc = v.webContents;
  let text = '';
  try { text = await wc.executeJavaScript('document.body ? document.body.innerText : ""'); } catch {}
  return { title: wc.getTitle(), url: wc.getURL(), text: text.slice(0, 12000) };
}

// v0.5: awesomebar. Ranking lives in suggest.js (pure, tested); data stays on-device.
const suggest = (q) => suggestRank(q, history, bookmarks);

// One zoom path for the toolbar and Ctrl +/-/0: clamp to Chromium's range and remember the level for the site.
function zoomActive(d) {
  const wc = tabs.get(activeId)?.webContents; if (!wc) return null;
  const level = zoomx.step(wc.getZoomLevel(), Number(d));
  wc.setZoomLevel(level);
  if (zoomx.remember(siteZoom, wc.getURL(), level)) store.save('zoom', siteZoom);
  try { win.webContents.send('zoom:level', { id: activeId, percent: zoomx.percent(level) }); } catch {}
  return zoomx.percent(level);
}

function setupIpc() {
  ipcMain.handle('tab:new', (_, url) => newTab(url));
  ipcMain.handle('tab:switch', (_, id) => switchTab(id));
  ipcMain.handle('tab:close', (_, id) => closeTab(id));
  ipcMain.handle('tab:reopen', () => reopenClosedTab());
  ipcMain.handle('split:toggle', () => toggleSplit());
  ipcMain.handle('split:ratio', (_, r) => { if (!split.active || !split.setRatio(r)) return false; layout(); return split.ratio; });
  ipcMain.handle('split:swap', () => { if (!split.swap()) return false; layout(); pushTabs(); return true; });
  ipcMain.handle('split:get', () => split.toJSON());
  // Draggable divider: the renderer reports the pointer x while dragging; we turn it into a ratio.
  ipcMain.handle('split:drag', (_, x) => {
    if (!split.active) return false;
    const r = SplitState.ratioFromX(x, contentArea());
    if (r == null || !split.setRatio(r)) return false;
    layout(); return split.ratio;
  });
  ipcMain.handle('tab:duplicate', (_, id) => duplicateTab(id));
  // v0.8 drag-and-drop reordering. Drop `id` before/after `targetId`.
  // Crossing the pinned boundary pins/unpins; dropping next to a grouped tab joins that group; dropping next to an ungrouped tab leaves any group.
  ipcMain.handle('tab:move', (_, id, targetId, after) => {
    if (!tabs.has(id) || !tabs.has(targetId) || id === targetId) return false;
    after = !!after;
    if (pins.is(targetId) && !pins.is(id)) { pins.toggle(id); groups.remove(id); }
    else if (!pins.is(targetId) && pins.is(id)) pins.unpin(id);
    if (!pins.is(id)) {
      const tg = groups.groupOf(targetId);
      if (tg != null) groups.assign(id, tg); else groups.remove(id);
    }
    order.move(id, targetId, after);
    pushTabs(); return true;
  });
  ipcMain.handle('tab:pin', (_, id) => { if (!tabs.has(id)) return false; pins.toggle(id); if (pins.is(id)) groups.remove(id); pushTabs(); return pins.is(id); });
  // v2.3: mute/unmute a tab (speaker badge or tab context menu). The mute survives playback
  // pauses, so a silenced video that resumes stays silent until the user unmutes it.
  ipcMain.handle('tab:mute', (_, id) => {
    const v = tabs.get(id); if (!v) return false;
    const m = audio.toggleMute(id);
    try { v.webContents.setAudioMuted(m); } catch {}
    pushTabs(); return m;
  });
  // v0.7 tab groups. Pinned tabs cannot be grouped.
  ipcMain.handle('group:create', (_, ids, name, color) => {
    const valid = (Array.isArray(ids) ? ids : [ids]).filter(i => tabs.has(i) && !pins.is(i));
    if (!valid.length) return null;
    const gid = groups.create(valid, typeof name === 'string' ? name : '', color); pushTabs(); return gid;
  });
  ipcMain.handle('group:add', (_, tabId, gid) => { if (!tabs.has(tabId) || pins.is(tabId)) return false; const ok = groups.assign(tabId, gid); pushTabs(); return ok; });
  ipcMain.handle('group:remove', (_, tabId) => { groups.remove(tabId); pushTabs(); return true; });
  ipcMain.handle('group:rename', (_, gid, name) => { const ok = groups.rename(gid, typeof name === 'string' ? name : ''); pushTabs(); return ok; });
  ipcMain.handle('group:color', (_, gid, color) => { const ok = groups.setColor(gid, color); pushTabs(); return ok; });
  ipcMain.handle('group:toggle', (_, gid) => { const r = groups.toggleCollapsed(gid); pushTabs(); return r; });
  ipcMain.handle('group:ungroup', (_, gid) => { groups.ungroup(gid); pushTabs(); return true; });
  ipcMain.handle('group:close', (_, gid) => { for (const t of groups.members(gid)) closeTab(t); return true; });
  ipcMain.handle('nav:go', (_, url) => { const u = normalize(url); if (u) return tabs.get(activeId)?.webContents.loadURL(u); });
  ipcMain.handle('nav:back', () => tabs.get(activeId)?.webContents.goBack());
  ipcMain.handle('nav:forward', () => tabs.get(activeId)?.webContents.goForward());
  ipcMain.handle('nav:reload', () => tabs.get(activeId)?.webContents.reload());
  ipcMain.handle('nav:suggest', (_, q) => suggest(q));
  ipcMain.handle('sidebar:toggle', () => { sidebarOpen = !sidebarOpen; layout(); return sidebarOpen; });
  ipcMain.handle('bm:list', () => bookmarks);
  ipcMain.handle('bm:toggle', () => {
    const wc = tabs.get(activeId)?.webContents; if (!wc) return false;
    const url = wc.getURL(); if (!bm.isWeb(url)) return false; // only http(s) pages can be bookmarked (not file:, data:, view-source:, devtools:)
    const i = bookmarks.findIndex(b => b.url === url);
    if (i >= 0) bookmarks.splice(i, 1); else bookmarks.push({ url, title: wc.getTitle() });
    store.save('bookmarks', bookmarks); return i < 0;
  });
  // v1.8 bookmarks manager. Edits are by URL; import/export use the standard bookmarks HTML file.
  // XER_TEST_BM_DIR lets automated tests export/import without a file dialog.
  ipcMain.handle('bm:search', (_, q) => bm.search(bookmarks, q));
  ipcMain.handle('bm:rename', (_, url, title) => { const ok = bm.rename(bookmarks, url, title); if (ok) store.save('bookmarks', bookmarks); return ok; });
  ipcMain.handle('bm:remove', (_, url) => { const ok = bm.remove(bookmarks, url); if (ok) store.save('bookmarks', bookmarks); return ok; });
  ipcMain.handle('bm:export', async () => {
    try {
      let dest;
      if (process.env.XER_TEST_BM_DIR) dest = pathx.join(process.env.XER_TEST_BM_DIR, 'bookmarks.html');
      else {
        const { dialog } = require('electron');
        const r = await dialog.showSaveDialog(win, { title: 'Export bookmarks', defaultPath: pathx.join(app.getPath('downloads'), 'xer-bookmarks.html'), filters: [{ name: 'Bookmarks (HTML)', extensions: ['html'] }] });
        if (r.canceled || !r.filePath) return { ok: false, canceled: true };
        dest = r.filePath;
      }
      await fsx.promises.writeFile(dest, bm.toHtml(bookmarks));
      return { ok: true, path: dest, count: bookmarks.length };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bm:import', async () => {
    try {
      let src;
      if (process.env.XER_TEST_BM_DIR) src = pathx.join(process.env.XER_TEST_BM_DIR, 'import.html');
      else {
        const { dialog } = require('electron');
        const r = await dialog.showOpenDialog(win, { title: 'Import bookmarks', properties: ['openFile'], filters: [{ name: 'Bookmarks (HTML)', extensions: ['html', 'htm'] }] });
        if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
        src = r.filePaths[0];
      }
      const st = await fsx.promises.stat(src);
      if (st.size > 20 * 1024 * 1024) return { ok: false, error: 'That file is too large to be a bookmarks export.' };
      const found = bm.parseHtml(await fsx.promises.readFile(src, 'utf8'));
      if (!found.length) return { ok: false, error: 'No web bookmarks were found in that file.' };
      const added = bm.merge(bookmarks, found);
      if (added) store.save('bookmarks', bookmarks);
      return { ok: true, found: found.length, added };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('hist:list', () => history.slice(0, 200));
  ipcMain.handle('hist:clear', () => { history = []; store.save('history', history); return true; });
  ipcMain.handle('dl:list', () => downloads.list());
  ipcMain.handle('dl:clear', () => { downloads.clear(); return true; });
  ipcMain.handle('dl:open', (_, id) => downloads.openFile(id));
  ipcMain.handle('dl:show', (_, id) => downloads.showInFolder(id));
  ipcMain.handle('dl:cancel', (_, id) => downloads.cancel(id));
  ipcMain.handle('find', (_, text, fwd = true) => {
    const wc = tabs.get(activeId)?.webContents; if (!wc) return;
    text ? wc.findInPage(text, { forward: fwd, findNext: true }) : wc.stopFindInPage('clearSelection');
  });
  ipcMain.handle('zoom', (_, d) => zoomActive(d));
  // v2.0 per-site zoom list (Settings > Zoom). Internal pages only.

  ipcMain.handle('devtools', () => tabs.get(activeId)?.webContents.toggleDevTools());
  ipcMain.handle('perms:reset', () => { sitePerms = {}; store.save('perms', sitePerms); return true; });
  // v1.4 Save as PDF. Normally shows a Save dialog; XER_TEST_PDF_DIR lets the automated tests save without a dialog.
  ipcMain.handle('page:pdf', async () => {
    const wc = tabs.get(activeId)?.webContents; if (!wc) return { ok: false, error: 'No active tab' };
    const url = wc.getURL();
    if (!pdfx.canPrint(url)) return { ok: false, error: 'This page cannot be saved as a PDF.' };
    try {
      const name = pdfx.safeName(wc.getTitle(), url);
      let dest;
      if (process.env.XER_TEST_PDF_DIR) dest = pdfx.uniquePath(process.env.XER_TEST_PDF_DIR, name, fsx.existsSync);
      else {
        const { dialog } = require('electron');
        const r = await dialog.showSaveDialog(win, { title: 'Save page as PDF', defaultPath: pathx.join(app.getPath('downloads'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
        if (r.canceled || !r.filePath) return { ok: false, canceled: true };
        dest = r.filePath.toLowerCase().endsWith('.pdf') ? r.filePath : r.filePath + '.pdf';
      }
      const buf = await wc.printToPDF(pdfx.pdfOptions());
      if (!pdfx.looksLikePdf(buf)) return { ok: false, error: 'The page could not be converted to a PDF.' };
      await fsx.promises.writeFile(dest, buf);
      return { ok: true, path: dest, bytes: buf.length };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('reader:open', async () => {
    const wc = tabs.get(activeId)?.webContents; if (!wc) return { ok: false, error: 'No active tab' };
    try {
      const art = await wc.executeJavaScript(`(() => {
        ${READABILITY_SRC}
        const doc = document.cloneNode(true);
        const a = new Readability(doc).parse();
        return a ? { title: a.title, byline: a.byline, content: a.content } : null;
      })()`);
      if (!art) return { ok: false, error: 'No article found on this page' };
      const esc = (x) => String(x).replace(/</g, '&lt;');
      const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${readerSafe.READER_CSP}"><title>${esc(art.title)}</title>
<style>body{background:#0b0b10;color:#e8e8f0;font-family:Georgia,serif;max-width:680px;margin:0 auto;padding:48px 24px;line-height:1.7}
h1{font-family:system-ui;line-height:1.2}p.byline{color:#9a9ab0;font-style:italic}
a{color:#7aa2f7}img{max-width:100%;height:auto}figure{margin:24px 0}
blockquote{border-left:3px solid #34344d;margin:24px 0;padding-left:16px;color:#c0c0d0}</style>
<h1>${esc(art.title)}</h1>${art.byline ? `<p class="byline">${esc(art.byline)}</p>` : ''}${readerSafe.sanitize(art.content)}
<div style="border-top:1px solid #34344d;margin-top:48px;padding-top:16px;color:#9a9ab0;font-family:system-ui">Xer Reader — press the back button to return to the original page.</div>`;
      wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  // Internal-page APIs: only callable from OUR bundled pages (exact file:// path inside src/renderer).
  // Web pages (including ones with a lookalike URL) are rejected.
  const RENDERER_DIR = path.resolve(__dirname, '../renderer');
  const internal = (e) => {
    try {
      const u = new URL(e.senderFrame.url);
      if (u.protocol !== 'file:') return false;
      const p = path.resolve(decodeURIComponent(u.pathname.replace(/^\/([A-Za-z]:)/, '$1')));
      return p.startsWith(RENDERER_DIR + path.sep);
    } catch { return false; }
  };
  const guard = (fn) => (e, ...a) => { if (!internal(e)) throw new Error('forbidden'); return fn(...a); };
  // v1.9 site permissions manager: see, flip or forget each remembered Allow/Block decision.
  ipcMain.handle('perm:list', guard((q) => sperm.list(sitePerms, q)));
  ipcMain.handle('perm:set', guard((host, perm, allowed) => { if (sperm.set(sitePerms, String(host), String(perm), allowed === true)) store.save('perms', sitePerms); return sperm.list(sitePerms); }));
  ipcMain.handle('perm:forget', guard((host, perm) => { if (sperm.forget(sitePerms, String(host), String(perm))) store.save('perms', sitePerms); return sperm.list(sitePerms); }));
  ipcMain.handle('perm:forgetSite', guard((host) => { if (sperm.forgetSite(sitePerms, String(host))) store.save('perms', sitePerms); return sperm.list(sitePerms); }));
  ipcMain.handle('perm:reset', guard(() => { sitePerms = {}; store.save('perms', sitePerms); return []; }));
  ipcMain.handle('zoom:list', guard((q) => zoomx.list(siteZoom, q)));
  ipcMain.handle('zoom:forget', guard((host) => {
    if (zoomx.forget(siteZoom, String(host))) {
      store.save('zoom', siteZoom);
      for (const v of tabs.values()) { try { if (zoomx.hostOf(v.webContents.getURL()) === String(host)) v.webContents.setZoomLevel(0); } catch {} }
    }
    return zoomx.list(siteZoom);
  }));
  ipcMain.handle('zoom:reset', guard(() => {
    siteZoom = {}; store.save('zoom', siteZoom);
    for (const v of tabs.values()) { try { v.webContents.setZoomLevel(0); } catch {} }
    return [];
  }));
  ipcMain.handle('data:clear', guard(async (req) => {
    const p = cleardata.plan(req), ses = session.fromPartition('persist:xer'), done = [];
    for (const k of p.kinds) {
      if (k === 'history') { history = cleardata.keepOlder(history, p.since, 't'); store.save('history', history); }
      else if (k === 'cookies') await ses.clearStorageData({ storages: cleardata.COOKIE_STORAGES }); // Electron cannot range-clear site data: always everything
      else if (k === 'cache') { await ses.clearCache(); await ses.clearCodeCaches({}); }
      else if (k === 'permissions') { sitePerms = {}; store.save('perms', sitePerms); }
      else if (k === 'downloads') downloads.clearFinished(p.since);
      done.push(k);
    }
    return { ok: true, cleared: done, range: p.range };
  }));
  // ---- Gaming / Game Mode ----
  const gamingFile = () => path.join(app.getPath('userData'), 'gaming.json');
  const overlayOn = new Set(); // tab ids with the FPS overlay running
  async function setOverlay(on) {
    const wc = tabs.get(activeId)?.webContents; if (!wc) return false;
    try {
      await wc.executeJavaScript(on ? gaming.overlayScript() : gaming.overlayOffScript());
      on ? overlayOn.add(activeId) : overlayOn.delete(activeId);
      return on;
    } catch { return false; }
  }
  function gameState() { return { cfg: gameCfg, active: gameMode, overlay: overlayOn.has(activeId), restartNeeded: gameRestartNeeded }; }
  let gameRestartNeeded = false;
  // ---- Extensions (unpacked Chrome extensions, MV2/MV3) ----
  let extList = exts.normalizeList(store.load('extensions', []));
  const saveExt = () => store.save('extensions', extList.map(({ path, name, version, enabled }) => ({ path, name, version, enabled })));
  const extSes = () => session.fromPartition('persist:xer');
  const extApi = () => extSes().extensions;
  const extView = () => extList.map(e => ({ ...e, loaded: !!(e.id && extApi() && extApi().getExtension && extApi().getExtension(e.id)) }));
  async function extLoad(e) {
    try { const x = await extApi().loadExtension(e.path, { allowFileAccess: false }); e.id = x.id; e.error = ''; return true; }
    catch (err) { e.error = String(err && err.message || err).slice(0, 200); return false; }
  }
  async function extLoadAll() { for (const e of extList) if (e.enabled) await extLoad(e); saveExt(); }
  extBoot = extLoadAll;
  ipcMain.handle('ext:list', guard(() => extView()));
  ipcMain.handle('ext:add', guard(async () => {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(win, { title: 'Choose the extension folder (contains manifest.json)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { cancelled: true };
    const dir = r.filePaths[0];
    const m = exts.readManifest(dir);
    const warn = m.allSites ? '\n\nThis extension can read and change EVERY site you visit.' : (m.risky.length ? '\n\nSensitive access: ' + m.risky.join(', ') : '');
    const c = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Add extension', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Add "' + m.name + '" v' + m.version + '?', detail: dir + warn + '\n\nOnly add extensions you trust.' });
    if (c.response !== 0) return { cancelled: true };
    extList = exts.upsert(extList, { path: dir, name: m.name, version: m.version, enabled: true, id: '' });
    const cur = extList.find(e => e.path === dir);
    await extLoad(cur);   // sets cur.id / cur.error on the stored object
    saveExt();
    return { ok: true, list: extView() };
  }));
  ipcMain.handle('ext:toggle', guard(async (p, on) => {
    const e = extList.find(x => x.path === p); if (!e) return extView();
    e.enabled = !!on;
    if (e.enabled) await extLoad(e); else if (e.id) { try { await extApi().removeExtension(e.id); } catch {} e.id = ''; }
    saveExt(); return extView();
  }));
  ipcMain.handle('ext:remove', guard(async (p) => {
    const e = extList.find(x => x.path === p);
    if (e && e.id) { try { await extApi().removeExtension(e.id); } catch {} }
    extList = extList.filter(x => x.path !== p); saveExt(); return extView();
  }));

  ipcMain.handle('game:get', guard(() => gameState()));
  ipcMain.handle('game:set', guard((patch) => {
    const before = gameCfg;
    const next = gaming.normalize({ ...gameCfg, ...(patch || {}) });
    if (gaming.needsRestart(before, next)) gameRestartNeeded = true;
    gameCfg = next; store.save('gaming', gameCfg);
    try { require('fs').writeFileSync(gamingFile(), JSON.stringify(gameCfg)); } catch {}   // read synchronously at next startup
    if ('enabled' in (patch || {})) gameMode = gameCfg.enabled;
    win.webContents.send('game:state', gameState());
    return gameState();
  }));
  ipcMain.handle('game:toggle', guard(async () => {
    gameMode = !gameMode;
    const next = gaming.normalize({ ...gameCfg, enabled: gameMode });
    if (gaming.needsRestart(gameCfg, next)) gameRestartNeeded = true;
    gameCfg = next; try { require('fs').writeFileSync(gamingFile(), JSON.stringify(gameCfg)); } catch {}
    store.save('gaming', gameCfg);
    await setOverlay(gameMode && !gameCfg.hideOverlayDefault);
    win.webContents.send('game:state', gameState());
    return gameState();
  }));
  ipcMain.handle('game:overlay', guard(async () => { await setOverlay(!overlayOn.has(activeId)); win.webContents.send('game:state', gameState()); return gameState(); }));
  ipcMain.handle('game:restart', guard(() => { app.relaunch(); app.exit(0); }));
  ipcMain.handle('net:status', guard(() => network.status()));
  ipcMain.handle('net:add', guard((p) => network.addProxy(p)));
  ipcMain.handle('net:remove', guard((id) => network.removeProxy(id)));
  ipcMain.handle('net:mode', guard((m, id) => network.setMode(m, id)));
  ipcMain.handle('net:doh', guard((on) => network.setDoh(on)));
  ipcMain.handle('net:ip', guard(async () => { try { return { ok: true, ip: await network.exitIp() }; } catch (e) { return { ok: false, error: e.message }; } }));
  ipcMain.handle('dash:get', guard(() => ({ ...widgets.get(), blocked: stats.blocked, bookmarks })));
  ipcMain.handle('dash:set', guard((d) => widgets.set(d)));
  ipcMain.handle('dash:reset', guard(() => widgets.reset()));
  ipcMain.handle('ai:get', guard(() => localai.get()));
  ipcMain.handle('ai:set', guard((p) => localai.set(p)));
  ipcMain.handle('ai:models', guard(async () => { try { return { ok: true, models: await localai.models() }; } catch (e) { return { ok: false, error: 'Ollama not reachable at ' + localai.get().ollamaUrl }; } }));
  // ---- Games library, network check, performance recorder ----
  ipcMain.handle('games:list', guard(() => ({ games: gameLib.games, playing: [...playing.values()].map(p => p.gameId) })));
  ipcMain.handle('games:add', guard((g) => { try { const n = gamelib.makeGame(g || {}, gameLib.games); gameLib = gamelib.normalizeLibrary({ hidden: gameLib.hidden, custom: [...gameLib.custom, n], stats: gameLib.stats }); saveLib(); return { ok: true, game: n }; } catch (e) { return { ok: false, error: e.message }; } }));
  ipcMain.handle('games:remove', guard((id) => {
    if (typeof id !== 'string') return { ok: false, error: 'Bad id.' };
    if (gamelib.BUILTIN.some(b => b.id === id)) gameLib = gamelib.normalizeLibrary({ hidden: [...new Set([...gameLib.hidden, id])], custom: gameLib.custom, stats: gameLib.stats });
    else gameLib = gamelib.normalizeLibrary({ hidden: gameLib.hidden, custom: gameLib.custom.filter(g => g.id !== id), stats: gameLib.stats });
    saveLib(); return { ok: true };
  }));
  ipcMain.handle('games:restore', guard(() => { gameLib = gamelib.normalizeLibrary({ hidden: [], custom: gameLib.custom, stats: gameLib.stats }); saveLib(); return { ok: true }; }));
  ipcMain.handle('games:launch', guard((id) => { const g = gameLib.games.find(x => x.id === id); if (!g) return { ok: false, error: 'Not in your library.' }; newTab(g.url); return { ok: true }; }));
  // Network check: 6 small timed requests to the game site's OWN origin (nothing else is ever contacted).
  ipcMain.handle('games:nettest', guard(async (id) => {
    const g = gameLib.games.find(x => x.id === id); const url = g && gamelib.probeUrl(g); if (!url) return { ok: false, error: 'Pick a game from your library.' };
    const rtts = [];
    for (let i = 0; i < 6; i++) {
      const t0 = performance.now();
      try { await fetch(url + '?xer=' + Date.now() + i, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000) }); rtts.push(performance.now() - t0); } catch { rtts.push(null); }
      await new Promise(r => setTimeout(r, 120));
    }
    const stats = gamelib.netStats(rtts); return { ok: true, name: g.name, stats, verdict: gamelib.netVerdict(stats) };
  }));
  // Performance recorder: records frame times in the ACTIVE tab, then reports average fps, 1% low and a smoothness grade.
  let recTab = null;
  ipcMain.handle('perf:start', guard(async () => {
    const wc = tabs.get(activeId)?.webContents; if (!wc || !/^https?:/.test(wc.getURL())) return { ok: false, error: 'Open a game page in the active tab first.' };
    try { await wc.executeJavaScript(gaming.recorderStopScript()); await wc.executeJavaScript(gaming.recorderStartScript()); recTab = activeId; return { ok: true }; } catch (e) { return { ok: false, error: 'Could not start recording on this page.' }; }
  }));
  ipcMain.handle('perf:stop', guard(async () => {
    const wc = tabs.get(recTab)?.webContents; recTab = null; if (!wc) return { ok: false, error: 'The recorded tab was closed.' };
    try { const frames = await wc.executeJavaScript(gaming.recorderStopScript()); const stats = gamelib.frameStats(frames); return { ok: true, stats, grade: gamelib.smoothnessGrade(stats) }; } catch { return { ok: false, error: 'Could not read the recording.' }; }
  }));
  // ---- Model Hub: run and customise your own AI from open-source models, all on-device ----
  const hubPulls = new Map(); // model id -> AbortController (one download per model at a time)
  const hubErr = (e) => ({ ok: false, error: String(e && e.message || e).slice(0, 300) });
  const ollamaUrl = () => localai.get().ollamaUrl;
  ipcMain.handle('hub:info', guard(async () => {
    const ramGb = Number(process.env.XER_TEST_RAM_GB) > 0 ? Number(process.env.XER_TEST_RAM_GB) : Math.round(os.totalmem() / 1073741824 * 10) / 10; // env override is for tests only
    let installed = [], running = false, version = '';
    try { installed = await ollama.list(ollamaUrl()); running = true; version = await ollama.version(ollamaUrl()).catch(() => ''); } catch {}
    return { ok: true, ramGb, running, version, ollamaUrl: ollamaUrl(), installed, catalog: modelhub.annotate(ramGb, 0),
      recommend: { chat: modelhub.recommend(ramGb, 0, 'chat'), code: modelhub.recommend(ramGb, 0, 'code'), reasoning: modelhub.recommend(ramGb, 0, 'reasoning') },
      presets: modelhub.PRESETS, active: localai.get().model, pulling: [...hubPulls.keys()] };
  }));
  ipcMain.handle('hub:pull', guard(async (id) => {
    if (!modelhub.isPullable(id)) return hubErr('That is not a valid model name.');
    if (hubPulls.has(id)) return hubErr('Already downloading ' + id + '.');
    const ctl = new AbortController(); hubPulls.set(id, ctl);
    const send = (s) => { try { win.webContents.send('hub:progress', { id, ...s }); } catch {} };
    try { await ollama.pull(ollamaUrl(), id, send, ctl.signal); return { ok: true }; }
    catch (e) { send({ status: 'failed', pct: 0, done: false, error: e.message }); return hubErr(e); }
    finally { hubPulls.delete(id); }
  }));
  ipcMain.handle('hub:cancel', guard((id) => { const c = hubPulls.get(id); if (c) c.abort(); return !!c; }));
  ipcMain.handle('hub:delete', guard(async (name) => {
    try { await ollama.remove(ollamaUrl(), name); if (localai.get().model === name) localai.set({ model: '' }); return { ok: true }; } catch (e) { return hubErr(e); }
  }));
  ipcMain.handle('hub:persona', guard(async (spec) => {
    try { const name = await ollama.createPersona(ollamaUrl(), spec || {}); return { ok: true, name }; } catch (e) { return hubErr(e); }
  }));
  ipcMain.handle('hub:use', guard((name) => {
    if (typeof name !== 'string' || !modelhub.PULL_RE.test(name)) return hubErr('Invalid model name.');
    localai.set({ provider: 'local', model: name }); return { ok: true, ai: localai.get() };
  }));
  ipcMain.handle('open:settings', () => newTab('file://' + path.join(__dirname, '../renderer/settings.html')));
  ipcMain.handle('claude:hasKey', () => claude.hasKey());
  ipcMain.handle('claude:setKey', (_, k) => { try { claude.saveKey(String(k || '').trim()); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('claude:ask', async (e, { messages, withPage, allowActions, streamId }) => {
    try {
      const pc = withPage ? await pageContext() : null;
      const add = allowActions && pc ? actions.SYSTEM_ADDENDUM : '';
      let text;
      if (localai.get().provider === 'local') {
        const system = 'You are the assistant of Xer Browser. Be concise.' + (pc ? `\n\nPage: ${pc.title} (${pc.url})\n${pc.text}` : '') + add;
        // Stream tokens to the sidebar unless actions are on (the action block must be parsed whole).
        const sid = typeof streamId === 'string' ? streamId.slice(0, 40) : '';
        const onToken = sid && !add ? (t) => { try { e.sender.send('ai:chunk', { id: sid, text: t }); } catch {} } : undefined;
        text = await localai.ask({ messages, system, onToken });
      } else {
        text = await claude.ask({ messages, pageContext: pc, extraSystem: add });
      }
      // Proposed actions are only parsed here; nothing runs until the user approves each one.
      const parsed = add ? actions.parse(text) : { text, actions: [] };
      return { ok: true, text: parsed.text || text, actions: parsed.actions, tabId: activeId, pageUrl: pc ? pc.url : '' };
    }
    catch (e) { return { ok: false, error: e.message }; }
  });
  // Runs ONE user-approved action on the tab it was proposed for. Re-validated here in main.
  ipcMain.handle('claude:runAction', async (_, { action, tabId }) => {
    try {
      const v = actions.validate(action); if (!v.ok) return { ok: false, error: v.error };
      const a = v.action, view = tabs.get(tabId);
      if (!view) return { ok: false, error: 'That tab was closed.' };
      if (tabId !== activeId) return { ok: false, error: 'Switch back to the tab this action was proposed for.' };
      if (a.type === 'navigate') { await view.webContents.loadURL(upgradeTarget(a.url) || a.url); return { ok: true }; }
      return await view.webContents.executeJavaScript(actions.pageScript(a));
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

app.whenReady().then(() => {
  bookmarks = bm.sanitize(store.load('bookmarks', [])); history = store.load('history', []); sitePerms = sperm.sanitize(store.load('perms', {})); siteZoom = zoomx.sanitize(store.load('zoom', {})); downloads.hydrate(store.load('downloads', []));
  widgets.init();
  gameLib = gamelib.normalizeLibrary(store.load('gamelib', null)); localai.init();
  setupPrivacy(); setupIpc();
  if (extBoot) extBoot().catch(e => console.log('[xer] extensions', e.message));
  network.init().catch(e => console.log('[xer] network init', e.message));
  win = new BrowserWindow({
    width: 1280, height: 820, title: 'Xer Browser', backgroundColor: '#0b0b10',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: !gameCfg.keepAlive }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.on('resize', layout);
  // v0.5: restore last session's tabs (if any), else open a fresh new-tab page
  win.webContents.once('did-finish-load', () => { if (!restoreSession()) newTab(); });
  win.webContents.on('before-input-event', (e, i) => {
    if (i.key === 'F12' && i.type === 'keyDown') tabs.get(activeId)?.webContents.toggleDevTools();
    if (i.control && i.type === 'keyDown') {
      if (i.key === 't' && !i.shift) { newTab(); e.preventDefault(); }
      if (i.key === 'w' && !i.shift) { closeTab(activeId); e.preventDefault(); }
      if (i.key === 'l') { win.webContents.send('focus-url'); e.preventDefault(); }
      if (i.key === 'r') { tabs.get(activeId)?.webContents.reload(); e.preventDefault(); }
      if (i.key === 'd') { win.webContents.send('shortcut', 'bookmark'); e.preventDefault(); }
      if (i.key === 'f') { win.webContents.send('shortcut', 'find'); e.preventDefault(); }
      if (i.key === 'p' && !i.shift) { win.webContents.send('shortcut', 'pdf'); e.preventDefault(); } // Ctrl+P
      if (i.key === 'h') { win.webContents.send('shortcut', 'history'); e.preventDefault(); }
      if (i.key === '=' || i.key === '+') { zoomActive(0.5); e.preventDefault(); }
      if (i.key === '-') { zoomActive(-0.5); e.preventDefault(); }
      if (i.key === '0') { zoomActive(0); e.preventDefault(); }
      if (i.key === 'Tab') { const ids = orderedIds(); switchTab(ids[(ids.indexOf(activeId) + 1) % ids.length]); e.preventDefault(); }
      if (i.shift && i.key.toLowerCase() === 's') { toggleSplit(); e.preventDefault(); } // Ctrl+Shift+S
      if (i.shift && i.key.toLowerCase() === 'g') { win.webContents.send('shortcut', 'game'); e.preventDefault(); }
      if (i.key === 'j' && !i.shift) { win.webContents.send('toggle-sidebar'); e.preventDefault(); }
      if (i.shift && i.key.toLowerCase() === 'p') { win.webContents.send('shortcut', 'pin'); e.preventDefault(); }
      if (i.shift && i.key.toLowerCase() === 't') { reopenClosedTab(); e.preventDefault(); } // Ctrl+Shift+T
      if (i.shift && i.key.toLowerCase() === 'o') { win.webContents.send('shortcut', 'bookmarks'); e.preventDefault(); } // Ctrl+Shift+O
      if (i.shift && i.key.toLowerCase() === 'j') { win.webContents.send('shortcut', 'downloads'); e.preventDefault(); } // Ctrl+Shift+J
    }
  });
});
app.on('login', (e, wc, req, authInfo, cb) => {
  const c = network.credsFor(authInfo);
  if (c) { e.preventDefault(); cb(c.username, c.password); }
});
// v0.5: persist session before quit
app.on('before-quit', () => { for (const id of [...playing.keys()]) { try { endPlay(id); } catch {} } if (!quitting) { try { saveSession(); } catch {} } quitting = true; clearTimeout(sessionTimer); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { if (!quitting) saveSession(); } catch {} quitting = true; app.quit(); });
app.on('window-all-closed', () => { if (!quitting) { try { saveSession(); } catch {} } quitting = true; app.quit(); });
