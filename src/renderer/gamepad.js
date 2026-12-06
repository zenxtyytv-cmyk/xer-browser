// Gamepad tester logic. Pure functions (no DOM, no Electron) so they are fully unit tested.
// Works on snapshots shaped like the browser Gamepad API: { id, index, mapping, buttons:[{pressed,value}], axes:[number] }.
(function (root) {
  // Standard-mapping button names (https://w3c.github.io/gamepad/#remapping), in index order.
  const BUTTON_NAMES = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'Left bumper', 'Right bumper', 'Left trigger', 'Right trigger',
    'Back / Share', 'Start / Options', 'Left stick click', 'Right stick click', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home / Guide'];
  const DEADZONE_OK = 0.05;       // resting stick within 5% of centre is healthy
  const DEADZONE_WARN = 0.15;     // beyond 15% the stick is drifting enough to move a character on its own

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v) => (Number.isFinite(+v) ? +v : 0);

  // Strip control characters and cap the length: the controller name comes from hardware, so never trust it as markup.
  function cleanName(id) {
    return String(id == null ? 'Unknown controller' : id).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Unknown controller';
  }
  const buttonName = (i) => BUTTON_NAMES[i] || 'Button ' + i;

  // Two sticks = axes [0,1] and [2,3]. Returns x/y in -1..1 and the distance from centre.
  function sticks(axes) {
    const a = (Array.isArray(axes) ? axes : []).map(num);
    const mk = (x, y) => { const cx = clamp(num(x), -1, 1), cy = clamp(num(y), -1, 1); return { x: +cx.toFixed(3), y: +cy.toFixed(3), mag: +Math.min(1.414, Math.hypot(cx, cy)).toFixed(3) }; };
    return { left: mk(a[0], a[1]), right: mk(a[2], a[3]) };
  }

  // Which buttons are down, by name.
  function pressedButtons(buttons) {
    const out = [];
    (Array.isArray(buttons) ? buttons : []).forEach((b, i) => { if (b && (b.pressed || num(b.value) > 0.5)) out.push({ index: i, name: buttonName(i), value: +clamp(num(b.value) || 1, 0, 1).toFixed(2) }); });
    return out;
  }

  // Stick drift: collect resting samples (user lets go of the sticks), then judge the average offset and the wobble.
  // samples = array of axes arrays taken while the sticks were untouched.
  function driftReport(samples) {
    const list = (Array.isArray(samples) ? samples : []).filter(Array.isArray);
    if (list.length < 20) return { ok: false, samples: list.length, text: 'Not enough readings yet. Keep your hands off the sticks for a couple of seconds.' };
    const stick = (xi, yi) => {
      const xs = list.map(s => num(s[xi])), ys = list.map(s => num(s[yi]));
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      const offset = Math.hypot(mx, my);                                                // constant lean away from centre
      const wobble = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); // how much it jitters while resting
      const level = offset > DEADZONE_WARN ? 'drift' : offset > DEADZONE_OK || wobble > 0.1 ? 'minor' : 'good';
      // a deadzone just big enough to hide the resting offset, with a little margin, rounded up to whole percent
      const suggest = Math.min(0.3, Math.ceil((offset + wobble / 2 + 0.01) * 100) / 100);
      return { offset: +offset.toFixed(3), wobble: +wobble.toFixed(3), level, suggestedDeadzone: +suggest.toFixed(2) };
    };
    const left = stick(0, 1), right = stick(2, 3);
    const rank = { good: 0, minor: 1, drift: 2 };
    const worst = rank[left.level] >= rank[right.level] ? left : right;
    const text = worst.level === 'drift' ? 'Stick drift detected: a stick rests well off centre. In games, set a deadzone of about ' + Math.round(worst.suggestedDeadzone * 100) + '% or clean/replace the stick.'
      : worst.level === 'minor' ? 'Slight offset or jitter at rest. Fine for most games; a ' + Math.round(worst.suggestedDeadzone * 100) + '% deadzone will hide it.'
      : 'Both sticks rest at the centre. No drift.';
    return { ok: true, samples: list.length, left, right, overall: worst.level, text };
  }

  // Track which buttons have ever been pressed so the tester can show "tested 12 of 17".
  function coverage(seen, buttonCount) {
    const n = clamp(Math.floor(num(buttonCount)), 0, 32);
    const set = new Set((Array.isArray(seen) ? seen : []).filter(i => Number.isInteger(i) && i >= 0 && i < n));
    return { tested: set.size, total: n, missing: Array.from({ length: n }, (_, i) => i).filter(i => !set.has(i)).map(buttonName) };
  }

  const api = { BUTTON_NAMES, DEADZONE_OK, DEADZONE_WARN, cleanName, buttonName, sticks, pressedButtons, driftReport, coverage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.XerGamepad = api;
})(typeof window !== 'undefined' ? window : globalThis);
