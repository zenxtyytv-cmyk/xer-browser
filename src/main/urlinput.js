// Turns whatever is typed in the address bar into a URL to load (or a search). Pure, so it can be unit tested.
const SEARCH = 'https://duckduckgo.com/?q=';
const LOCAL = /^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d{1,5})?([/?#].*)?$/i;
const HOSTLIKE = /^([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?([/?#]\S*)?$/i; // real-looking domain with a TLD
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?([/?#]\S*)?$/;

// True only when the URL's real host (parsed, not pattern-matched) is this machine.
// `http://localhost.evil.com`, `http://127.evil.com` and `http://localhost@evil.com` are NOT local.
function isLocalHttp(u) {
  let h; try { const p = new URL(u); if (p.protocol !== 'http:') return false; h = p.hostname.toLowerCase(); } catch { return false; }
  return h === 'localhost' || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h) && h.split('.').every(n => Number(n) <= 255);
}

function normalize(input) {
  input = String(input == null ? '' : input).trim();
  if (!input) return null; // nothing typed: do nothing instead of searching for ""
  if (/^about:blank$/i.test(input)) return 'about:blank';
  // Schemes that run code or hide content are never navigated to from the address bar. They become a plain search.
  if (/^(javascript|vbscript|data|blob):/i.test(input)) return SEARCH + encodeURIComponent(input);
  if (/^http:\/\//i.test(input)) return isLocalHttp(input) ? input : input.replace(/^http:/i, 'https:');
  if (/^(https|file|ftp):/i.test(input) && !/\s/.test(input)) return input;
  if (/\s/.test(input)) return SEARCH + encodeURIComponent(input); // spaces mean a search, not a URL
  if (LOCAL.test(input)) return 'http://' + input;               // local dev servers rarely have TLS
  if (HOSTLIKE.test(input) || IPV4.test(input)) return 'https://' + input;
  return SEARCH + encodeURIComponent(input);
}

// For navigations that bypass the address bar (server redirects, link clicks, Claude page actions):
// returns the https URL to use instead, or null when the URL needs no upgrade.
function upgradeTarget(u) {
  let p; try { p = new URL(String(u)); } catch { return null; }
  if (p.protocol !== 'http:' || isLocalHttp(u)) return null;
  p.protocol = 'https:';
  return p.href;
}

module.exports = { normalize, isLocalHttp, upgradeTarget, SEARCH };
