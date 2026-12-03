// Live site-permissions-manager test against the REAL app: seeded decisions show in Settings, can be flipped, forgotten, reset, and persist.
const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const WebSocket = require('ws'); const { waitReady, freshProfile, sleep, get } = require('./helpers');
const evalIn = (u, expr) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
const prof = freshProfile();
// Seed remembered decisions (plus junk that must be ignored on load).
fs.writeFileSync(path.join(prof, 'perms.json'), JSON.stringify({ 'video.example|media': true, 'maps.example|geolocation': false, 'news.example|notifications': false, 'junk': true, 'bad.example|media': 'yes' }));
const killp = (p) => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} };
const launch = (port) => spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true });
const settingsWs = async (port, W) => {
  await evalIn(W, 'window.xer.newTab("file://" + ' + JSON.stringify(path.resolve(__dirname, '../src/renderer/settings.html')) + ')'); await sleep(2500);
  const t = await get(`http://127.0.0.1:${port}/json`); return t.find(x => x.url.includes('settings.html')).webSocketDebuggerUrl;
};
const rowsText = (S) => evalIn(S, 'JSON.stringify([...document.querySelectorAll("#pm_list .px")].map(d=>d.textContent.replace(/\\s+/g," ").trim()))').then(JSON.parse);
(async () => {
  let p = launch(9371);
  try {
    let t = await waitReady(9371); let W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    let S = await settingsWs(9371, W);
    check('settings page has the Site permissions section', (await evalIn(S, '!!document.getElementById("pm_list") && !!document.getElementById("pm_reset")')) === true);
    check('internal API exposed to the settings page', (await evalIn(S, '["list","set","forget","forgetSite","reset"].every(k=>typeof window.xerInternal.perms[k]==="function")')) === true);
    let rows = await rowsText(S);
    check('3 valid decisions listed, junk ignored', rows.length === 3);
    check('rows show site, permission and state', rows.some(r => /maps\.example/.test(r) && /Location/.test(r) && /Blocked/.test(r)) && rows.some(r => /video\.example/.test(r) && /Camera and microphone/.test(r) && /Allowed/.test(r)));
    // search through the UI
    await evalIn(S, '(()=>{const q=document.getElementById("pm_q");q.value="maps";q.dispatchEvent(new Event("input"))})()'); await sleep(500);
    check('search narrows the list', (await rowsText(S)).length === 1);
    await evalIn(S, '(()=>{const q=document.getElementById("pm_q");q.value="";q.dispatchEvent(new Event("input"))})()'); await sleep(500);
    // flip maps from Blocked to Allowed via the real button
    await evalIn(S, '[...document.querySelectorAll("#pm_list .px")].find(d=>/maps\\.example/.test(d.textContent)).querySelector(".pm_flip").click()'); await sleep(700);
    rows = await rowsText(S);
    check('Allow button flips a blocked site to allowed', rows.some(r => /maps\.example/.test(r) && /Allowed/.test(r)));
    // forget news
    await evalIn(S, '[...document.querySelectorAll("#pm_list .px")].find(d=>/news\\.example/.test(d.textContent)).querySelector(".pm_forget").click()'); await sleep(700);
    rows = await rowsText(S);
    check('Forget removes just that entry', rows.length === 2 && !rows.some(r => /news\.example/.test(r)));
    await sleep(300);
    const disk = JSON.parse(fs.readFileSync(path.join(prof, 'perms.json'), 'utf8'));
    check('changes are saved to disk', disk['maps.example|geolocation'] === true && !('news.example|notifications' in disk) && disk['video.example|media'] === true);
    // web pages must not reach the permissions API
    await evalIn(W, 'window.xer.newTab("about:blank")'); await sleep(800);
    check('the main chrome window does not expose the internal perms API', (await evalIn(W, 'typeof window.xerInternal')) === 'undefined');
    killp(p); await sleep(1500);
    // restart: persisted
    p = launch(9372);
    t = await waitReady(9372); W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    S = await settingsWs(9372, W);
    rows = await rowsText(S);
    check('decisions survive a restart', rows.length === 2 && rows.some(r => /maps\.example/.test(r) && /Allowed/.test(r)));
    // reset all
    await evalIn(S, 'document.getElementById("pm_reset").click()'); await sleep(800);
    check('Forget all empties the list with a friendly message', (await rowsText(S)).length === 0 && /No saved site permissions/.test(await evalIn(S, 'document.getElementById("pm_list").textContent')));
    await sleep(300);
    check('reset is saved to disk', Object.keys(JSON.parse(fs.readFileSync(path.join(prof, 'perms.json'), 'utf8'))).length === 0);
  } catch (e) { console.log('FAIL exception ' + e.message); ok = false; }
  killp(p); await sleep(500);
  console.log(ok ? '\nALL PASSED' : '\nSOME FAILED'); process.exit(ok ? 0 : 1);
})();
