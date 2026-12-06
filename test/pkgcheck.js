// Boots a given app directory (e.g. the packaged resources/app) and checks the wallpaper really loaded.
const { spawn } = require('child_process'); const WebSocket = require('ws');
const { waitReady, freshProfile, sleep, get } = require('./helpers');
const ev = (u, e) => new Promise((res, rej) => { const ws = new WebSocket(u); ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } }))); ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value); } }); ws.on('error', rej); });
(async () => {
  const dir = process.argv[2]; let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
  const p = spawn('npx', ['electron', dir, '--no-sandbox', '--disable-gpu', `--user-data-dir=${freshProfile()}`, '--remote-debugging-port=9395'], { stdio: 'ignore', detached: true });
  try {
    const t = await waitReady(9395); const nt = t.find(x => x.url.includes('newtab.html')); await sleep(2000);
    check('new tab page opened', !!nt);
    check('wallpaper image really loads (' + await ev(nt.webSocketDebuggerUrl, 'new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + "x" + i.naturalHeight); i.onerror = () => r("FAILED"); i.src = "assets/wallpaper.jpg"; })') + ')',
      /^\d+x\d+$/.test(await ev(nt.webSocketDebuggerUrl, 'new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + "x" + i.naturalHeight); i.onerror = () => r("FAILED"); i.src = "assets/wallpaper.jpg"; })')));
    check('dock rendered with 9 icons', (await ev(nt.webSocketDebuggerUrl, 'document.querySelectorAll("#dock .dk").length')) === 9);
    check('Games widget renders from the packaged app', (await ev(nt.webSocketDebuggerUrl, 'document.querySelectorAll(".gameswidget .grow").length')) === 5);
    const st = (await get('http://127.0.0.1:9395/json')).find(x => x.url.includes('index.html'));
    check('main window exposes no internal APIs to pages', (await ev(st.webSocketDebuggerUrl, 'typeof window.xer.hub + "|" + typeof window.xer.games')) === 'undefined|undefined');
    check('aurora css applied (glass cards)', /blur/.test(await ev(nt.webSocketDebuggerUrl, 'getComputedStyle(document.querySelector(".w")).backdropFilter')));
    // Settings (where the gamepad tester lives) must load its scripts from the packaged files too
    await ev(st.webSocketDebuggerUrl, 'window.xer.openSettings()'); await sleep(3500);
    const sp = (await get('http://127.0.0.1:9395/json')).find(x => x.url.includes('settings.html'));
    check('packaged Settings has the gamepad tester and its script loaded', !!sp && (await ev(sp.webSocketDebuggerUrl, '!!document.querySelector("#padsec") && typeof window.XerGamepad.driftReport')) === 'function');
  } catch (e) { check('error ' + e.message, false); }
  try { process.kill(-p.pid, 'SIGTERM'); } catch {} await sleep(800); console.log(ok ? 'PKG OK' : 'PKG FAILED'); process.exit(ok ? 0 : 1);
})();
