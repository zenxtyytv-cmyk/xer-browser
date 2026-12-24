// Per-tab audio state: which tabs are playing sound and which are muted.
// Pure logic with no Electron imports (same pattern as pins.js / groups.js),
// so it is unit-testable; main.js feeds it Chromium's media events and
// applies the mute decision to the tab's webContents.
class AudioState {
  constructor() { this.playing = new Set(); this.muted = new Set(); }

  isPlaying(id) { return this.playing.has(id); }
  isMuted(id) { return this.muted.has(id); }

  // Chromium says a tab started or stopped making sound. Returns whether anything changed,
  // so the caller only repaints the tab strip on real transitions.
  setPlaying(id, on) {
    const had = this.playing.has(id);
    if (on) this.playing.add(id); else this.playing.delete(id);
    return had !== !!on;
  }

  // Toggle mute for a tab id. Returns the new muted state.
  toggleMute(id) {
    if (this.muted.has(id)) { this.muted.delete(id); return false; }
    this.muted.add(id); return true;
  }

  unmute(id) { this.muted.delete(id); }

  // A muted tab that stopped playing still counts as muted, so the tab strip can offer
  // "Unmute" instead of silently forgetting the choice (Firefox behaves the same way).
  status(id) { return { audible: this.isPlaying(id), muted: this.isMuted(id) }; }

  // Drop ids that no longer exist (closed tabs) from both sets.
  prune(knownIds) {
    const known = new Set(knownIds);
    for (const id of this.playing) if (!known.has(id)) this.playing.delete(id);
    for (const id of this.muted) if (!known.has(id)) this.muted.delete(id);
  }
}
module.exports = { AudioState };
