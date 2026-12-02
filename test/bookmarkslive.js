// Live bookmarks-manager test against the REAL app: add, search, rename, delete, export, import, panel UI, persistence.
const { spawn } = require('child_process'); const http = require('http'); const fs = require('fs'), os = require('os'), path = require('path');
const WebSocket = require('ws'); const { waitReady, freshProfile, sleep } = require('./helpers');
const evalIn = (u, expr) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
const prof = freshProfile(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xer-bm-'));
const killp = (p) => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} };
const launch = (port) => spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true, env: { ...process.env, XER_TEST_BM_DIR: dir } });
(async () => {
  const site = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<html><title>Cats Page</title><body>meow</body></html>'); }).listen(9671);
  let p = launch(9365);
  try {
    let t = await waitReady(9365); let W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    check('app exposes the manager API', (await evalIn(W, '["searchBookmarks","renameBookmark","removeBookmark","exportBookmarks","importBookmarks"].every(k=>typeof window.xer[k]==="function")')) === true);
    check('Bookmarks toolbar button exists', (await evalIn(W, '!!document.getElementById("bmBtn")')) === true);
    // the new-tab page cannot be bookmarked
    check('internal pages are not bookmarkable', (await evalIn(W, 'window.xer.toggleBookmark()')) === false);
    await evalIn(W, 'window.xer.newTab("http://127.0.0.1:9671/cats")'); await sleep(3000);
    check('bookmarking a web page works', (await evalIn(W, 'window.xer.toggleBookmark()')) === true);
    let list = await evalIn(W, 'window.xer.bookmarks()');
    check('bookmark saved with title', list.length === 1 && list[0].title === 'Cats Page' && list[0].url === 'http://127.0.0.1:9671/cats');

    // open the panel through the real UI
    await evalIn(W, 'document.getElementById("bmBtn").click()'); await sleep(500);
    check('panel opens as Bookmarks with search + import/export', (await evalIn(W, '(()=>{const g=id=>document.getElementById(id);return !g("panel").hidden&&g("panelTitle").textContent==="Bookmarks"&&g("panelSearch").style.display!=="none"&&g("bmImport").style.display!=="none"&&g("bmExport").style.display!=="none"&&g("panelClear").style.display==="none"})()')) === true);
    check('panel lists the bookmark', (await evalIn(W, 'document.querySelectorAll("#panelBody .item").length')) === 1);
    // search through the UI
    await evalIn(W, '(()=>{const s=document.getElementById("panelSearch");s.value="zzz";s.dispatchEvent(new Event("input"))})()'); await sleep(400);
    check('search with no match shows a message', /No bookmarks match/.test(await evalIn(W, 'document.getElementById("panelBody").textContent')));
    await evalIn(W, '(()=>{const s=document.getElementById("panelSearch");s.value="cats";s.dispatchEvent(new Event("input"))})()'); await sleep(400);
    check('search matches by title', (await evalIn(W, 'document.querySelectorAll("#panelBody .item").length')) === 1);

    // rename via the UI (Rename button, type, Enter)
    await evalIn(W, 'document.querySelector("#panelBody .item button").click()'); await sleep(200);
    await evalIn(W, '(()=>{const i=document.querySelector("#panelBody .item input");i.value="My cats";i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}))})()'); await sleep(500);
    list = await evalIn(W, 'window.xer.bookmarks()');
    check('rename via the UI is saved', list[0].title === 'My cats');

    // export
    const ex = await evalIn(W, 'window.xer.exportBookmarks()');
    check('export reports success', ex && ex.ok === true && ex.count === 1);
    const html = fs.existsSync(path.join(dir, 'bookmarks.html')) ? fs.readFileSync(path.join(dir, 'bookmarks.html'), 'utf8') : '';
    check('exported file is a real bookmarks file with the entry', html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>') && html.includes('HREF="http://127.0.0.1:9671/cats"') && html.includes('>My cats</A>'));

    // import a Chrome-style file: 2 new, 1 duplicate, 2 unsafe
    fs.writeFileSync(path.join(dir, 'import.html'), '<DL><DT><A HREF="https://one.example/">One</A><DT><A HREF="http://127.0.0.1:9671/cats">Dup</A><DT><A HREF="https://two.example/">Two</A><DT><A HREF="javascript:alert(1)">x</A><DT><A HREF="file:///etc/passwd">y</A></DL>');
    const im = await evalIn(W, 'window.xer.importBookmarks()');
    check('import adds only new web bookmarks', im && im.ok && im.found === 3 && im.added === 2);
    list = await evalIn(W, 'window.xer.bookmarks()');
    check('list now has 3, my renamed title kept, nothing unsafe', list.length === 3 && list.find(b => b.url.endsWith('/cats')).title === 'My cats' && list.every(b => /^https?:/.test(b.url)));
    fs.writeFileSync(path.join(dir, 'import.html'), 'not a bookmarks file');
    const bad = await evalIn(W, 'window.xer.importBookmarks()');
    check('a file with no bookmarks is reported, not silently accepted', bad && bad.ok === false && /No web bookmarks/.test(bad.error));

    // delete via UI
    await evalIn(W, '(()=>{const s=document.getElementById("panelSearch");s.value="";s.dispatchEvent(new Event("input"))})()'); await sleep(400);
    check('panel shows 3 items', (await evalIn(W, 'document.querySelectorAll("#panelBody .item").length')) === 3);
    await evalIn(W, '[...document.querySelectorAll("#panelBody .item button")].filter(b=>b.textContent==="Delete")[0].click()'); await sleep(500);
    check('delete via the UI removes one', (await evalIn(W, 'window.xer.bookmarks().then(b=>b.length)')) === 2);

    // persistence across restart, and the file on disk was sanitized
    killp(p); await sleep(1500);
    p = launch(9366); t = await waitReady(9366); W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    check('bookmarks persist across a restart', (await evalIn(W, 'window.xer.bookmarks().then(b=>b.length)')) === 2);
    check('removeBookmark of an unknown URL is a no-op', (await evalIn(W, 'window.xer.removeBookmark("https://never.example/")')) === false);

    // HTTPS upgrade: a lookalike "localhost" host must NOT stay on plain http
    await evalIn(W, 'window.xer.go("http://localhost.invalid/")'); await sleep(2500);
    const urls = await evalIn(W, 'window.xer.history().then(h=>h.map(x=>x.url))');
    const tabUrl = await new Promise(res => { require('http').get('http://127.0.0.1:9366/json', r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d).map(x => x.url))); }); });
    check('http://localhost.invalid is never loaded over plain http', !tabUrl.some(u => u.startsWith('http://localhost.invalid')) && !urls.some(u => u.startsWith('http://localhost.invalid')));
  } catch (e) { console.log('FAIL exception: ' + e.message); ok = false; }
  killp(p); site.close(); setTimeout(() => process.exit(ok ? 0 : 1), 500);
})();
