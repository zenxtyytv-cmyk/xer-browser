// Thin Ollama client used by the Model Hub: list / pull (streamed) / delete / create persona.
// All calls go to the user's own Ollama URL (default http://127.0.0.1:11434). Nothing here talks to any cloud.
const hub = require('./modelhub');

const PULL_IDLE_MS = 120000;   // pulls can pause on slow links; give up after 2 minutes of total silence
const SHORT_MS = 8000;

async function j(base, path, { method = 'GET', body, timeout = SHORT_MS } = {}) {
  let r;
  try {
    r = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
  } catch { throw new Error('Cannot reach Ollama at ' + base + '. Is it running?'); }
  let data = null; try { data = await r.json(); } catch {}
  if (!r.ok) throw new Error((data && data.error) || ('Ollama error ' + r.status));
  return data;
}

// Installed models with size, so the UI can show what is on disk and offer delete.
async function list(base) {
  const d = await j(base, '/api/tags');
  return (d.models || []).map(m => ({ name: m.name, sizeGB: +((m.size || 0) / 1e9).toFixed(2), modified: m.modified_at || '',
    persona: /^xer-/.test(m.name) }));
}
async function version(base) { const d = await j(base, '/api/version', { timeout: 3000 }); return String(d.version || ''); }

// Streams progress. onProgress({status,pct,done,error}). Resolves true on success. Cancel with signal.
async function pull(base, id, onProgress, signal) {
  if (!hub.isPullable(id)) throw new Error('That is not a valid model name.');
  const ctl = new AbortController();
  if (signal) signal.addEventListener('abort', () => ctl.abort());
  let timer = setTimeout(() => ctl.abort(new Error('idle')), PULL_IDLE_MS);
  const bump = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new Error('idle')), PULL_IDLE_MS); };
  try {
    let r;
    try { r = await fetch(base + '/api/pull', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify({ model: id, stream: true }) }); }
    catch { throw new Error(ctl.signal.aborted ? 'Download cancelled or timed out.' : 'Cannot reach Ollama at ' + base + '. Is it running?'); }
    if (!r.ok) { let m = 'Ollama error ' + r.status; try { const d = await r.json(); if (d.error) m = d.error; } catch {} throw new Error(m); }
    const parser = hub.createPullParser(), dec = new TextDecoder(); let ok = false;
    const emit = (s) => { if (!s) return; if (s.done) ok = true; if (onProgress) onProgress(s); };
    try { for await (const chunk of r.body) { bump(); emit(parser.feed(dec.decode(chunk, { stream: true }))); if (parser.state.error) break; } }
    catch { if (!ok) throw new Error(ctl.signal.aborted ? 'Download cancelled or timed out.' : 'Download interrupted.'); }
    emit(parser.feed(dec.decode())); emit(parser.end());
    if (parser.state.error) throw new Error(parser.state.error);
    if (!ok) throw new Error('Download did not finish.');
    return true;
  } finally { clearTimeout(timer); }
}

async function remove(base, name) {
  if (typeof name !== 'string' || !hub.PULL_RE.test(name)) throw new Error('Invalid model name.');
  await j(base, '/api/delete', { method: 'DELETE', body: { model: name } });
  return true;
}

// Creates a persona: your own AI = an open base model + a system prompt + settings.
// Uses the modern create API (from + system + parameters), so no Modelfile file needs to exist on disk.
async function createPersona(base, { name, baseModel, system, temperature, numCtx }) {
  const full = hub.personaModelName(name); if (!full) throw new Error('Give your AI a name (letters and numbers).');
  if (!hub.isPullable(baseModel)) throw new Error('Pick a base model.');
  const modelfile = hub.buildModelfile({ base: baseModel, system, temperature, numCtx }); // validates + sanitises
  const t = Math.min(2, Math.max(0, Number.isFinite(+temperature) ? +temperature : 0.7));
  const ctx = Math.min(32768, Math.max(512, Math.round(Number.isFinite(+numCtx) ? +numCtx : 4096)));
  const cleanSys = modelfile.split('SYSTEM """')[1].replace(/"""\n?$/, '');
  await j(base, '/api/create', { method: 'POST', timeout: 60000,
    body: { model: full, from: baseModel, system: cleanSys, parameters: { temperature: t, num_ctx: ctx }, stream: false } });
  return full;
}
module.exports = { list, version, pull, remove, createPersona };
