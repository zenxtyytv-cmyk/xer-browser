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
