// Live test: real app, real Settings page, with a fake controller injected through navigator.getGamepads.
const { spawn } = require('child_process'); const WebSocket = require('ws'); const { waitReady, freshProfile, get, sleep } = require('./helpers');
const ev = (u, e) => new Promise((res) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? (d.result?.exceptionDetails ? 'EXC:' + d.result.exceptionDetails.exception?.description : undefined)); } }); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };
const prof = freshProfile(); let child;
(async () => {
  child = spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, '--remote-debugging-port=9420'], { stdio: 'ignore', detached: true });
  try {
    let t = await waitReady(9420); const main = t.find(x => x.url.includes('renderer/index.html'));
    await ev(main.webSocketDebuggerUrl, 'window.xer.openSettings()'); await sleep(3500);
    t = await get('http://127.0.0.1:9420/json'); const st = t.find(x => x.url.includes('settings.html'));
    check('settings page opened', !!st); const S = st.webSocketDebuggerUrl;
    const txt = (sel) => ev(S, `(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
    const vis = (sel) => ev(S, `!document.querySelector(${JSON.stringify(sel)}).hidden`);

    await ev(S, 'window.__errs = []; window.addEventListener("error", e => window.__errs.push(String(e.message))); window.addEventListener("unhandledrejection", e => window.__errs.push(String(e.reason))); true');
    check('error listener installed (so the final no-errors check can really fail)', (await ev(S, 'Array.isArray(window.__errs)')) === true);
    check('gamepad logic loaded in the page', (await ev(S, 'typeof window.XerGamepad.driftReport')) === 'function');
    check('tester section exists', (await ev(S, '!!document.querySelector("#padsec")')) === true);
    check('with no controller: hint shown, tester hidden', (await vis('#padnone')) === true && (await vis('#padwrap')) === false);

    // plug in a fake controller: 17 buttons, 4 axes, hostile name
    await ev(S, `window.__pad = { index: 0, id: 'Evil <img src=x onerror=alert(1)> Pad', mapping: 'standard', connected: true,
      axes: [0,0,0,0], buttons: Array.from({length:17}, () => ({ pressed:false, value:0 })) };
      navigator.getGamepads = () => [window.__pad, null, null, null]; window.dispatchEvent(new Event('gamepadconnected')); true`);
    await sleep(700);
    check('tester appears and hint hides once a controller is present', (await vis('#padwrap')) === true && (await vis('#padnone')) === false);
    const name = await txt('#padpick');
    check('controller listed by name (' + name.slice(0, 40) + ')', /Evil/.test(name) && /Pad/.test(name));
    check('hostile name rendered as text, no element injected', (await ev(S, 'document.querySelectorAll("#padpick img, #padsec img").length')) === 0 && !/[<>]/.test(name));
    check('reports 17 buttons, 4 axes, standard layout', /17 buttons, 4 axes, standard layout/.test(await txt('#padmeta')));
    check('starts at 0 of 17 tested', /Tested 0 of 17/.test(await txt('#padcov')));

    // press A and the right trigger half way
    await ev(S, 'window.__pad.buttons[0] = {pressed:true,value:1}; window.__pad.buttons[7] = {pressed:false,value:0.8}; true'); await sleep(400);
    const pressed = await txt('#padbtns');
    check('shows A and right trigger (80%) pressed (' + pressed + ')', /A \/ Cross/.test(pressed) && /Right trigger \(80%\)/.test(pressed));
    check('coverage rose to 2 of 17', /Tested 2 of 17/.test(await txt('#padcov')));
    await ev(S, 'window.__pad.buttons[0] = {pressed:false,value:0}; window.__pad.buttons[7] = {pressed:false,value:0}; true'); await sleep(400);
    check('released buttons stay counted as tested', /Tested 2 of 17/.test(await txt('#padcov')) && /Press buttons/.test(await txt('#padbtns')));
    check('missing buttons are named', /Not yet:.*Start \/ Options/.test(await txt('#padcov')));

    // the left stick pixel should have moved: sample the canvas for the green/red dot off-centre
    await ev(S, 'window.__pad.axes = [1,0,0,0]; true'); await sleep(400);
    const dotX = await ev(S, `(() => { const c = document.querySelector("#padL"), d = c.getContext("2d").getImageData(0,0,c.width,c.height).data; let sx=0,n=0;
      for (let i=0;i<d.length;i+=4) if (d[i+3]>200 && (d[i]>200 && d[i+1]>100 && d[i+1]<200 || d[i+1]>200 && d[i]<160)) { sx += (i/4)%c.width; n++; } return n ? sx/n : -1; })()`);
    check('left stick dot is drawn toward the right edge (x=' + Math.round(dotX) + ' of 120)', dotX > 90);
    await ev(S, 'window.__pad.axes = [0,0,0,0]; true'); await sleep(300);

    // drift check on a healthy controller
    await ev(S, 'document.querySelector("#padDrift").click()');
    let out = ''; for (let i = 0; i < 40 && !/drift|centre|offset|jitter/i.test(out.replace('Reading', '')) ; i++) { await sleep(250); out = await txt('#padout'); }
    check('healthy sticks report no drift (' + out.slice(0, 60) + ')', /No drift/.test(out));
    check('drift button usable again afterwards', (await ev(S, '!document.querySelector("#padDrift").disabled')) === true);

    // drift check on a drifting controller
    await ev(S, 'window.__pad.axes = [0.3, 0.2, 0, 0]; true');
    await ev(S, 'document.querySelector("#padDrift").click()');
    out = ''; for (let i = 0; i < 40 && !/Stick drift detected|No drift|Slight/.test(out); i++) { await sleep(250); out = await txt('#padout'); }
    check('drifting stick is detected with a suggested deadzone (' + out.slice(0, 70) + ')', /Stick drift detected/.test(out) && /deadzone of about \d+%/.test(out));
    check('drift result is shown in the warning colour', (await ev(S, 'document.querySelector("#padout").style.color')) !== '');

    // reset
    await ev(S, 'document.querySelector("#padReset").click()'); await sleep(500);
    check('reset clears tested buttons', /Tested 0 of 17/.test(await txt('#padcov')));

    // unplug
    await ev(S, 'navigator.getGamepads = () => [null,null,null,null]; window.dispatchEvent(new Event("gamepaddisconnected")); true'); await sleep(700);
    check('unplugging brings the hint back and hides the tester', (await vis('#padnone')) === true && (await vis('#padwrap')) === false);

    // a controller with an odd layout (2 axes, 6 buttons, no standard mapping)
    await ev(S, `window.__pad = { index: 1, id: 'Tiny Stick', mapping: '', connected: true, axes: [0,0], buttons: Array.from({length:6}, () => ({ pressed:false, value:0 })) };
      navigator.getGamepads = () => [null, window.__pad, null, null]; window.dispatchEvent(new Event('gamepadconnected')); true`); await sleep(700);
    check('odd controller works: 6 buttons, 2 axes, non-standard layout noted', /6 buttons, 2 axes, non-standard layout/.test(await txt('#padmeta')) && /Tested 0 of 6/.test(await txt('#padcov')));
    check('page threw no script errors during all of this', (await ev(S, 'Array.isArray(window.__errs) && window.__errs.length === 0')) === true);
  } catch (e) { console.log('FAIL exception: ' + e.message); ok = false; }
  try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  console.log(ok ? 'GAMEPAD LIVE PASSED' : 'GAMEPAD LIVE FAILED'); process.exit(ok ? 0 : 1);
})();
