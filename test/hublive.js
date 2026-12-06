// Live test: real app + fake Ollama server. Drives the actual Settings > Model Hub UI end to end.
const { spawn } = require('child_process'); const http = require('http'); const fs = require('fs'); const path = require('path');
const WebSocket = require('ws'); const { waitReady, freshProfile, get, sleep } = require('./helpers');
const ev = (u, e) => new Promise((res, rej) => { const ws = new WebSocket(u);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id === 1) { ws.close(); res(d.result?.result?.value ?? (d.result?.exceptionDetails ? 'EXC:' + d.result.exceptionDetails.exception?.description : undefined)); } }); ws.on('error', rej); });
let ok = true; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) ok = false; };

// ---- fake Ollama with state
const installed = [{ name: 'llama3.2:1b', size: 1320000000 }]; const reqs = [];
const ollama = http.createServer((req, res) => { let body = ''; req.on('data', c => body += c); req.on('end', () => {
  let b = {}; try { b = JSON.parse(body || '{}'); } catch {} reqs.push({ url: req.url, method: req.method, b });
  const json = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/tags') return json(200, { models: installed });
  if (req.url === '/api/version') return json(200, { version: '0.5.7' });
  if (req.url === '/api/delete') { const i = installed.findIndex(m => m.name === b.model); if (i < 0) return json(404, { error: 'model not found' }); installed.splice(i, 1); return json(200, {}); }
  if (req.url === '/api/create') { installed.push({ name: b.model + ':latest', size: 1320000000 }); return json(200, { status: 'success' }); }
  if (req.url === '/api/pull') {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    const steps = ['{"status":"pulling manifest"}\n', '{"status":"pulling a","total":100,"completed":30}\n', '{"status":"pulling a","total":100,"completed":70}\n', '{"status":"success"}\n'];
    let i = 0; const t = setInterval(() => { if (i < steps.length) res.write(steps[i++]); else { clearInterval(t); installed.push({ name: b.model, size: 1930000000 }); res.end(); } }, 350); return;
  }
  json(404, { error: 'nope' }); }); });

const prof = freshProfile();
let child;
(async () => {
  await new Promise(r => ollama.listen(0, '127.0.0.1', r)); const oport = ollama.address().port;
  fs.writeFileSync(path.join(prof, 'ai.json'), JSON.stringify({ provider: 'claude', ollamaUrl: 'http://127.0.0.1:' + oport, model: '' }));
  child = spawn('npx', ['electron', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${prof}`, '--remote-debugging-port=9400'], { stdio: 'ignore', detached: true, env: { ...process.env, XER_TEST_RAM_GB: '8' } });
  try {
    let t = await waitReady(9400); const main = t.find(x => x.url.includes('renderer/index.html'));
    await ev(main.webSocketDebuggerUrl, 'window.xer.openSettings()'); await sleep(3500);
    t = await get('http://127.0.0.1:9400/json'); const st = t.find(x => x.url.includes('settings.html'));
    check('settings page opened', !!st); const S = st.webSocketDebuggerUrl;
    const txt = (sel) => ev(S, `(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
    const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };

    check('Model Hub section exists', (await ev(S, '!!document.getElementById("hubsec")')) === true);
    check('shows Ollama running + version', await waitFor(async () => /Ollama is running \(v0\.5\.7\)/.test(await txt('#hubstatus'))));
    check('shows this PC RAM (spoofed 8 GB)', /8 GB RAM/.test(await txt('#hubstatus')));
    check('installed list shows the model already on disk', (await txt('#hubinst')).includes('llama3.2:1b'));
    check('a best-fit recommendation is shown', /Best fit for this PC:/.test(await txt('#hubrec')) || /very little free memory/.test(await txt('#hubrec')));
    const catN = await ev(S, 'document.querySelectorAll("#hubcat .hubrow").length'); check('on an 8 GB PC the default view hides models that do not fit (' + catN + ' shown)', catN > 0 && catN < 18);
    check('every model shown by default is marked "fits"', (await ev(S, '[...document.querySelectorAll("#hubcat .hubrow")].every(r => /fits/.test(r.textContent) && !/needs more RAM/.test(r.textContent))')) === true);
    check('recommended best fit on 8 GB is a ~4B model, not a 7B+ one', /Phi 3\.5 3\.8B|Qwen 3 4B|Llama 3\.2 3B/.test(await txt('#hubrec')) && !/Mistral 7B|Qwen 2\.5 7B|Llama 3\.1 8B|Qwen 3 8B|Gemma 2 9B|DeepSeek R1 7B/.test(await txt('#hubrec')));
    await ev(S, 'document.getElementById("hubfilter").value="all"; document.getElementById("hubfilter").dispatchEvent(new Event("change"))'); await sleep(300);
    const allN = await ev(S, 'document.querySelectorAll("#hubcat .hubrow").length'); check('"all models" shows all 18, with some marked "needs more RAM" (' + allN + ')', allN === 18 && (await ev(S, '[...document.querySelectorAll("#hubcat .hubrow")].some(r => /needs more RAM/.test(r.textContent))')) === true);
    await ev(S, 'document.getElementById("hubgoal").value="code"; document.getElementById("hubgoal").dispatchEvent(new Event("change"))'); await sleep(300);
    check('goal filter narrows to coding models', (await ev(S, '[...document.querySelectorAll("#hubcat .hubrow .nm b")].every(b => /Coder/.test(b.textContent))')) === true && (await ev(S, 'document.querySelectorAll("#hubcat .hubrow").length')) >= 1);
    await ev(S, 'document.getElementById("hubgoal").value=""; document.getElementById("hubgoal").dispatchEvent(new Event("change"))'); await sleep(300);

    // download with live progress
    await ev(S, 'document.getElementById("hubfilter").value="fit"; document.getElementById("hubfilter").dispatchEvent(new Event("change"))'); await sleep(200);
    const target = await ev(S, `(() => { const r = [...document.querySelectorAll("#hubcat .hubrow")].find(r => [...r.querySelectorAll("button")].some(b => b.textContent === "Download") && !/llama3\\.2:1b/.test(r.textContent)); if (!r) return ""; r.querySelector("button").click(); return r.querySelector(".nm b").firstChild.textContent; })()`);
    check('clicked Download on a model (' + target + ')', !!target);
    const sawMid = await waitFor(async () => /\d+%/.test(await txt('#hubcat')) && !/Done/.test(await txt('#hubcat')), 4000);
    check('live progress percentage appears in the UI', sawMid);
    check('download finishes and the model is listed as installed', await waitFor(async () => (await ev(S, 'document.getElementById("hubinst").textContent')).split('GB').length > 2 && reqs.some(r => r.url === '/api/pull'), 9000));
    check('pull request hit the (fake) Ollama with a catalog model id', reqs.some(r => r.url === '/api/pull' && /:/.test(r.b.model)));

    // use a model -> becomes the AI provider
    await ev(S, `[...document.querySelectorAll("#hubinst .hubrow")].find(r => r.textContent.includes("llama3.2:1b")).querySelector("button").click()`); await sleep(900);
    const ai = JSON.parse(fs.readFileSync(path.join(prof, 'ai.json'), 'utf8'));
    check('"Use" switches the assistant to the local model and saves it', ai.provider === 'local' && ai.model === 'llama3.2:1b');
    check('UI marks it "in use"', /in use/.test(await txt('#hubinst')));

    // persona
    await ev(S, 'document.getElementById("ppreset").value="gamer"; document.getElementById("ppreset").dispatchEvent(new Event("change"))'); await sleep(200);
    check('choosing a preset fills the behaviour box', /gaming coach/i.test(await ev(S, 'document.getElementById("psys").value')));
    await ev(S, 'document.getElementById("pname").value="Pro Coach"; document.getElementById("pbase").value="llama3.2:1b"; document.getElementById("pmake").click()');
    check('persona created with a safe prefixed name', await waitFor(async () => /Created xer-pro-coach/.test(await txt('#pstatus')), 6000));
    const cr = reqs.filter(r => r.url === '/api/create').pop();
    check('create request used base model + system prompt + settings', cr && cr.b.from === 'llama3.2:1b' && /gaming coach/i.test(cr.b.system) && cr.b.parameters.temperature === 0.7);
    check('new persona shows under Installed marked as yours', await waitFor(async () => /xer-pro-coach/.test(await txt('#hubinst')) && /yours/.test(await txt('#hubinst')), 4000));
    await ev(S, 'document.getElementById("pname").value=""; document.getElementById("pmake").click()'); await sleep(600);
    check('missing name shows an error instead of creating', /name/i.test(await txt('#pstatus')));

    // delete
    await ev(S, 'window.confirm = () => true'); await ev(S, `[...document.querySelectorAll("#hubinst .hubrow")].find(r => r.textContent.includes("xer-pro-coach")).querySelectorAll("button")[1].click()`);
    check('delete removes the model', await waitFor(async () => !/xer-pro-coach/.test(await txt('#hubinst')), 5000) && reqs.some(r => r.url === '/api/delete' && /xer-pro-coach/.test(r.b.model)));

    // security: a normal website must not reach the hub
    await ev(main.webSocketDebuggerUrl, 'window.xer.newTab("http://127.0.0.1:9455/")'); await sleep(2500);
    t = await get('http://127.0.0.1:9400/json'); const web = t.find(x => x.url.includes('9455'));
    if (web) check('websites cannot see the hub API', (await ev(web.webSocketDebuggerUrl, 'typeof window.xerInternal + "|" + typeof window.xer')) === 'undefined|undefined');
    check('the main UI window cannot call hub:* either (internal pages only)', (await ev(main.webSocketDebuggerUrl, 'typeof window.xer.hub')) === 'undefined');
  } catch (e) { check('error: ' + e.message, false); }
  try { process.kill(-child.pid, 'SIGTERM'); } catch {} ollama.close(); await sleep(800);
  console.log(ok ? 'HUBLIVE PASSED' : 'HUBLIVE FAILED'); process.exit(ok ? 0 : 1);
})();
