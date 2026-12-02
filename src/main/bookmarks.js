// Bookmarks manager logic. Pure functions (no Electron), so they are unit tested.
// Import/export uses the Netscape bookmark HTML format that Chrome, Firefox, Edge and Safari all read and write.
// Written for Xer; no third-party code.
const MAX = 5000;
const isWeb = (u) => typeof u === 'string' && /^https?:\/\//i.test(u) && u.length <= 2048;

// Keep only well-formed http(s) bookmarks, drop duplicate URLs (first wins), cap the count.
function sanitize(list) {
  const seen = new Set(), out = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || !isWeb(b.url) || seen.has(b.url)) continue;
    seen.add(b.url);
    out.push({ url: b.url, title: typeof b.title === 'string' ? b.title.slice(0, 300) : '' });
    if (out.length >= MAX) break;
  }
  return out;
}
function rename(list, url, title) {
  const b = list.find(x => x.url === url); if (!b || typeof title !== 'string') return false;
  b.title = title.trim().slice(0, 300); return true;
}
function remove(list, url) { const i = list.findIndex(x => x.url === url); if (i < 0) return false; list.splice(i, 1); return true; }
// Case-insensitive match on title or URL. An empty query returns everything.
function search(list, q) {
  q = String(q == null ? '' : q).trim().toLowerCase(); if (!q) return list.slice();
  return list.filter(b => (b.title || '').toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&amp;/g, '&');

function toHtml(list, now = Date.now()) {
  const t = Math.floor(now / 1000);
  const rows = sanitize(list).map(b => `    <DT><A HREF="${esc(b.url)}" ADD_DATE="${t}">${esc(b.title || b.url)}</A>`).join('\n');
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${rows}\n</DL><p>\n`;
}

// Reads <A HREF="...">title</A> entries from any browser's export. Only http(s) links are kept; titles are stripped of tags.
function parseHtml(html) {
  const out = []; if (typeof html !== 'string') return out;
  const re = /<a\s[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(html.slice(0, 20 * 1024 * 1024)))) {
    const url = unesc((m[1] != null ? m[1] : m[2]).trim());
    const title = unesc(m[3].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
    if (isWeb(url)) out.push({ url, title: title === url ? '' : title });
  }
  return sanitize(out);
}
// Adds imported entries that are not already present. Returns how many were new.
function merge(list, incoming) {
  const have = new Set(list.map(b => b.url)); let added = 0;
  for (const b of sanitize(incoming)) { if (have.has(b.url) || list.length >= MAX) continue; list.push(b); have.add(b.url); added++; }
  return added;
}
module.exports = { sanitize, rename, remove, search, toHtml, parseHtml, merge, isWeb, MAX };
