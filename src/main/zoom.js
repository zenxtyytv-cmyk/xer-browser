// Per-site zoom. Xer remembers the zoom level you chose for each site (like Firefox and Chrome) and
// applies it again on your next visit. Pure helpers (no Electron), so they are unit tested.
// Original code, no third-party library.
const MIN = -3, MAX = 5, STEP = 0.5;      // Chromium zoom levels: 0 = 100%, each step of 0.5 is about 9%
const MAX_ENTRIES = 2000;

// Keep a level inside the range Chromium supports (about 33% to 300%) and on a 0.5 grid.
function clamp(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX, Math.max(MIN, Math.round(n / STEP) * STEP));
}
// Zoom factor as shown to people: level 0 -> 100, 1 -> 120 (1.2^level), rounded to a whole percent.
const percent = (level) => Math.round(Math.pow(1.2, clamp(level)) * 100);
// d === 0 resets to 100%; otherwise move by d (clamped). Returns the new level.
function step(current, d) { return d === 0 ? 0 : clamp((Number(current) || 0) + (Number(d) || 0)); }
// Only real web pages have a zoom of their own. Returns the host to remember it under, or ''.
function hostOf(url) {
  try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : ''; } catch { return ''; }
}
// Saved zoom for a URL, or 0 (100%).
function levelFor(map, url) { const h = hostOf(url); return h && map && Object.prototype.hasOwnProperty.call(map, h) ? clamp(map[h]) : 0; }
// Remember a level for the URL's host. 100% is the default, so it is stored as "forget". Returns true if the map changed.
function remember(map, url, level) {
  const h = hostOf(url); if (!h) return false;
  const l = clamp(level), has = Object.prototype.hasOwnProperty.call(map, h);
  if (l === 0) { if (!has) return false; delete map[h]; return true; }
  if (has && map[h] === l) return false;
  map[h] = l; return true;
}
// Clean data loaded from disk: lowercase hosts without odd characters, finite non-zero levels, capped in size.
function sanitize(raw) {
  const out = {}; if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_ENTRIES) break;
    if (typeof k !== 'string' || !/^[a-z0-9.-]{1,253}$/.test(k) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    const l = clamp(v); if (l !== 0) out[k] = l;
  }
  return out;
}
// Rows for the Settings list, filtered by an optional search and sorted by host.
function list(map, q) {
  const needle = String(q || '').trim().toLowerCase();
  return Object.keys(map || {}).filter(h => !needle || h.includes(needle)).sort()
    .map(h => ({ host: h, level: map[h], percent: percent(map[h]) }));
}
function forget(map, host) { if (!Object.prototype.hasOwnProperty.call(map, host)) return false; delete map[host]; return true; }
module.exports = { MIN, MAX, STEP, MAX_ENTRIES, clamp, percent, step, hostOf, levelFor, remember, sanitize, list, forget };
