// Live per-site zoom test against the REAL app: Ctrl+/- zoom is remembered per site, re-applied after navigating
// away and back, shown in Settings, resettable, clamped to Chromium's range, and survives a restart.
const { spawn } = require('child_process'); const fs = require('fs'), path = require('path'), http = require('http');
const WebSocket = require('ws'); const { waitReady, freshProfile, sleep, get } = require('./helpers');
const evalIn = (u, expr) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
const prof = freshProfile();
const killp = (p) => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} };
const launch = (port) => spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true });
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>z</title><body>zoom test ' + q.url + '</body>'); });
const dpr = async (port, match) => { const t = await get(`http://127.0.0.1:${port}/json`); const pg = t.find(x => x.url.includes(match)); return pg ? evalIn(pg.webSocketDebuggerUrl, 'window.devicePixelRatio') : null; };
// Chromium's own zoom, read from the renderer: width of a 100px box scaled by zoom is not exposed, so use the saved file + devicePixelRatio ratio.
const readSaved = () => { try { return JSON.parse(fs.readFileSync(path.join(prof, 'zoom.json'), 'utf8')); } catch { return null; } };
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const A = `http://127.0.0.1:${port}/a`, B = `http://localhost:${port}/b`;   // two different hosts
  let p = launch(9381);
  try {
    let t = await waitReady(9381); let W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    check('zoom pill exists in the toolbar and starts hidden', (await evalIn(W, '(()=>{const e=document.getElementById("zoomPill");return !!e && e.hidden})()')) === true);
    await evalIn(W, `window.xer.go(${JSON.stringify(A)})`); await sleep(1800);
    const base = await dpr(9381, '/a');
    await evalIn(W, 'window.xer.zoom(0.5)'); await sleep(300); await evalIn(W, 'window.xer.zoom(0.5)'); await sleep(500);
    const zoomed = await dpr(9381, '/a');
    check('zooming in changes the page scale', base > 0 && zoomed > base);
    check('pill shows the new level', (await evalIn(W, 'document.getElementById("zoomPill").hidden===false && document.getElementById("zoomPill").textContent')) === '120%');
    await sleep(2200);
    check('level saved for the host', readSaved() && readSaved()['127.0.0.1'] === 1);
    // go to another host: it must be at 100%
    await evalIn(W, `window.xer.go(${JSON.stringify(B)})`); await sleep(1800);
    check('another site is NOT zoomed', (await dpr(9381, 'localhost:' + port)) === base);
    // and come back: zoom re-applied
    await evalIn(W, `window.xer.go(${JSON.stringify(A)})`); await sleep(1800);
    check('zoom is re-applied when you come back', (await dpr(9381, '/a')) === zoomed);
    // clamping: hammer zoom-in
    for (let i = 0; i < 30; i++) await evalIn(W, 'window.xer.zoom(0.5)');
    await sleep(2200);
    check('zoom is clamped to the maximum (used to be unbounded)', readSaved()['127.0.0.1'] === 5);
    const pctMax = await evalIn(W, 'window.xer.zoom(0.5)');
    check('zoom IPC returns the clamped percent', pctMax === 249);
    // Settings lists it and can reset it
    await evalIn(W, 'window.xer.newTab("file://" + ' + JSON.stringify(path.resolve(__dirname, '../src/renderer/settings.html')) + ')'); await sleep(2500);
    t = await get('http://127.0.0.1:9381/json'); const S = t.find(x => x.url.includes('settings.html')).webSocketDebuggerUrl;
    check('internal zoom API exposed to settings', (await evalIn(S, '["list","forget","reset"].every(k=>typeof window.xerInternal.zoom[k]==="function")')) === true);
    const rows = JSON.parse(await evalIn(S, 'JSON.stringify([...document.querySelectorAll("#zm_list .px")].map(d=>d.textContent.replace(/\\s+/g," ").trim()))'));
    check('Settings lists the site with its percent', rows.length === 1 && /127\.0\.0\.1/.test(rows[0]) && /249%/.test(rows[0]));
    t = await get('http://127.0.0.1:9381/json'); const webTab = t.find(x => x.url.startsWith('http://127.0.0.1:' + port));
    check('a normal web page cannot see the internal zoom API', webTab && (await evalIn(webTab.webSocketDebuggerUrl, 'typeof window.xerInternal')) === 'undefined');
    killp(p); await sleep(1500);
    // restart: persisted
    p = launch(9382); t = await waitReady(9382); W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl; await sleep(1500);
    check('saved zoom survives a restart', readSaved() && readSaved()['127.0.0.1'] === 5);
    await evalIn(W, `window.xer.go(${JSON.stringify(A)})`); await sleep(2000);
    check('and is applied on the first visit after restart', (await dpr(9382, '/a')) > base);
    await evalIn(W, 'window.xer.newTab("file://" + ' + JSON.stringify(path.resolve(__dirname, '../src/renderer/settings.html')) + ')'); await sleep(2500);
    t = await get('http://127.0.0.1:9382/json'); const S2 = t.find(x => x.url.includes('settings.html')).webSocketDebuggerUrl;
    await evalIn(S2, 'document.querySelector("#zm_list .zm_forget").click()'); await sleep(800);
    check('Reset to 100% removes the row and the saved level', (await evalIn(S2, 'document.querySelectorAll("#zm_list .px").length')) === 0 && !('127.0.0.1' in (readSaved() || {})));
    check('resetting also un-zooms the open tab', (await dpr(9382, '/a')) === base);
  } catch (e) { console.log('FAIL test crashed: ' + e.message); ok = false; }
  killp(p); srv.close(); process.exit(ok ? 0 : 1);
})();
