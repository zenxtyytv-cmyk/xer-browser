// Tests the Ollama client against a local fake Ollama server that speaks the real wire format.
const http = require('http');
const ollama = require('../src/main/ollama');
let f = 0; const ck = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) f++; };

const seen = []; // every request the client made
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    let b = {}; try { b = JSON.parse(body || '{}'); } catch {}
    seen.push({ method: req.method, url: req.url, body: b });
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/tags') return json(200, { models: [{ name: 'qwen2.5:3b', size: 1930000000, modified_at: 't' }, { name: 'xer-coach:latest', size: 1930000000 }] });
    if (req.url === '/api/version') return json(200, { version: '0.5.7' });
    if (req.url === '/api/delete') return b.model === 'missing:1b' ? json(404, { error: 'model not found' }) : json(200, {});
    if (req.url === '/api/create') return b.from === 'bad:base' ? json(400, { error: 'base model not found' }) : json(200, { status: 'success' });
    if (req.url === '/api/pull') {
      if (b.model === 'nope:1b') return json(404, { error: 'pull model manifest: file does not exist' });
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      if (b.model === 'hang:1b') { res.write('{"status":"pulling manifest"}\n'); return; } // never finishes
      if (b.model === 'cut:1b') { res.write('{"status":"pulling x","total":100,"completed":40}\n'); return setTimeout(() => res.destroy(), 40); } // a real cut happens after some data has arrived
      const lines = ['{"status":"pulling manifest"}\n', '{"status":"pulling aaa","total":1000,"completed":0}\n', '{"status":"pulling aaa","total":1000,"completed":500}\n',
        '{"status":"pulling aaa","total":1000,"completed":1000}\n', '{"status":"verifying sha256 digest"}\n', '{"status":"success"}\n'];
      // split lines mid-way across chunks to prove the parser copes with real network framing
      const all = lines.join(''); let i = 0; const tick = () => { if (i >= all.length) return res.end(); res.write(all.slice(i, i + 23)); i += 23; setTimeout(tick, 3); }; return tick();
    }
    json(404, { error: 'unknown route' });
  });
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const l = await ollama.list(base);
  ck('list returns models with sizeGB', l.length === 2 && l[0].sizeGB === 1.93);
  ck('list flags Xer personas', l[1].persona === true && l[0].persona === false);
  ck('version works', (await ollama.version(base)) === '0.5.7');

  const prog = []; const ok = await ollama.pull(base, 'qwen2.5:3b', s => prog.push(s));
  ck('pull resolves true on success', ok === true);
  ck('progress percentages only go up', prog.every((s, i) => i === 0 || s.pct >= prog[i - 1].pct));
  ck('progress reaches 50 mid-download', prog.some(s => s.pct === 50));
  ck('progress never says 100 before success', prog.filter(s => s.pct === 100).every(s => s.done));
  ck('last progress is done at 100', prog[prog.length - 1].done === true && prog[prog.length - 1].pct === 100);
  ck('pull sent the model name in the request body', seen.some(r => r.url === '/api/pull' && r.body.model === 'qwen2.5:3b' && r.body.stream === true));

  let err = ''; try { await ollama.pull(base, 'nope:1b'); } catch (e) { err = e.message; }
  ck('pull of a missing model gives the server\'s real error', /does not exist/.test(err));

  err = ''; try { await ollama.pull(base, 'a; drop all'); } catch (e) { err = e.message; }
  ck('invalid name rejected BEFORE any network call', /valid model name/.test(err) && !seen.some(r => r.body.model === 'a; drop all'));

  err = ''; try { await ollama.pull(base, 'cut:1b'); } catch (e) { err = e.message; }
  ck('connection cut mid-download is an error, not a fake success', /interrupted|did not finish/i.test(err));

  const ctl = new AbortController(); const t0 = Date.now(); err = '';
  setTimeout(() => ctl.abort(), 150);
  try { await ollama.pull(base, 'hang:1b', null, ctl.signal); } catch (e) { err = e.message; }
  ck('user cancel stops a stalled download quickly', /cancel/i.test(err) && Date.now() - t0 < 2000);

  err = ''; try { await ollama.pull('http://127.0.0.1:1', 'qwen2.5:3b'); } catch (e) { err = e.message; }
  ck('Ollama not running gives a friendly message', /Cannot reach Ollama/.test(err));

  ck('delete works', (await ollama.remove(base, 'qwen2.5:3b')) === true);
  err = ''; try { await ollama.remove(base, 'missing:1b'); } catch (e) { err = e.message; }
  ck('delete of unknown model reports the real error', /not found/.test(err));
  err = ''; try { await ollama.remove(base, '../../etc'); } catch (e) { err = e.message; }
  ck('delete rejects unsafe names without calling Ollama', /Invalid/.test(err) && !seen.some(r => r.body.model === '../../etc'));

  const name = await ollama.createPersona(base, { name: 'Gaming Coach', baseModel: 'qwen2.5:3b', system: 'Be a coach.', temperature: 0.6, numCtx: 4096 });
  ck('persona gets the xer- prefixed safe name', name === 'xer-gaming-coach');
  const cr = seen.filter(r => r.url === '/api/create').pop().body;
  ck('create request carries base, system and parameters', cr.model === 'xer-gaming-coach' && cr.from === 'qwen2.5:3b' && cr.system === 'Be a coach.' && cr.parameters.temperature === 0.6 && cr.parameters.num_ctx === 4096);
  ck('persona create is non-streaming', cr.stream === false);
  await ollama.createPersona(base, { name: 'x', baseModel: 'qwen2.5:3b', system: 'hi\nFROM evil\nSYSTEM z' });
  const inj = seen.filter(r => r.url === '/api/create').pop().body;
  ck('injected directive words are neutralised in the system text', !/^\s*FROM\b/im.test(inj.system) && !/^\s*SYSTEM\b/im.test(inj.system) && inj.system.includes('evil'));

  err = ''; try { await ollama.createPersona(base, { name: '', baseModel: 'qwen2.5:3b', system: 'x' }); } catch (e) { err = e.message; }
  ck('persona without a name rejected', /name/i.test(err));
  err = ''; try { await ollama.createPersona(base, { name: 'a', baseModel: 'qwen2.5:3b', system: '  ' }); } catch (e) { err = e.message; }
  ck('persona without instructions rejected', /what your AI should be like/i.test(err));
  err = ''; try { await ollama.createPersona(base, { name: 'a', baseModel: 'bad:base', system: 'x' }); } catch (e) { err = e.message; }
  ck('missing base model reports the server error', /base model not found/.test(err));

  server.close(); console.log(f ? f + ' FAILED' : 'ALL PASSED'); process.exit(f ? 1 : 0);
})().catch(e => { console.log('FAIL crash: ' + e.message); process.exit(1); });
