// Model Hub: Xer's way to run and customise YOUR OWN AI from open-source models, fully on-device.
// Pure logic only (catalog, hardware recommender, persona -> Modelfile, pull-progress parsing, name validation),
// so everything here is unit tested. Network and Ollama calls live in main.js.
// Sizes and licenses were verified against the Ollama registry. We do not train models; we run and shape open ones.

// size = download in GB (registry), ram = comfortable RAM in GB, lic = license family
const CATALOG = [
  { id: 'qwen2.5:0.5b',      name: 'Qwen 2.5 0.5B',      size: 0.40, ram: 2,  lic: 'Apache-2.0', tags: ['tiny', 'chat'],           note: 'Runs on almost anything. Basic chat.' },
  { id: 'llama3.2:1b',       name: 'Llama 3.2 1B',       size: 1.32, ram: 3,  lic: 'Llama Community', tags: ['tiny', 'chat'],      note: 'Small and quick, good for short answers.' },
  { id: 'smollm2:1.7b',      name: 'SmolLM2 1.7B',       size: 1.82, ram: 4,  lic: 'Apache-2.0', tags: ['small', 'chat'],          note: 'Compact, fully open model.' },
  { id: 'qwen2.5:1.5b',      name: 'Qwen 2.5 1.5B',      size: 0.99, ram: 3,  lic: 'Apache-2.0', tags: ['small', 'chat'],          note: 'Best tiny all-rounder.' },
  { id: 'deepseek-r1:1.5b',  name: 'DeepSeek R1 1.5B',   size: 1.12, ram: 4,  lic: 'MIT', tags: ['small', 'reasoning'],            note: 'Thinks step by step. Slower replies.' },
  { id: 'qwen2.5-coder:1.5b',name: 'Qwen 2.5 Coder 1.5B',size: 0.99, ram: 3,  lic: 'Apache-2.0', tags: ['small', 'code'],          note: 'Small code helper.' },
  { id: 'gemma2:2b',         name: 'Gemma 2 2B',         size: 1.63, ram: 4,  lic: 'Gemma Terms', tags: ['small', 'chat'],         note: 'Strong writing for its size.' },
  { id: 'llama3.2:3b',       name: 'Llama 3.2 3B',       size: 2.02, ram: 5,  lic: 'Llama Community', tags: ['medium', 'chat'],    note: 'Solid everyday assistant.' },
  { id: 'qwen2.5:3b',        name: 'Qwen 2.5 3B',        size: 1.93, ram: 5,  lic: 'Apache-2.0', tags: ['medium', 'chat'],         note: 'Great balance of speed and quality.' },
  { id: 'phi3.5:3.8b',       name: 'Phi 3.5 3.8B',       size: 2.18, ram: 6,  lic: 'MIT', tags: ['medium', 'chat', 'reasoning'],   note: 'Good at logic and maths.' },
  { id: 'qwen3:4b',          name: 'Qwen 3 4B',          size: 2.50, ram: 6,  lic: 'Apache-2.0', tags: ['medium', 'chat', 'reasoning'], note: 'Newest small Qwen, strong reasoning.' },
  { id: 'qwen2.5:7b',        name: 'Qwen 2.5 7B',        size: 4.68, ram: 9,  lic: 'Apache-2.0', tags: ['large', 'chat'],          note: 'High quality on a decent PC.' },
  { id: 'qwen2.5-coder:7b',  name: 'Qwen 2.5 Coder 7B',  size: 4.68, ram: 9,  lic: 'Apache-2.0', tags: ['large', 'code'],          note: 'Best open coding helper here.' },
  { id: 'mistral:7b',        name: 'Mistral 7B',         size: 4.37, ram: 9,  lic: 'Apache-2.0', tags: ['large', 'chat'],          note: 'Classic, dependable 7B.' },
  { id: 'deepseek-r1:7b',    name: 'DeepSeek R1 7B',     size: 4.68, ram: 10, lic: 'MIT', tags: ['large', 'reasoning'],            note: 'Deep reasoning, slower.' },
  { id: 'llama3.1:8b',       name: 'Llama 3.1 8B',       size: 4.92, ram: 10, lic: 'Llama Community', tags: ['large', 'chat'],     note: 'Well-rounded 8B.' },
  { id: 'qwen3:8b',          name: 'Qwen 3 8B',          size: 5.23, ram: 11, lic: 'Apache-2.0', tags: ['large', 'chat', 'reasoning'], note: 'Top pick for 16 GB PCs.' },
  { id: 'gemma2:9b',         name: 'Gemma 2 9B',         size: 5.44, ram: 12, lic: 'Gemma Terms', tags: ['large', 'chat'],         note: 'Excellent writing quality.' }
];
const byId = (id) => CATALOG.find(m => m.id === id) || null;

// Which models fit a PC? ramGb = total system RAM. vramGb = dedicated GPU memory (0 if none).
// A model "fits" if its comfortable RAM (or VRAM when a GPU can hold it) is within the budget, keeping headroom for the OS and games.
function fits(model, ramGb, vramGb = 0) {
  const reserve = ramGb <= 4 ? 2 : ramGb <= 8 ? 3 : 4;  // headroom for the OS + browser (+ a game); smaller PCs reserve less
  const budget = Math.max(0, ramGb - reserve);
  if (vramGb >= model.size + 1) return true;            // fully on the GPU
  return model.ram <= budget + 1;                       // CPU / shared memory path (ram figure already has slack)
}
// Picks the best-fitting models per goal. Larger fitting model wins (quality), ties by name.
function recommend(ramGb, vramGb = 0, goal = 'chat') {
  const ok = CATALOG.filter(m => fits(m, ramGb, vramGb) && m.tags.includes(goal));
  ok.sort((a, b) => b.ram - a.ram || a.name.localeCompare(b.name));
  return ok.slice(0, 3);
}
function annotate(ramGb, vramGb = 0) { return CATALOG.map(m => ({ ...m, fits: fits(m, ramGb, vramGb) })); }

// ---------- Personas: your own tuned AI built on an open model via an Ollama Modelfile ----------
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
// The persona name becomes the Ollama model name, so keep it strictly safe. Prefixed so it can never shadow a stock model.
function personaModelName(name) {
  const slug = clean(name, 60).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  if (!slug) return null;
  const full = 'xer-' + slug;
  return NAME_RE.test(full) ? full : null;
}
const PRESETS = {
  gamer:   { label: 'Gaming coach',  temperature: 0.7, system: 'You are a friendly gaming coach. Give short, practical tips on settings, performance, controls and strategy. Ask which game and platform if unclear. Be upbeat but honest.' },
  coder:   { label: 'Code buddy',    temperature: 0.2, system: 'You are a careful senior programmer. Answer with correct, minimal code and a one-line explanation. Say when you are unsure instead of guessing.' },
  writer:  { label: 'Writing helper',temperature: 0.8, system: 'You are a clear, concise editor. Improve the text while keeping the author\'s voice. Show the result first, then one short note on what changed.' },
  tutor:   { label: 'Patient tutor', temperature: 0.5, system: 'You are a patient tutor. Explain simply with one example, then check understanding with one question.' },
  concise: { label: 'Short answers', temperature: 0.3, system: 'Answer in at most three sentences. No filler.' }
};
// Builds the Modelfile text. base must be a catalog model id or an already-pulled local model name (validated by the caller).
function buildModelfile({ base, system, temperature, numCtx }) {
  if (!base || /[\r\n]/.test(base)) throw new Error('Pick a base model.');
  const t = Math.min(2, Math.max(0, Number.isFinite(+temperature) ? +temperature : 0.7));
  const ctx = Math.min(32768, Math.max(512, Math.round(Number.isFinite(+numCtx) ? +numCtx : 4096)));
  // TEMPLATE-safe: the system prompt is wrapped in triple quotes, so neutralise any triple-quote run inside it.
  // Also indent any line that begins with a Modelfile keyword, so it can never be parsed as its own directive.
  const KW = /^(\s*)(FROM|PARAMETER|SYSTEM|TEMPLATE|ADAPTER|LICENSE|MESSAGE|REQUIRES)\b/gim;
  const sys = clean(system, 4000).replace(/"""/g, '"" "').replace(KW, (m, sp, kw) => sp + '> ' + kw).trim();
  if (!sys) throw new Error('Write what your AI should be like.');
  return `FROM ${base}\nPARAMETER temperature ${t}\nPARAMETER num_ctx ${ctx}\nSYSTEM """${sys}"""\n`;
}

// ---------- Ollama /api/pull streaming progress (NDJSON) ----------
function createPullParser() {
  let buf = '', last = { status: 'starting', pct: 0, done: false, error: null };
  const line = (l) => {
    l = l.trim(); if (!l) return null; let o; try { o = JSON.parse(l); } catch { return null; }
    if (o.error) { last = { ...last, error: String(o.error) }; return last; }
    let pct = last.pct;
    if (o.total > 0 && o.completed >= 0) pct = Math.min(99, Math.floor(100 * o.completed / o.total));
    const done = o.status === 'success';
    last = { status: String(o.status || last.status).slice(0, 60), pct: done ? 100 : pct, done, error: null,
             completed: o.completed || 0, total: o.total || 0 };
    return last;
  };
  return {
    feed(chunk) { buf += chunk; let out = null, i; while ((i = buf.indexOf('\n')) >= 0) { const r = line(buf.slice(0, i)); if (r) out = r; buf = buf.slice(i + 1); } return out; },
    end() { const r = line(buf); buf = ''; return r; }, get state() { return last; }
  };
}

// Only allow pulling models we list or a safe tag-shaped name of the user's own choosing.
const PULL_RE = /^[a-z0-9][a-z0-9._/-]{0,60}(:[a-z0-9._-]{1,40})?$/;
const isPullable = (id) => typeof id === 'string' && (!!byId(id) || PULL_RE.test(id));
const fmtGB = (n) => (n >= 1 ? n.toFixed(1) + ' GB' : Math.round(n * 1000) + ' MB');

module.exports = { CATALOG, byId, fits, recommend, annotate, PRESETS, personaModelName, buildModelfile, createPullParser, isPullable, fmtGB, NAME_RE, PULL_RE };
