// Game library + session stats + network quality grading. Pure logic (no Electron, no I/O) so it is fully unit tested.

// ---------- Games library ----------
const MAX_GAMES = 60;
const BUILTIN = [
  { id: 'gfn',    name: 'GeForce NOW',        url: 'https://play.geforcenow.com',  color: '#5d9200', builtin: true },
  { id: 'xcloud', name: 'Xbox Cloud Gaming',  url: 'https://www.xbox.com/play',    color: '#107c10', builtin: true },
  { id: 'luna',   name: 'Amazon Luna',        url: 'https://luna.amazon.com',      color: '#6d4aff', builtin: true },
  { id: 'shadow', name: 'Shadow PC',          url: 'https://app.shadow.tech',      color: '#2f6fd6', builtin: true },
  { id: 'steam',  name: 'Steam (web)',        url: 'https://store.steampowered.com', color: '#2a475e', builtin: true }
];
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Only http(s) web addresses are allowed (never javascript:, file:, data: ...). http is upgraded to https except for loopback.
function safeUrl(u) {
  try {
    const x = new URL(String(u || '').trim()); if (!/^https?:$/.test(x.protocol)) return null;
    if (x.username || x.password) return null;
    const loop = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname);
    if (x.protocol === 'http:' && !loop) x.protocol = 'https:';
    return x.href;
  } catch { return null; }
}
const COLOR_RE = /^#[0-9a-f]{6}$/i;
function makeGame({ name, url, color }, existing = []) {
  const n = clean(name, 40); if (!n) throw new Error('Give the game a name.');
  const safe = safeUrl(url); if (!safe) throw new Error('Enter a valid web address (https://...).');
  if (existing.length >= MAX_GAMES) throw new Error('Library is full (' + MAX_GAMES + ' games).');
  if (existing.some(g => g.url === safe)) throw new Error('That address is already in your library.');
  let id; do { id = 'g' + Math.random().toString(36).slice(2, 9); } while (existing.some(g => g.id === id));
  return { id, name: n, url: safe, color: COLOR_RE.test(color || '') ? color : '#7a2fd6', builtin: false, plays: 0, ms: 0, last: 0 };
}
// Merge saved library with built-ins (built-ins can be hidden but not edited into something unsafe).
function normalizeLibrary(saved) {
  const hidden = new Set(((saved && saved.hidden) || []).filter(x => typeof x === 'string'));
  const custom = ((saved && saved.custom) || []).filter(g => g && typeof g.id === 'string' && safeUrl(g.url) && clean(g.name, 40))
    .slice(0, MAX_GAMES).map(g => ({ id: g.id, name: clean(g.name, 40), url: safeUrl(g.url), color: COLOR_RE.test(g.color) ? g.color : '#7a2fd6', builtin: false,
      plays: Math.max(0, Math.floor(+g.plays) || 0), ms: Math.max(0, Math.floor(+g.ms) || 0), last: Math.max(0, Math.floor(+g.last) || 0) }));
  const stats = (saved && saved.stats) || {};
  const built = BUILTIN.filter(b => !hidden.has(b.id)).map(b => ({ ...b, plays: Math.max(0, Math.floor(+(stats[b.id] || {}).plays) || 0), ms: Math.max(0, Math.floor(+(stats[b.id] || {}).ms) || 0), last: Math.max(0, Math.floor(+(stats[b.id] || {}).last) || 0) }));
  return { games: [...built, ...custom], hidden: [...hidden], custom, stats };
}
// Which library game does a page URL belong to? Matches on host (and a path prefix when the library entry has one).
function matchGame(games, pageUrl) {
  let p; try { p = new URL(pageUrl); } catch { return null; }
  let best = null, bestLen = -1;
  for (const g of games) {
    let u; try { u = new URL(g.url); } catch { continue; }
    if (u.host !== p.host) continue;
    const prefix = u.pathname === '/' ? '/' : u.pathname.replace(/\/$/, '');
    if (!(p.pathname === prefix || p.pathname.startsWith(prefix === '/' ? '/' : prefix + '/'))) continue;
    if (prefix.length > bestLen) { best = g; bestLen = prefix.length; }
  }
  return best;
}
// Play-time accounting: add a finished session (ms) to the game. Ignores nonsense and caps one session at 12 hours.
function addSession(lib, id, ms, now = Date.now()) {
  const dur = Math.max(0, Math.min(12 * 3600e3, Math.floor(+ms) || 0)); if (dur < 5000) return lib; // under 5 s is not a play
  const bump = (g) => ({ ...g, plays: g.plays + 1, ms: g.ms + dur, last: now });
  const custom = lib.custom.map(g => g.id === id ? bump(g) : g);
  const isBuiltin = BUILTIN.some(b => b.id === id);
  const stats = { ...lib.stats };
  if (isBuiltin) { const s = stats[id] || { plays: 0, ms: 0, last: 0 }; stats[id] = { plays: s.plays + 1, ms: s.ms + dur, last: now }; }
  return normalizeLibrary({ hidden: lib.hidden, custom, stats });
}
const fmtDuration = (ms) => { const m = Math.round(ms / 60000); if (m < 1) return 'under a minute'; if (m < 60) return m + ' min'; const h = Math.floor(m / 60); return m % 60 ? h + ' h ' + (m % 60) + ' min' : h + ' h'; };

// ---------- Frame-time statistics (what actually decides if a game feels smooth) ----------
// samples = array of frame times in ms. Returns avg fps, 1% low and 0.1% low fps, and a stutter count.
function frameStats(samples) {
  const t = (Array.isArray(samples) ? samples : []).map(Number).filter(v => Number.isFinite(v) && v > 0 && v < 5000);
  if (t.length < 10) return { ok: false, frames: t.length };
  const total = t.reduce((a, b) => a + b, 0), avg = total / t.length;
  const sorted = [...t].sort((a, b) => b - a);                   // slowest frames first
  const low = (frac) => { const n = Math.max(1, Math.ceil(t.length * frac)); const worst = sorted.slice(0, n); return 1000 / (worst.reduce((a, b) => a + b, 0) / n); };
  const stutter = t.filter(v => v > avg * 2 && v > 33.4).length;  // frames at least 2x the average AND slower than 30 fps
  return { ok: true, frames: t.length, avgFps: +(1000 / avg).toFixed(1), low1: +low(0.01).toFixed(1), low01: +low(0.001).toFixed(1),
    worstMs: +sorted[0].toFixed(1), stutters: stutter, seconds: +(total / 1000).toFixed(1) };
}
function smoothnessGrade(s) {
  if (!s || !s.ok) return { grade: '?', text: 'Not enough frames yet. Play for a few seconds.' };
  const ratio = s.low1 / s.avgFps;                                // close to 1 = steady, low = spiky
  if (s.avgFps < 24) return { grade: 'D', text: 'Very low frame rate. Something is limiting the stream or this PC.' };
  if (ratio >= 0.75 && s.stutters <= s.frames * 0.002) return { grade: 'A', text: 'Smooth and steady.' };
  if (ratio >= 0.55) return { grade: 'B', text: 'Mostly smooth with occasional dips.' };
  if (ratio >= 0.35) return { grade: 'C', text: 'Noticeable stutter. Close other tabs or apps and check your connection.' };
  return { grade: 'D', text: 'Heavy stutter. Frame pacing is poor.' };
}

// ---------- Cloud-gaming network quality ----------
// rtts = round-trip times in ms (failed probes are null). Returns latency, jitter, loss and a plain verdict.
function netStats(rtts) {
  const all = Array.isArray(rtts) ? rtts : []; const ok = all.filter(v => Number.isFinite(v) && v >= 0);
  if (!all.length) return { ok: false };
  const loss = +(100 * (all.length - ok.length) / all.length).toFixed(0);
  if (!ok.length) return { ok: true, avg: null, min: null, max: null, jitter: null, loss: 100 };
  const avg = ok.reduce((a, b) => a + b, 0) / ok.length;
  const jitter = ok.length > 1 ? ok.slice(1).reduce((a, v, i) => a + Math.abs(v - ok[i]), 0) / (ok.length - 1) : 0; // mean change between probes
  return { ok: true, avg: +avg.toFixed(0), min: Math.round(Math.min(...ok)), max: Math.round(Math.max(...ok)), jitter: +jitter.toFixed(1), loss };
}
function netVerdict(s) {
  if (!s || !s.ok) return { level: 'unknown', text: 'No result.' };
  if (s.avg === null || s.loss >= 50) return { level: 'bad', text: 'Cannot reach it reliably. Check your connection or firewall.' };
  if (s.loss > 5 || s.avg > 100 || s.jitter > 30) return { level: 'poor', text: 'Not good for cloud gaming: expect lag or dropouts. Try wired or 5 GHz Wi-Fi.' };
  if (s.avg > 60 || s.jitter > 15 || s.loss > 1) return { level: 'ok', text: 'Playable. Fast-paced games may feel a little delayed.' };
  return { level: 'great', text: 'Great for cloud gaming.' };
}
// The probe targets are exactly the library sites' own hosts (nothing else is ever contacted).
const probeUrl = (g) => { const u = safeUrl(g && g.url); return u ? new URL(u).origin + '/favicon.ico' : null; };

module.exports = { BUILTIN, MAX_GAMES, safeUrl, makeGame, normalizeLibrary, matchGame, addSession, fmtDuration, frameStats, smoothnessGrade, netStats, netVerdict, probeUrl };
