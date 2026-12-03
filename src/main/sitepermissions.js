// Site permissions manager (v1.9). Pure helpers over the remembered Allow/Block decisions
// that main.js keeps as { "host|permission": true|false }. No Electron needed, so it is unit tested.
// Original code, no third-party library.
const LABELS = {
  media: 'Camera and microphone', geolocation: 'Location', notifications: 'Notifications',
  midi: 'MIDI devices', midiSysex: 'MIDI devices (system exclusive)', 'clipboard-read': 'Clipboard (read)',
  'clipboard-sanitized-write': 'Clipboard (write)', fullscreen: 'Full screen', pointerLock: 'Pointer lock',
  openExternal: 'Open external apps', 'display-capture': 'Screen sharing', idleDetection: 'Idle detection',
  'window-management': 'Window management', 'speaker-selection': 'Speaker selection', 'top-level-storage-access': 'Cross-site storage'
};
const MAX_ENTRIES = 5000;
const key = (host, perm) => String(host) + '|' + String(perm);

// Human readable name; unknown permissions are shown as-is (cleaned) instead of being hidden.
function label(perm) { return LABELS[perm] || String(perm).replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'); }

// Splits "host|perm". Host can never contain "|", so the first one is the separator.
function parseKey(k) {
  if (typeof k !== 'string') return null;
  const i = k.indexOf('|'); if (i < 1 || i === k.length - 1) return null;
  return { host: k.slice(0, i), perm: k.slice(i + 1) };
}

// Drops malformed entries (bad key, non-boolean value) and caps the size. Used on load.
function sanitize(map) {
  const out = {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
  let n = 0;
  for (const k of Object.keys(map)) {
    if (n >= MAX_ENTRIES) break;
    if (typeof map[k] !== 'boolean' || !parseKey(k)) continue;
    out[k] = map[k]; n++;
  }
  return out;
}

// Flat list for the UI, sorted by site then permission. Optional text filter on host or permission label.
function list(map, q) {
  const needle = String(q == null ? '' : q).trim().toLowerCase();
  const rows = [];
  for (const k of Object.keys(sanitize(map))) {
    const p = parseKey(k);
    const row = { host: p.host, perm: p.perm, label: label(p.perm), allowed: map[k] === true };
    if (needle && !(row.host.toLowerCase().includes(needle) || row.label.toLowerCase().includes(needle) || row.perm.toLowerCase().includes(needle))) continue;
    rows.push(row);
  }
  return rows.sort((a, b) => a.host.localeCompare(b.host) || a.label.localeCompare(b.label));
}

// Each mutator edits the map in place and returns true when something changed.
function set(map, host, perm, allowed) {
  if (!host || !perm || String(host).includes('|')) return false;
  const k = key(host, perm), v = allowed === true;
  if (map[k] === v) return false;
  map[k] = v; return true;
}
function forget(map, host, perm) { const k = key(host, perm); if (!(k in map)) return false; delete map[k]; return true; }
function forgetSite(map, host) {
  let n = 0;
  for (const k of Object.keys(map)) { const p = parseKey(k); if (p && p.host === host) { delete map[k]; n++; } }
  return n;
}
module.exports = { label, parseKey, sanitize, list, set, forget, forgetSite, MAX_ENTRIES };
