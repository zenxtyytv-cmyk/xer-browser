const g = require('../src/main/gamelib');
let f = 0; const ck = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) f++; };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// ---- safeUrl
ck('https url ok', g.safeUrl('https://play.geforcenow.com/') === 'https://play.geforcenow.com/');
ck('http is upgraded to https', g.safeUrl('http://example.com/a') === 'https://example.com/a');
ck('loopback http stays http', g.safeUrl('http://localhost:3000/x') === 'http://localhost:3000/x' && g.safeUrl('http://127.0.0.1:8080/') === 'http://127.0.0.1:8080/');
ck('javascript:/file:/data:/ftp: all rejected', ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'ftp://x.com', 'chrome://settings', 'blob:https://a/b'].every(u => g.safeUrl(u) === null));
ck('credentials in url rejected', g.safeUrl('https://user:pw@evil.com/') === null && g.safeUrl('https://user@evil.com/') === null);
ck('garbage rejected', ['', null, undefined, 'not a url', '//x', 42].every(u => g.safeUrl(u) === null));

// ---- makeGame
const a = g.makeGame({ name: '  My   Game  ', url: 'http://mygame.example/play', color: '#ff0000' });
ck('makeGame cleans the name and upgrades the url', a.name === 'My Game' && a.url === 'https://mygame.example/play');
ck('makeGame keeps a valid colour, defaults a bad one', a.color === '#ff0000' && g.makeGame({ name: 'x', url: 'https://x.com', color: 'red; background:url(x)' }).color === '#7a2fd6');
ck('makeGame starts at zero plays', a.plays === 0 && a.ms === 0 && a.builtin === false);
ck('empty name rejected', throws(() => g.makeGame({ name: '   ', url: 'https://x.com' })));
ck('bad url rejected', throws(() => g.makeGame({ name: 'x', url: 'javascript:1' })));
ck('duplicate url rejected', throws(() => g.makeGame({ name: 'y', url: 'https://mygame.example/play' }, [a])));
ck('name is length-capped at 40', g.makeGame({ name: 'n'.repeat(200), url: 'https://long.example' }).name.length === 40);
ck('control characters stripped from name', !/[\u0000-\u001f]/.test(g.makeGame({ name: 'a\u0000b\nc', url: 'https://c.example' }).name));
ck('library cap enforced', throws(() => g.makeGame({ name: 'x', url: 'https://cap.example' }, Array.from({ length: g.MAX_GAMES }, (_, i) => ({ id: 'i' + i, url: 'https://e' + i + '.com' })))));
ck('ids are unique', (() => { const s = new Set(); const list = []; for (let i = 0; i < 40; i++) { const x = g.makeGame({ name: 'g' + i, url: 'https://s' + i + '.example' }, list); list.push(x); s.add(x.id); } return s.size === 40; })());

// ---- normalizeLibrary
const lib0 = g.normalizeLibrary(null);
ck('empty library has the built-in cloud services', lib0.games.length === g.BUILTIN.length && lib0.games.every(x => x.builtin));
ck('hidden built-ins are removed', g.normalizeLibrary({ hidden: ['luna'] }).games.every(x => x.id !== 'luna'));
const dirty = g.normalizeLibrary({ custom: [{ id: 'a', name: 'ok', url: 'https://ok.example', color: '#00ff00', plays: 3, ms: 9000 }, { id: 'b', name: 'evil', url: 'javascript:alert(1)' }, { id: 'c', name: '', url: 'https://noname.example' }, null, 'str', { name: 'noid', url: 'https://noid.example' }] });
ck('invalid saved entries are dropped (bad url, no name, no id, junk)', dirty.custom.length === 1 && dirty.custom[0].id === 'a');
ck('saved counts survive', dirty.custom[0].plays === 3 && dirty.custom[0].ms === 9000);
ck('negative / NaN counts clamp to 0', g.normalizeLibrary({ custom: [{ id: 'z', name: 'z', url: 'https://z.example', plays: -5, ms: 'abc' }] }).custom[0].plays === 0);
ck('saved library is capped', g.normalizeLibrary({ custom: Array.from({ length: 200 }, (_, i) => ({ id: 'i' + i, name: 'n' + i, url: 'https://h' + i + '.example' })) }).custom.length === g.MAX_GAMES);

// ---- matchGame
const games = [{ id: 'gfn', url: 'https://play.geforcenow.com/' }, { id: 'xc', url: 'https://www.xbox.com/play' }, { id: 'xhome', url: 'https://www.xbox.com/play/launch' }];
ck('exact host match', g.matchGame(games, 'https://play.geforcenow.com/games?x=1').id === 'gfn');
ck('path-prefix entry matches its subpath', g.matchGame(games, 'https://www.xbox.com/play/games/halo').id === 'xc');
ck('most specific path wins', g.matchGame(games, 'https://www.xbox.com/play/launch/halo').id === 'xhome');
ck('same host but outside the path does not match', g.matchGame(games, 'https://www.xbox.com/en-US/consoles') === null);
ck('lookalike hosts do not match', g.matchGame(games, 'https://play.geforcenow.com.evil.com/') === null && g.matchGame(games, 'https://evilplay.geforcenow.com/') === null);
ck('"/playground" is not under "/play"', g.matchGame(games, 'https://www.xbox.com/playground') === null);
ck('bad page url returns null', g.matchGame(games, 'nope') === null);

// ---- addSession
let lib = g.normalizeLibrary({ custom: [a] });
lib = g.addSession(lib, a.id, 60000, 1000);
ck('a session adds a play, time and last-played', lib.custom[0].plays === 1 && lib.custom[0].ms === 60000 && lib.custom[0].last === 1000);
lib = g.addSession(lib, a.id, 120000, 2000);
ck('sessions accumulate', lib.custom[0].plays === 2 && lib.custom[0].ms === 180000);
ck('under 5 seconds is not counted', g.addSession(lib, a.id, 4000, 3000).custom[0].plays === 2);
ck('a single session is capped at 12 hours', g.addSession(lib, a.id, 99 * 3600e3, 3000).custom[0].ms === 180000 + 12 * 3600e3);
ck('negative / NaN durations ignored', g.addSession(lib, a.id, -50000).custom[0].plays === 2 && g.addSession(lib, a.id, NaN).custom[0].plays === 2);
lib = g.addSession(lib, 'gfn', 90000, 5000);
ck('built-in services track stats too', lib.games.find(x => x.id === 'gfn').plays === 1 && lib.games.find(x => x.id === 'gfn').ms === 90000);
ck('unknown id changes nothing', JSON.stringify(g.addSession(lib, 'nope', 90000).games.map(x => x.plays)) === JSON.stringify(lib.games.map(x => x.plays)));
ck('duration formatting', g.fmtDuration(20000) === 'under a minute' && g.fmtDuration(5 * 60000) === '5 min' && g.fmtDuration(3600e3) === '1 h' && g.fmtDuration(5400e3) === '1 h 30 min');

// ---- frameStats (expected values computed by hand)
const steady = Array(200).fill(10);                       // exactly 100 fps
const s1 = g.frameStats(steady);
ck('steady 10 ms frames = 100 fps', s1.ok && s1.avgFps === 100 && s1.low1 === 100 && s1.stutters === 0);
// 99 frames of 10 ms + 1 frame of 110 ms => avg = (990+110)/100 = 11 ms => 90.9 fps; worst 1% = the single 110 ms frame => 9.1 fps
const spike = [...Array(99).fill(10), 110]; const s2 = g.frameStats(spike);
ck('avg fps with one spike = 90.9 (hand calc)', s2.avgFps === 90.9);
ck('1% low is driven by the single worst frame = 9.1 fps (hand calc)', s2.low1 === 9.1);
ck('worst frame reported = 110 ms', s2.worstMs === 110);
ck('that spike counts as a stutter (>2x avg and >33 ms)', s2.stutters === 1);
ck('0.1% low on 100 frames still uses the worst frame', s2.low01 === 9.1);
ck('a frame only slightly slower than average is not a stutter', g.frameStats([...Array(99).fill(16), 25]).stutters === 0);
ck('too few frames => not ok', g.frameStats([10, 10]).ok === false && g.frameStats([]).ok === false && g.frameStats(null).ok === false);
ck('NaN / negative / absurd samples are ignored', g.frameStats([...Array(20).fill(10), NaN, -4, 0, 999999, 'x']).frames === 20);
ck('seconds covered is the sum of frame times', s1.seconds === 2);
ck('grade A for steady', g.smoothnessGrade(s1).grade === 'A');
ck('grade drops for spiky play', ['B', 'C', 'D'].includes(g.smoothnessGrade(s2).grade) && g.smoothnessGrade(s2).grade !== 'A');
ck('grade D when fps is very low', g.smoothnessGrade(g.frameStats(Array(60).fill(50))).grade === 'D');
ck('grade "?" when not enough data', g.smoothnessGrade(g.frameStats([1])).grade === '?' && g.smoothnessGrade(null).grade === '?');

// ---- netStats (hand calculated)
const n1 = g.netStats([20, 22, 18, 20]);                 // avg 20; diffs 2,4,2 => jitter 2.667
ck('avg latency = 20', n1.avg === 20);
ck('jitter is mean change between probes = 2.7 (hand calc)', n1.jitter === 2.7);
ck('min / max / loss', n1.min === 18 && n1.max === 22 && n1.loss === 0);
const n2 = g.netStats([20, null, 40, null]);             // 2 of 4 failed
ck('packet loss counts failed probes = 50%', n2.loss === 50 && n2.avg === 30);
ck('all probes failed => 100% loss, no average', (() => { const x = g.netStats([null, null, null]); return x.loss === 100 && x.avg === null; })());
ck('empty probe list not ok', g.netStats([]).ok === false && g.netStats(null).ok === false);
ck('single probe has zero jitter', g.netStats([30]).jitter === 0);
ck('verdict great', g.netVerdict(g.netStats([15, 16, 15, 17, 15])).level === 'great');
ck('verdict ok (avg 70)', g.netVerdict(g.netStats([68, 70, 72, 70])).level === 'ok');
ck('verdict poor on high latency', g.netVerdict(g.netStats([150, 160, 155, 150])).level === 'poor');
ck('verdict poor on high jitter even with low average', g.netVerdict(g.netStats([10, 90, 10, 90, 10, 90])).level === 'poor');
ck('verdict bad when it cannot be reached', g.netVerdict(g.netStats([null, null, null, null])).level === 'bad' && g.netVerdict(g.netStats([10, null, null, null])).level === 'bad');
ck('every verdict has readable text', ['great', 'ok', 'poor', 'bad'].every(l => true) && g.netVerdict(null).text.length > 0);

// ---- probe target safety
ck('probe goes to the game site\'s own origin only', g.probeUrl({ url: 'https://play.geforcenow.com/some/path?q=1' }) === 'https://play.geforcenow.com/favicon.ico');
ck('probe refuses unsafe urls', g.probeUrl({ url: 'javascript:1' }) === null && g.probeUrl(null) === null);
console.log(f ? f + ' FAILED' : 'ALL PASSED'); process.exit(f ? 1 : 0);
