const $ = (s) => document.querySelector(s);
const X = window.xerInternal;
const esc = (t) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function drawNet() {
  const s = await X.net.status(); $('#mode').value = s.mode; $('#doh').checked = s.dohOn;
  $('#plist').innerHTML = '';
  s.proxies.forEach(p => {
    const d = document.createElement('div'); d.className = 'px' + (s.active && s.active.id === p.id && s.mode === 'proxy' ? ' on' : '');
    d.innerHTML = '<span>' + esc(p.name) + ' <small style="display:inline">' + esc(p.url) + '</small></span><span></span>';
    const use = document.createElement('button'); use.textContent = 'Use'; use.onclick = async () => { await X.net.mode('proxy', p.id); drawNet(); };
    const del = document.createElement('button'); del.textContent = 'Delete'; del.onclick = async () => { await X.net.remove(p.id); drawNet(); };
    d.lastChild.append(use, ' ', del); $('#plist').append(d);
  });
}
$('#mode').onchange = async (e) => { try { await X.net.mode(e.target.value); $('#perr').textContent = ''; } catch (x) { $('#perr').textContent = x.message; } drawNet(); };
$('#padd').onclick = async () => {
  try { await X.net.add({ name: $('#pn').value, url: $('#pu').value, user: $('#pus').value, pass: $('#ppw').value });
    ['#pn', '#pu', '#pus', '#ppw'].forEach(i => $(i).value = ''); $('#perr').textContent = ''; drawNet(); }
  catch (x) { $('#perr').textContent = x.message.replace(/^Error invoking remote method '[^']+': Error: /, ''); }
};
$('#ipbtn').onclick = async () => { $('#ipout').textContent = 'checking...'; const r = await X.net.ip(); $('#ipout').textContent = r.ok ? 'Exit IP: ' + r.ip : 'Failed: ' + r.error; };
$('#doh').onchange = (e) => X.net.doh(e.target.checked);

async function drawAI() {
  const c = await X.ai.get(); $('#prov').value = c.provider; $('#ourl').value = c.ollamaUrl;
  $('#localbox').style.display = c.provider === 'local' ? '' : 'none';
  if (c.provider === 'local') {
    const r = await X.ai.models();
    $('#omodel').innerHTML = '';
    if (r.ok) { r.models.forEach(m => { const o = document.createElement('option'); o.value = o.textContent = m; $('#omodel').append(o); });
      if (c.model && r.models.includes(c.model)) $('#omodel').value = c.model; else if (r.models[0]) { $('#omodel').value = r.models[0]; X.ai.set({ model: r.models[0] }); }
      $('#aistatus').innerHTML = r.models.length ? '<span class="ok">Ollama connected, ' + r.models.length + ' model(s)</span>' : '<span class="bad">Ollama is running but has no models. Run: ollama pull llama3.2</span>';
    } else $('#aistatus').innerHTML = '<span class="bad">' + esc(r.error) + '</span>';
  } else $('#aistatus').textContent = 'Open the Claude sidebar (Ctrl+J) to add your API key.';
}
$('#prov').onchange = async (e) => { await X.ai.set({ provider: e.target.value }); drawAI(); };
$('#ourl').onchange = async (e) => { await X.ai.set({ ollamaUrl: e.target.value.trim() }); drawAI(); };
$('#omodel').onchange = (e) => X.ai.set({ model: e.target.value });
$('#orefresh').onclick = drawAI;
drawNet(); drawAI();

// ---- Gaming ----
const GKEYS = ['enabled', 'uncapFps', 'gpuDecode', 'lowLatency', 'keepAlive', 'blockPrompts', 'hideOverlayDefault'];
async function drawGame() {
  let st; try { st = await X.game.get(); } catch { return; }
  GKEYS.forEach(k => { $('#g_' + k).checked = !!st.cfg[k]; });
  $('#g_restart').hidden = !st.restartNeeded;
  $('#g_note').textContent = st.restartNeeded ? 'Restart needed for frame-rate and GPU changes.' : '';
}
GKEYS.forEach(k => $('#g_' + k).onchange = async (e) => { try { await X.game.set({ [k]: e.target.checked }); } catch {} drawGame(); });
$('#g_restart').onclick = () => X.game.restart();
drawGame();

// ---- Extensions ----
async function drawExt() {
  let list; try { list = await X.ext.list(); } catch { return; }
  const box = $('#extlist'); box.innerHTML = '';
  if (!list.length) { box.innerHTML = '<small>No extensions installed.</small>'; return; }
  list.forEach(e => {
    const d = document.createElement('div'); d.className = 'px' + (e.enabled && e.loaded ? ' on' : '');
    const status = !e.enabled ? 'disabled' : e.loaded ? 'running' : (e.error ? 'failed: ' + e.error : 'not loaded');
    d.innerHTML = '<span>' + esc(e.name) + ' <small style="display:inline">v' + esc(e.version) + ' - ' + esc(status) + '</small></span><span></span>';
    const tg = document.createElement('button'); tg.textContent = e.enabled ? 'Disable' : 'Enable';
    tg.onclick = async () => { await X.ext.toggle(e.path, !e.enabled); drawExt(); };
    const rm = document.createElement('button'); rm.textContent = 'Remove';
    rm.onclick = async () => { await X.ext.remove(e.path); drawExt(); };
    d.lastChild.append(tg, ' ', rm); box.append(d);
  });
}
$('#extadd').onclick = async () => {
  try { $('#exterr').textContent = ''; await X.ext.add(); } catch (x) { $('#exterr').textContent = x.message.replace(/^Error invoking remote method '[^']+': Error: /, ''); }
  drawExt();
};
drawExt();

// ---- Clear browsing data ----
$('#cd_go').onclick = async () => {
  const kinds = [...document.querySelectorAll('.cd:checked')].map(i => i.value), msg = $('#cd_msg');
  try { const r = await X.data.clear({ kinds, range: $('#cd_range').value }); msg.className = 'ok'; msg.textContent = 'Cleared: ' + r.cleared.join(', '); }
  catch (x) { msg.className = 'bad'; msg.textContent = x.message.replace(/^Error invoking remote method '[^']+': Error: /, ''); }
};

// ---- Site permissions ----
async function drawPerms() {
  let rows; try { rows = await X.perms.list($('#pm_q').value); } catch { return; }
  const box = $('#pm_list'); box.innerHTML = '';
  if (!rows.length) { box.innerHTML = '<small>' + ($('#pm_q').value.trim() ? 'No saved permissions match.' : 'No saved site permissions. Sites will ask when they need one.') + '</small>'; return; }
  rows.forEach(r => {
    const d = document.createElement('div'); d.className = 'px';
    d.innerHTML = '<span>' + esc(r.host) + ' <small style="display:inline">' + esc(r.label) + ' - <b class="' + (r.allowed ? 'ok' : 'bad') + '">' + (r.allowed ? 'Allowed' : 'Blocked') + '</b></small></span><span></span>';
    const flip = document.createElement('button'); flip.className = 'pm_flip'; flip.textContent = r.allowed ? 'Block' : 'Allow';
    flip.onclick = async () => { await X.perms.set(r.host, r.perm, !r.allowed); drawPerms(); };
    const del = document.createElement('button'); del.className = 'pm_forget'; del.textContent = 'Forget';
    del.onclick = async () => { await X.perms.forget(r.host, r.perm); drawPerms(); };
    d.lastChild.append(flip, ' ', del); box.append(d);
  });
}
$('#pm_q').oninput = drawPerms;
$('#pm_reset').onclick = async () => { await X.perms.reset(); $('#pm_msg').textContent = 'All saved site permissions forgotten.'; drawPerms(); };
drawPerms();

// ---- Zoom (per-site) ----
async function drawZoom() {
  let rows; try { rows = await X.zoom.list($('#zm_q').value); } catch { return; }
  const box = $('#zm_list'); box.innerHTML = '';
  if (!rows.length) { box.innerHTML = '<small>' + ($('#zm_q').value.trim() ? 'No sites match.' : 'No sites have a custom zoom. Press Ctrl + or Ctrl - on a page to set one.') + '</small>'; return; }
  rows.forEach(r => {
    const d = document.createElement('div'); d.className = 'px';
    d.innerHTML = '<span>' + esc(r.host) + ' <small style="display:inline"><b>' + esc(r.percent) + '%</b></small></span><span></span>';
    const del = document.createElement('button'); del.className = 'zm_forget'; del.textContent = 'Reset to 100%';
    del.onclick = async () => { await X.zoom.forget(r.host); drawZoom(); };
    d.lastChild.append(del); box.append(d);
  });
}
$('#zm_q').oninput = drawZoom;
$('#zm_reset').onclick = async () => { await X.zoom.reset(); $('#zm_msg').textContent = 'Zoom reset for all sites.'; drawZoom(); };
drawZoom();
// ---- Model Hub ----
// Everything is built with textContent / DOM nodes (never innerHTML): model names and errors come from outside.
(() => {
  const H = X.hub; if (!H) return;
  const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); Object.assign(n, props); kids.forEach(k => n.append(k)); return n; };
  const gb = (n) => (n >= 1 ? n.toFixed(1) + ' GB' : Math.round(n * 1000) + ' MB');
  let info = null; const prog = {};            // model id -> latest progress
  const say = (id, msg, bad) => { const n = $('#' + id); n.textContent = msg; n.style.color = bad ? '#ff9a9a' : ''; };

  function row(m, actions, extra) {
    const nm = el('div', { className: 'nm' }, el('b', { textContent: m.name }), el('small', { textContent: m.sub || '' }));
    (m.pills || []).forEach(p => nm.firstChild.append(el('span', { className: 'pill ' + (p.cls || ''), textContent: p.t })));
    const r = el('div', { className: 'hubrow' }, nm, ...actions);
    if (extra) nm.append(extra);
    return r;
  }
  function bar(id) { const p = prog[id]; if (!p) return null; const b = el('div', { className: 'hubprog' }, el('i')); b.firstChild.style.width = (p.pct || 0) + '%';
    const wrap = el('div'); wrap.append(el('small', { textContent: p.error ? 'Failed: ' + p.error : (p.done ? 'Done' : (p.status || '') + ' ' + (p.pct || 0) + '%') }), b); return wrap; }

  async function pull(id) {
    prog[id] = { pct: 0, status: 'starting' }; draw();
    const r = await H.pull(id); if (!r.ok) prog[id] = { pct: 0, error: r.error }; else prog[id] = { pct: 100, done: true };
    await load();
  }
  H.onProgress((d) => { prog[d.id] = d; draw(); });

  function draw() {
    if (!info) return;
    const have = new Set(info.installed.map(m => m.name));
    $('#hubstatus').textContent = (info.running ? 'Ollama is running' + (info.version ? ' (v' + info.version + ')' : '') : 'Ollama is not running. Install it from ollama.com/download, start it, then press Refresh.')
      + '  |  This PC: ' + info.ramGb + ' GB RAM' + (info.active ? '  |  In use: ' + info.active : '');
    $('#hubstatus').style.color = info.running ? '' : '#ffcf8a';
    // recommendations
    const rec = $('#hubrec'); rec.textContent = '';
    const top = (info.recommend.chat || [])[0];
    rec.append(el('div', { className: 'hubline', textContent: top ? 'Best fit for this PC: ' + top.name + ' (' + gb(top.size) + ' download, ' + top.lic + '). ' + top.note : 'This PC has very little free memory. The smallest models may still run slowly.' }));
    // catalog
    const goal = $('#hubgoal').value, onlyFit = $('#hubfilter').value === 'fit';
    const cat = $('#hubcat'); cat.textContent = '';
    const list = info.catalog.filter(m => (!onlyFit || m.fits) && (!goal || m.tags.includes(goal)));
    if (!list.length) cat.append(el('div', { className: 'hubline', textContent: 'No models match. Try "all models".' }));
    list.forEach(m => {
      const busy = info.pulling.includes(m.id) || (prog[m.id] && !prog[m.id].done && !prog[m.id].error && prog[m.id].pct < 100);
      const btn = have.has(m.id) ? el('button', { textContent: 'Use', onclick: () => use(m.id) })
        : busy ? el('button', { textContent: 'Cancel', onclick: () => H.cancel(m.id) })
        : el('button', { textContent: 'Download', disabled: !info.running, onclick: () => pull(m.id) });
      cat.append(row({ name: m.name, sub: gb(m.size) + ' download  |  ' + m.lic + '  |  ' + m.note,
        pills: [{ t: m.fits ? 'fits' : 'needs more RAM', cls: m.fits ? 'ok' : 'no' }, ...(have.has(m.id) ? [{ t: 'installed', cls: 'ok' }] : [])] }, [btn], bar(m.id)));
    });
    // installed
    const inst = $('#hubinst'); inst.textContent = '';
    if (!info.installed.length) inst.append(el('div', { className: 'hubline', textContent: 'Nothing installed yet.' }));
    info.installed.forEach(m => inst.append(row({ name: m.name, sub: gb(m.sizeGB) + (m.persona ? '  |  your own AI' : ''),
      pills: [...(m.persona ? [{ t: 'yours', cls: 'ok' }] : []), ...(info.active === m.name ? [{ t: 'in use', cls: 'ok' }] : [])] },
      [el('button', { textContent: 'Use', onclick: () => use(m.name) }), el('button', { textContent: 'Delete', onclick: () => del(m.name) })])));
    // base-model dropdown = installed models
    const pb = $('#pbase'), cur = pb.value; pb.textContent = '';
    info.installed.filter(m => !m.persona).forEach(m => pb.append(el('option', { value: m.name, textContent: m.name })));
    if (cur) pb.value = cur; if (!pb.options.length) pb.append(el('option', { value: '', textContent: 'Download a model first' }));
  }
  async function use(name) { const r = await H.use(name); if (r.ok) await load(); else say('hubstatus', r.error, true); }
  async function del(name) { if (!confirm('Delete ' + name + ' from this PC? You can download it again later.')) return; const r = await H.del(name); if (!r.ok) say('hubstatus', r.error, true); await load(); }
  async function load() { try { info = await H.info(); } catch { return; } draw(); }

  const pre = $('#ppreset');
  const presetsReady = () => { if (!info || pre.options.length > 1) return; Object.entries(info.presets).forEach(([k, p]) => pre.append(el('option', { value: k, textContent: p.label }))); };
  pre.onchange = () => { const p = info && info.presets[pre.value]; if (p) { $('#psys').value = p.system; $('#ptemp').value = Math.round(p.temperature * 10); $('#ptempv').textContent = p.temperature; } };
  $('#ptemp').oninput = () => { $('#ptempv').textContent = ($('#ptemp').value / 10).toFixed(1); };
  $('#pmake').onclick = async () => {
    say('pstatus', 'Creating...');
    const r = await H.persona({ name: $('#pname').value, baseModel: $('#pbase').value, system: $('#psys').value, temperature: $('#ptemp').value / 10 });
    if (r.ok) { say('pstatus', 'Created ' + r.name + '. Find it under Installed and press Use.'); await load(); } else say('pstatus', r.error, true);
  };
  $('#hubfilter').onchange = draw; $('#hubgoal').onchange = draw;
  load().then(presetsReady);
  setInterval(() => { if (!document.hidden) load(); }, 15000);
})();

// ---- Performance recorder ----
(() => {
  const P = X.perf; if (!P) return; const out = $('#recOut'); let timer = null, t0 = 0;
  const tick = () => { out.textContent = 'Recording... ' + Math.round((Date.now() - t0) / 1000) + ' s. Switch to your game tab and play, then come back and press Stop.'; };
  $('#recStart').onclick = async () => {
    const r = await P.start(); if (!r.ok) { out.textContent = r.error; out.style.color = '#ff9a9a'; return; }
    out.style.color = ''; t0 = Date.now(); tick(); timer = setInterval(tick, 1000); $('#recStart').disabled = true; $('#recStop').disabled = false;
  };
  $('#recStop').onclick = async () => {
    clearInterval(timer); $('#recStart').disabled = false; $('#recStop').disabled = true;
    const r = await P.stop(); out.textContent = ''; if (!r.ok) { out.textContent = r.error; out.style.color = '#ff9a9a'; return; }
    const s = r.stats; if (!s.ok) { out.textContent = r.grade.text; return; }
    out.append(Object.assign(document.createElement('b'), { textContent: 'Grade ' + r.grade.grade + ': ' + r.grade.text }));
    out.append(document.createElement('br'));
    out.append(document.createTextNode(s.avgFps + ' fps average  |  ' + s.low1 + ' fps 1% low  |  ' + s.low01 + ' fps 0.1% low  |  worst frame ' + s.worstMs + ' ms  |  ' + s.stutters + ' stutter' + (s.stutters === 1 ? '' : 's') + '  |  ' + s.frames + ' frames over ' + s.seconds + ' s'));
  };
})();

// ---- Gamepad tester (browser Gamepad API; logic lives in gamepad.js) ----
(() => {
  const G = window.XerGamepad; if (!G || !navigator.getGamepads) return;
  const wrap = $('#padwrap'), none = $('#padnone'), pick = $('#padpick'), cov = $('#padcov'), out = $('#padout');
  let seen = new Set(), sampling = null, shown = '', raf = 0;
  const pads = () => Array.from(navigator.getGamepads()).filter(Boolean);
  const snap = (p) => ({ index: p.index, id: p.id, mapping: p.mapping, axes: Array.from(p.axes), buttons: Array.from(p.buttons, b => ({ pressed: b.pressed, value: b.value })) });
  const drawStick = (cv, s) => {
    const c = cv.getContext('2d'), w = cv.width, r = w / 2 - 6; c.clearRect(0, 0, w, w);
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.beginPath(); c.arc(w / 2, w / 2, r, 0, 6.2832); c.stroke();
    c.beginPath(); c.moveTo(w / 2, 6); c.lineTo(w / 2, w - 6); c.moveTo(6, w / 2); c.lineTo(w - 6, w / 2); c.stroke();
    c.fillStyle = s.mag > G.DEADZONE_WARN ? '#ff9a9a' : '#8be28b'; c.beginPath(); c.arc(w / 2 + s.x * r, w / 2 + s.y * r, 7, 0, 6.2832); c.fill();
  };
  const refreshList = () => {
    const list = pads(), keep = pick.value; const sig = list.map(p => p.index + ':' + p.id).join('|');
    none.hidden = list.length > 0; wrap.hidden = list.length === 0; if (sig === shown) return; shown = sig; pick.textContent = '';
    list.forEach(p => pick.append(Object.assign(document.createElement('option'), { value: String(p.index), textContent: G.cleanName(p.id) })));
    if (list.some(p => String(p.index) === keep)) pick.value = keep; seen = new Set();
  };
  const frame = () => {
    raf = requestAnimationFrame(frame); if (document.hidden) return; refreshList();
    const p = pads().find(x => String(x.index) === pick.value); if (!p) return; const s = snap(p);
    const st = G.sticks(s.axes); drawStick($('#padL'), st.left); drawStick($('#padR'), st.right);
    const down = G.pressedButtons(s.buttons); down.forEach(b => seen.add(b.index));
    $('#padbtns').textContent = down.length ? 'Pressed: ' + down.map(b => b.name + (b.value < 1 ? ' (' + Math.round(b.value * 100) + '%)' : '')).join(', ') : 'Press buttons to test them.';
    $('#padmeta').textContent = s.buttons.length + ' buttons, ' + s.axes.length + ' axes' + (s.mapping === 'standard' ? ', standard layout' : ', non-standard layout');
    const c = G.coverage([...seen], s.buttons.length); cov.textContent = 'Tested ' + c.tested + ' of ' + c.total + ' buttons' + (c.missing.length && c.tested ? '. Not yet: ' + c.missing.join(', ') : c.tested === c.total && c.total ? '. All buttons work.' : '.');
    if (sampling) { sampling.push(s.axes); out.textContent = 'Reading... keep your hands off the sticks (' + sampling.length + '/60)'; if (sampling.length >= 60) { const rep = G.driftReport(sampling); sampling = null; $('#padDrift').disabled = false; out.textContent = rep.text + (rep.ok ? '  Left offset ' + Math.round(rep.left.offset * 100) + '%, right offset ' + Math.round(rep.right.offset * 100) + '%.' : ''); out.style.color = rep.ok && rep.overall === 'drift' ? '#ff9a9a' : ''; } }
  };
  $('#padDrift').onclick = () => { sampling = []; $('#padDrift').disabled = true; out.style.color = ''; };
  $('#padReset').onclick = () => { seen = new Set(); out.textContent = ''; };
  pick.onchange = () => { seen = new Set(); };
  window.addEventListener('gamepadconnected', () => { shown = ''; }); window.addEventListener('gamepaddisconnected', () => { shown = ''; });
  frame();
})();
