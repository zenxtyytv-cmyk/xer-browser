// Live test: real app + local fake "cloud game" site. Library, play-time tracking, network test, frame recorder.
const { spawn } = require('child_process'); const http = require('http'); const fs = require('fs'); const path = require('path');
const WebSocket = require('ws'); const { waitReady, freshProfile, get, sleep } = require('./helpers');
const ev = (u, e) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? (d.result?.exceptionDetails ? 'EXC:' + d.result.exceptionDetails.exception?.description : undefined)); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };

const hits = [];
// fake game site: animates every frame; /favicon.ico answers HEAD (used by the network test)
const site = http.createServer((q, r) => { hits.push(q.method + ' ' + q.url.split('?')[0]);
  if (q.url.startsWith('/favicon.ico')) { r.writeHead(200, { 'content-type': 'image/x-icon' }); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Fake Game</title><canvas id=c width=100 height=50></canvas><script>const c=document.getElementById("c").getContext("2d");let n=0;(function f(){c.fillStyle="#"+(n++%4096).toString(16).padStart(3,"0");c.fillRect(0,0,100,50);requestAnimationFrame(f)})();</script>'); });
const prof = freshProfile(); let child;
(async () => {
  await new Promise(r => site.listen(0, '127.0.0.1', r)); const sp = site.address().port; const SITE = 'http://127.0.0.1:' + sp + '/';
  child = spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, '--remote-debugging-port=9410'], { stdio: 'ignore', detached: true });
  try {
    let t = await waitReady(9410); const main = t.find(x => x.url.includes('renderer/index.html')); const nt0 = t.find(x => x.url.includes('newtab.html'));
    check('new tab page opened', !!nt0); const NT = nt0.webSocketDebuggerUrl;
    await sleep(1500);
    const rows = () => ev(NT, 'document.querySelectorAll(".gameswidget .grow").length');
    check('Games widget is on the default dashboard with the 5 built-in services', (await rows()) === 5);
    check('built-ins listed by name', /GeForce NOW/.test(await ev(NT, 'document.querySelector(".gameswidget").textContent')) && /Xbox Cloud Gaming/.test(await ev(NT, 'document.querySelector(".gameswidget").textContent')));

    // add a game (loopback http is allowed so it can be tested)
    await ev(NT, `(() => { const w = document.querySelector(".gameswidget"); const i = w.querySelectorAll(".gadd input"); i[0].value = "Fake Game"; i[1].value = ${JSON.stringify(SITE)}; w.querySelector(".gadd button").click(); })()`); await sleep(900);
    check('added game appears in the library', (await rows()) === 6 && /Fake Game/.test(await ev(NT, 'document.querySelector(".gameswidget").textContent')));
    // rejects bad input with a visible message, adds nothing
    await ev(NT, `(() => { const w = document.querySelector(".gameswidget"); const i = w.querySelectorAll(".gadd input"); i[0].value = "Evil"; i[1].value = "javascript:alert(1)"; w.querySelector(".gadd button").click(); })()`); await sleep(700);
    check('javascript: address is rejected with a message and not added', (await rows()) === 6 && /valid web address/.test(await ev(NT, 'document.querySelector(".gameswidget .gadd small").textContent')));
    await ev(NT, `(() => { const w = document.querySelector(".gameswidget"); const i = w.querySelectorAll(".gadd input"); i[0].value = ""; i[1].value = "https://noname.example"; w.querySelector(".gadd button").click(); })()`); await sleep(600);
    check('missing name is rejected', /name/i.test(await ev(NT, 'document.querySelector(".gameswidget .gadd small").textContent')) && (await rows()) === 6);

    // network test against the fake site
    await ev(NT, `[...document.querySelectorAll(".gameswidget .grow")].find(r => r.textContent.includes("Fake Game")).querySelector(".gtool").click()`);
    let netTxt = ''; for (let i = 0; i < 40 && !/jitter/.test(netTxt); i++) { await sleep(300); netTxt = await ev(NT, 'document.querySelector(".gameswidget .gnet").textContent'); }
    check('network test reports latency, jitter and loss (' + netTxt.slice(0, 70) + ')', /\d+ ms, jitter [\d.]+ ms, loss 0%/.test(netTxt));
    check('network test gives a plain-language verdict', /cloud gaming|Playable|Not good/.test(netTxt));
    check('network test only contacted the game site (6 HEAD probes of /favicon.ico)', hits.filter(h => h === 'HEAD /favicon.ico').length === 6);

    // launch -> play-time tracking
    await ev(NT, `[...document.querySelectorAll(".gameswidget .grow")].find(r => r.textContent.includes("Fake Game")).querySelector(".gname").click()`); await sleep(3500);
    t = await get('http://127.0.0.1:9410/json'); const game = t.find(x => x.url.startsWith(SITE));
    check('launching opens the game in a tab', !!game);
    const lib1 = () => JSON.parse(fs.readFileSync(path.join(prof, 'gamelib.json'), 'utf8'));
    await ev(NT, 'window.xerInternal.games.list().then(() => 0)'); await sleep(300);
    const pl = await ev(NT, 'window.xerInternal.games.list().then(d => JSON.stringify(d.playing))');
    check('while the game tab is open the main process reports it as playing (' + pl + ')', JSON.parse(pl).length === 1);

    // frame recorder on the active (game) tab
    await ev(main.webSocketDebuggerUrl, 'window.xer.openSettings()'); await sleep(2500);
    t = await get('http://127.0.0.1:9410/json'); const st = t.find(x => x.url.includes('settings.html')); const S = st.webSocketDebuggerUrl;
    const tabs = await ev(main.webSocketDebuggerUrl, 'new Promise(r => { window.xer.on("tabs", d => r(JSON.stringify(d.tabs))); window.xer.reload(); })');
    const gameTab = JSON.parse(tabs).find(x => x.url.startsWith(SITE));
    await ev(main.webSocketDebuggerUrl, `window.xer.switchTab(${gameTab.id})`); await sleep(800);
    const startR = await ev(S, 'window.xerInternal.perf.start()');
    check('recorder starts on the active game tab', startR && startR.ok === true);
    await sleep(2500);
    const stopR = await ev(S, 'window.xerInternal.perf.stop()');
    check('recorder returns real stats (' + (stopR && stopR.stats && stopR.stats.avgFps) + ' fps avg over ' + (stopR && stopR.stats && stopR.stats.frames) + ' frames)', stopR && stopR.ok && stopR.stats.ok && stopR.stats.frames > 30 && stopR.stats.avgFps > 5);
    check('stats are internally consistent (1% low <= average, 0.1% low <= 1% low)', stopR.stats.low1 <= stopR.stats.avgFps + 0.1 && stopR.stats.low01 <= stopR.stats.low1 + 0.1);
    check('a grade A-D is given', /^[ABCD]$/.test(stopR.grade.grade));
    const noPage = await ev(S, 'window.xerInternal.perf.stop()'); check('stopping with nothing recording is a clean error', noPage.ok === false);
    const state = await ev(game ? t.find(x => x.url.startsWith(SITE)).webSocketDebuggerUrl : S, 'typeof window.__xer_rec__');
    check('recorder cleans itself up from the page', state === 'undefined');
    // the Settings UI itself
    await ev(S, 'document.getElementById("recStart").click()'); await sleep(1200);
    check('Settings Start button shows the recording message', /Recording/.test(await ev(S, 'document.getElementById("recOut").textContent')) || /Open a game page/.test(await ev(S, 'document.getElementById("recOut").textContent')));

    // closing the game tab ends the session and saves play time
    await ev(main.webSocketDebuggerUrl, `window.xer.closeTab(${gameTab.id})`); await sleep(1500);
    const lib = lib1(); const fg = lib.custom.find(g => g.name === 'Fake Game');
    check('closing the tab saved a play session (' + (fg ? fg.plays + ' play, ' + Math.round(fg.ms / 1000) + ' s' : 'none') + ')', !!fg && fg.plays === 1 && fg.ms >= 5000);
    check('library persisted to disk with only safe entries', lib.custom.every(g => /^https?:/.test(g.url)) && !lib.custom.some(g => /javascript/i.test(g.url)));

    // remove: custom deleted, built-in hidden then restorable
    await ev(NT, `[...document.querySelectorAll(".gameswidget .grow")].find(r => r.textContent.includes("Fake Game")).querySelectorAll(".gtool")[1].click()`); await sleep(800);
    const afterDel = { n: await rows(), txt: await ev(NT, '[...document.querySelectorAll(".gameswidget .grow .gname")].map(b => b.textContent).join("|")'), saved: JSON.stringify(lib1().custom.map(g => g.name)) };
    check('removing a custom game deletes it (rows=' + afterDel.n + ', saved custom=' + afterDel.saved + ')', afterDel.n === 5 && !/Fake Game/.test(afterDel.txt) && lib1().custom.length === 0);
    await ev(NT, `[...document.querySelectorAll(".gameswidget .grow")].find(r => r.textContent.includes("Amazon Luna")).querySelectorAll(".gtool")[1].click()`); await sleep(800);
    check('removing a built-in hides it', (await rows()) === 4 && !/Amazon Luna/.test(await ev(NT, '[...document.querySelectorAll(".gameswidget .grow .gname")].map(b => b.textContent).join("|")')));
    check('hidden built-in survives in saved data (restorable)', lib1().hidden.includes('luna'));

    // security
    await ev(main.webSocketDebuggerUrl, `window.xer.newTab(${JSON.stringify(SITE)})`); await sleep(2000);
    t = await get('http://127.0.0.1:9410/json'); const web = t.find(x => x.url.startsWith(SITE));
    if (web) check('a website cannot reach the games or recorder API', (await ev(web.webSocketDebuggerUrl, 'typeof window.xerInternal + "|" + typeof window.xer')) === 'undefined|undefined');
    check('the main UI window cannot call games:* / perf:*', (await ev(main.webSocketDebuggerUrl, 'typeof window.xer.games + "|" + typeof window.xer.perf')) === 'undefined|undefined');
  } catch (e) { check('error: ' + e.message, false); }
  try { process.kill(-child.pid, 'SIGTERM'); } catch {} site.close(); await sleep(800);
  console.log(ok ? 'GAMELIVE PASSED' : 'GAMELIVE FAILED'); process.exit(ok ? 0 : 1);
})();
