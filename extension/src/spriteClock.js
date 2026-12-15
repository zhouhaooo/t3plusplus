import { DEFAULT_SETTINGS } from "./config.js";

// One clock per window. Fixed rates wake on frame boundaries, even on a fast
// display. Only an on-screen blob set to "display" asks for animation frames.
// Pixel faces and badges keep their own (usually much slower) sprite timing.
const clocks = new Map();
const rates = new WeakMap();
const rateOf = (win) => rates.get(win) ?? DEFAULT_SETTINGS.sidebar.blobFps;
const PRUNE_MS = 10_000;
const SPRITES = [
  ["face", "--t3plus-bot-x", "faceAt"],
  ["badge", "--t3plus-badge-x", "badgeAt"],
];
const position = (index, frames) => `${((index / (frames - 1)) * 100).toFixed(3)}%`;
const moves = (s) => s?.frames > 1 && s.duration > 0;
const pace = (s) => (moves(s) ? { frames: s.frames, ms: (s.duration * 1000) / s.frames } : null);
const paced = (p, s) => (p === null ? !moves(s) : moves(s) && p.frames === s.frames && p.ms === (s.duration * 1000) / s.frames);

/** Change the sampling rate in place. Each gesture stays on the same timeline. */
export function setBlobFps(win, fps) {
  if (rateOf(win) === fps) return;
  rates.set(win, fps);
  clocks.get(win)?.wake();
}

function createClock(win) {
  const tracks = new Map();
  let timer = null;
  let frame = null;
  let waking = false;
  let lastTick = null;
  let motion;
  try {
    motion = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  } catch {
    // A window without media queries uses ordinary motion.
  }
  const observer = typeof win.IntersectionObserver === "function" ? new win.IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const t = tracks.get(target);
      if (!t) continue;
      if (!target.isConnected) {
        forget(target);
      } else if (t.shown !== isIntersecting) {
        t.shown = isIntersecting;
        if (isIntersecting) wake();
      }
    }
  }) : null;

  function cancel() {
    if (timer !== null) win.clearTimeout(timer);
    if (frame !== null) win.cancelAnimationFrame(frame);
    timer = frame = null;
  }
  function wake() {
    if (waking || !tracks.size) return;
    cancel();
    waking = true;
    timer = win.setTimeout(step, 0);
  }
  motion?.addEventListener?.("change", wake);
  win.document?.addEventListener?.("visibilitychange", wake);

  function forget(el) {
    tracks.delete(el);
    observer?.unobserve(el);
    for (const [, prop] of SPRITES) el.style.removeProperty(prop);
  }
  function stop() {
    cancel();
    motion?.removeEventListener?.("change", wake);
    win.document?.removeEventListener?.("visibilitychange", wake);
    for (const el of tracks.keys()) forget(el);
    clocks.delete(win);
  }

  // Paint a single track. A zero delay asks for the next display frame.
  function paint(el, t, { now, still, sampleAt, blobDelay }) {
    let next = Infinity;
    if (t.draw) {
      if (t.drawnAt !== sampleAt) {
        t.drawnAt = sampleAt;
        t.draw(sampleAt);
      }
      next = blobDelay;
    }
    for (const [name, prop, at] of SPRITES) {
      const track = t[name];
      if (!track) continue;
      const tick = still ? 0 : Math.floor(now / track.ms);
      const index = tick % track.frames;
      if (t[at] !== index) {
        t[at] = index;
        el.style.setProperty(prop, position(index, track.frames));
      }
      if (!still) next = Math.min(next, (tick + 1) * track.ms - now);
    }
    return next;
  }

  function step() {
    timer = frame = null;
    waking = false;
    const now = win.performance?.now?.() ?? Date.now();
    const hidden = win.document?.visibilityState === "hidden";
    const still = motion?.matches === true;
    const fps = rateOf(win);
    const match = fps === "display" && typeof win.requestAnimationFrame === "function";
    const period = 1000 / (fps === "display" ? 60 : fps);
    const tickAt = Math.floor(now / period) * period;
    const sampleAt = still ? 0 : match ? now : tickAt;
    const blobDelay = still ? Infinity : match ? 0 : tickAt + period - now;
    lastTick = { now, still, sampleAt, blobDelay };
    let next = Infinity;
    for (const [el, t] of tracks) {
      if (!el.isConnected) forget(el);
      else if (t.shown && !hidden) next = Math.min(next, paint(el, t, lastTick));
    }
    if (next === Infinity) lastTick = null;
    if (!tracks.size) stop();
    else if (match && next === 0) frame = win.requestAnimationFrame(step);
    // Detached elements can disappear without an observer report while off screen.
    else timer = win.setTimeout(step, next === Infinity ? PRUNE_MS : Math.max(4, next + 1));
  }

  function set(el, face, badge) {
    const known = tracks.get(el);
    const draw = face?.draw;
    if (!draw && !moves(face) && !moves(badge)) {
      if (known) forget(el);
      return;
    }
    if (known && known.draw === draw && paced(known.face, face) && paced(known.badge, badge)) return;
    const f = pace(face);
    const b = pace(badge);
    const kept = (key, was, is) => (known && was?.frames === is?.frames ? known[key] : -1);
    if (!f) el.style.removeProperty("--t3plus-bot-x");
    if (!b) el.style.removeProperty("--t3plus-badge-x");
    const track = {
      face: f, badge: b, faceAt: kept("faceAt", known?.face, f), badgeAt: kept("badgeAt", known?.badge, b),
      draw, drawnAt: null, shown: known?.shown ?? true,
    };
    tracks.set(el, track);
    // During a profile slide the incoming view replaces a moving copy. Start
    // at the same pose before the browser can paint a flash of frame zero.
    if (lastTick && track.shown && win.document?.visibilityState !== "hidden") paint(el, track, lastTick);
    if (!known) observer?.observe(el);
    wake();
  }
  return { tracks, set, wake, stop };
}

/** A sprite supplies { frames, duration } in seconds, a live face supplies draw(ms).
 *  A still face or null needs no clock. Repeated draws preserve the existing track. */
export function setSprite(el, face, badge) {
  const win = el.ownerDocument?.defaultView;
  if (!win) return;
  let clock = clocks.get(win);
  if (!clock) {
    if (!face?.draw && !moves(face) && !moves(badge)) return;
    clock = createClock(win);
    clocks.set(win, clock);
  }
  clock.set(el, face, badge);
}

/** Stop just the app's window, or all clocks for a complete teardown. */
export function stopSprites(win) {
  if (win) clocks.get(win)?.stop();
  else for (const clock of clocks.values()) clock.stop();
}

export function spriteCount() {
  let count = 0;
  for (const clock of clocks.values()) count += clock.tracks.size;
  return count;
}
