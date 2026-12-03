// Live test: a server redirect to a plain-http, non-local site must be upgraded to https (it used to slip past will-navigate).
// The target host never resolves, so we only look at which scheme the tab tried: the error page names the URL it could not reach.
const { spawn } = require('child_process'); const http = require('http');
const WebSocket = require('ws'); const { waitReady, freshProfile, sleep, get } = require('./helpers');
const evalIn = (u, expr) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
const killp = (p) => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} };
(async () => {
  const site = http.createServer((q, r) => {
    if (q.url === '/redir') { r.writeHead(302, { location: 'http://plain-target.invalid/landing' }); return r.end(); }
    r.setHeader('content-type', 'text/html'); r.end('<html><title>Home</title><body>ok</body></html>');
  }).listen(9681);
  const p = spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${freshProfile()}`, '--remote-debugging-port=9381'], { stdio: 'ignore', detached: true });
  try {
    const t = await waitReady(9381); const W = t.find(x => x.url.includes('renderer/index.html')).webSocketDebuggerUrl;
    await evalIn(W, 'window.xer.newTab("http://127.0.0.1:9681/redir")'); await sleep(5000);
    const tabs = await get('http://127.0.0.1:9381/json');
    const page = tabs.find(x => x.type === 'page' && !x.url.includes('renderer/') && !x.url.includes('newtab'));
    const body = page ? await evalIn(page.webSocketDebuggerUrl, 'document.body ? document.body.innerText : ""') : '';
    check('redirect target page was attempted', /plain-target\.invalid/.test(body));
    check('the redirect was upgraded to https', /https:\/\/plain-target\.invalid/.test(body) && !/http:\/\/plain-target\.invalid/.test(body));
    // ordinary loopback http still works
    await evalIn(W, 'window.xer.newTab("http://127.0.0.1:9681/")'); await sleep(2500);
    const t2 = await get('http://127.0.0.1:9381/json');
    check('plain http to loopback is still allowed', t2.some(x => x.url === 'http://127.0.0.1:9681/'));
  } catch (e) { console.log('FAIL exception ' + e.message); ok = false; }
  killp(p); site.close(); await sleep(500);
  console.log(ok ? '\nALL PASSED' : '\nSOME FAILED'); process.exit(ok ? 0 : 1);
})();
