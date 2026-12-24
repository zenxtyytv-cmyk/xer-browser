// Tab audio (speaker indicator + mute/unmute) unit test: node test/tabmute.js
let fails = 0; const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const { AudioState } = require('../src/main/tabmute');

// --- 1. starts silent and unmuted ---
const a = new AudioState();
check('starts not playing', a.isPlaying(1) === false);
check('starts not muted', a.isMuted(1) === false);
check('status starts silent', JSON.stringify(a.status(1)) === '{"audible":false,"muted":false}');

// --- 2. playback transitions ---
check('first start reports a change', a.setPlaying(1, true) === true);
check('isPlaying after start', a.isPlaying(1) === true);
check('repeated start reports no change', a.setPlaying(1, true) === false);
check('stop reports a change', a.setPlaying(1, false) === true);
check('isPlaying after stop', a.isPlaying(1) === false);
check('repeated stop reports no change', a.setPlaying(1, false) === false);

// --- 3. mute toggle ---
check('toggleMute mutes and returns new state', a.toggleMute(1) === true && a.isMuted(1) === true);
check('toggleMute unmutes', a.toggleMute(1) === false && a.isMuted(1) === false);
check('unmute on unmuted tab is a no-op', (a.unmute(1), a.isMuted(1) === false));

// --- 4. mute survives playback pausing (like Firefox) ---
a.toggleMute(2); a.setPlaying(2, true); a.setPlaying(2, false);
check('muted tab stays muted after playback stops', a.isMuted(2) === true);
check('status of silent muted tab', JSON.stringify(a.status(2)) === '{"audible":false,"muted":true}');
check('status of playing unmuted tab', (a.setPlaying(3, true), JSON.stringify(a.status(3)) === '{"audible":true,"muted":false}'));

// --- 5. states are per-tab ---
check('muting one tab does not mute another', a.isMuted(1) === false && a.isMuted(2) === true);
check('playing one tab does not mark another', a.isPlaying(2) === false && a.isPlaying(3) === true);

// --- 6. prune drops closed tabs from both sets ---
a.prune([2]);
check('prune drops closed playing tab', a.isPlaying(3) === false);
check('prune keeps open muted tab', a.isMuted(2) === true);

// --- 7. wiring: main, preload and renderer all know about mute ---
const fs = require('fs'), path = require('path');
const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
const preload = fs.readFileSync(path.join(__dirname, '../src/main/preload.js'), 'utf8');
const appjs = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
check('main tracks Chromium media events', main.includes('media-started-playing') && main.includes('media-paused'));
check('main applies mute to the tab', main.includes('setAudioMuted'));
check('preload exposes muteTab', preload.includes("muteTab: inv('tab:mute')"));
check('tab menu offers mute/unmute', appjs.includes("'Unmute tab' : 'Mute tab'"));

console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
