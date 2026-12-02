// Claude API client robustness against a fake server: node test/claudeapi.js
// claude.js needs Electron's safeStorage and app paths, so we stub the 'electron' module.
const Module = require('module'); const http = require('http'); const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xer-claude-'));
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === 'electron') return { app: { getPath: () => dir }, safeStorage: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString() } };
  return orig.call(this, req, ...a);
};
let pass = 0, fail = 0; const check = (n, ok) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n); } };
process.env.XER_CLAUDE_TIMEOUT_MS = '600';
const claude = require('../src/main/claude');
(async () => {
  let mode = 'ok', seen = null;
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { seen = { headers: req.headers, body: JSON.parse(b || '{}') };
    if (mode === 'hang') return;                       // never answers
    if (mode === 'html') { res.writeHead(502, { 'content-type': 'text/html' }); return res.end('<html>Bad gateway</html>'); }
    if (mode === 'html200') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>captive portal</html>'); }
    if (mode === 'err') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'invalid x-api-key' } })); }
    if (mode === 'shape') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"hello":1}'); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: 'Hi ' }, { type: 'text', text: 'there' }] })); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  process.env.XER_CLAUDE_URL = 'http://127.0.0.1:' + srv.address().port + '/v1/messages';
  const run = async (m) => { mode = m; try { return { text: await claude.ask({ messages: [{ role: 'user', content: 'x' }] }) }; } catch (e) { return { err: e.message }; } };

  check('no key: clear message', (await run('ok')).err.startsWith('No API key'));
  claude.saveKey('sk-test'); check('key saved and found', claude.hasKey());
  const ok = await run('ok');
  check('normal reply is joined', ok.text === 'Hi there');
  check('request carries key, version and capped history', seen.headers['x-api-key'] === 'sk-test' && seen.headers['anthropic-version'] === '2023-06-01' && seen.body.messages.length === 1);
  check('API error message is surfaced', (await run('err')).err === 'invalid x-api-key');
  const h = await run('html'); check('non-JSON error page gives a readable error, not a JSON parse failure', h.err === 'API error 502');
  const h2 = await run('html200'); check('200 with a non-JSON body (captive portal) is a readable error', h2.err === 'Claude sent an unexpected reply.');
  check('unexpected JSON shape is a readable error', (await run('shape')).err === 'Claude sent an unexpected reply.');
  const t0 = Date.now(); const hang = await run('hang');
  check('a silent server times out instead of hanging forever', /did not respond in time/.test(hang.err || '') && Date.now() - t0 < 5000);
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
  const down = await run('ok'); check('unreachable API gives a readable error', down.err === 'Cannot reach the Claude API. Check your connection.');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
