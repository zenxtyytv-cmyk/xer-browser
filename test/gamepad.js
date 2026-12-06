// Unit tests for the gamepad tester logic (pure functions).
const G = require('../src/renderer/gamepad.js');
let pass = 0, fail = 0; const check = (n, c) => { if (c) pass++; else { fail++; console.log('FAIL ' + n); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// names are treated as untrusted hardware text
check('cleanName neutralises angle brackets and control chars', G.cleanName('Xbox <script>alert(1)</script>\u0007 Pad') === 'Xbox script alert(1) /script Pad' && !/[<>]/.test(G.cleanName('<b>x</b>')));
check('cleanName caps length at 80', G.cleanName('x'.repeat(500)).length === 80);
check('cleanName falls back when empty/null', G.cleanName(null) === 'Unknown controller' && G.cleanName('   ') === 'Unknown controller' && G.cleanName('<>') === 'Unknown controller');
check('buttonName standard + fallback', G.buttonName(0) === 'A / Cross' && G.buttonName(16) === 'Home / Guide' && G.buttonName(40) === 'Button 40');

// sticks
let s = G.sticks([0.5, -0.5, 0, 1]);
check('sticks reads left x/y', s.left.x === 0.5 && s.left.y === -0.5);
check('sticks magnitude of (0.5,-0.5) ~ 0.707', Math.abs(s.left.mag - 0.707) < 0.001);
check('sticks right full down', s.right.y === 1 && s.right.mag === 1);
s = G.sticks([9, -9, NaN, 'abc']);
check('sticks clamp out-of-range values to -1..1', s.left.x === 1 && s.left.y === -1);
check('sticks treat NaN/garbage as 0', s.right.x === 0 && s.right.y === 0);
check('sticks handle missing axes (2-axis pad)', eq(G.sticks([0.2, 0.1]).right, { x: 0, y: 0, mag: 0 }));
check('sticks handle non-array', eq(G.sticks(null).left, { x: 0, y: 0, mag: 0 }));

// pressed buttons
const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })); btns[0].pressed = true; btns[7].value = 0.8; btns[6].value = 0.3;
const pr = G.pressedButtons(btns);
check('pressed finds A and the half-pulled right trigger', pr.length === 2 && pr[0].name === 'A / Cross' && pr[1].name === 'Right trigger' && pr[1].value === 0.8);
check('light trigger pull (30%) is not counted as pressed', !pr.some(b => b.name === 'Left trigger'));
check('pressed handles junk entries', G.pressedButtons([null, undefined, 5, { pressed: true }]).length === 1 && G.pressedButtons('x').length === 0);

// drift
const rest = (x, y, n = 60, jit = 0) => Array.from({ length: n }, (_, i) => [x + (i % 2 ? jit : -jit), y, 0, 0]);
let d = G.driftReport(rest(0, 0));
check('perfect centre = good, no drift', d.ok && d.overall === 'good' && /No drift/.test(d.text));
d = G.driftReport(rest(0.02, -0.02));
check('2% offset still good', d.overall === 'good');
d = G.driftReport(rest(0.09, 0));
check('9% offset = minor', d.overall === 'minor' && d.left.level === 'minor');
d = G.driftReport(rest(0.25, 0.1));
check('27% offset = drift detected', d.overall === 'drift' && /drift detected/i.test(d.text) && d.left.offset > 0.15);
check('suggested deadzone covers the offset and is capped at 30%', d.left.suggestedDeadzone >= d.left.offset && d.left.suggestedDeadzone <= 0.3);
d = G.driftReport(rest(0.9, 0.9));
check('huge offset caps deadzone suggestion at 30%', d.left.suggestedDeadzone === 0.3);
d = G.driftReport(rest(0, 0, 60, 0.08));
check('jitter alone (no lean) is flagged minor, not drift', d.overall === 'minor');
const rightDrift = Array.from({ length: 60 }, () => [0, 0, 0.3, 0.3]);
d = G.driftReport(rightDrift);
check('drift on the RIGHT stick is detected and left stays good', d.overall === 'drift' && d.right.level === 'drift' && d.left.level === 'good');
d = G.driftReport(rest(0, 0, 5));
check('too few samples refuses to judge', !d.ok && d.samples === 5);
check('driftReport survives garbage', !G.driftReport(null).ok && !G.driftReport('x').ok && !G.driftReport([1, 2, 3]).ok);

// coverage
let c = G.coverage([0, 1, 1, 2, 99, -1, 'a', 1.5], 17);
check('coverage counts unique valid indices only', c.tested === 3 && c.total === 17);
check('coverage lists untested names', c.missing.length === 14 && c.missing.includes('Start / Options') && !c.missing.includes('A / Cross'));
check('coverage all tested = none missing', G.coverage(Array.from({ length: 17 }, (_, i) => i), 17).missing.length === 0);
check('coverage handles zero/garbage count', G.coverage([0], 0).total === 0 && G.coverage(null, 'x').total === 0 && G.coverage([], 9999).total === 32);

console.log(`gamepad: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
