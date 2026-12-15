import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setBlobFps, setSprite, spriteCount, stopSprites } from "../src/spriteClock.js";

// The sprite clock on a fake window: its timers run by hand, an IntersectionObserver
// whose reports the test makes, and a reduced-motion query the test can turn.
function fakeWindow() {
  let now = 0;
  const timers = [];
  const observers = [];
  const motion = Object.assign(new EventTarget(), { matches: false });
  let mediaQueries = 0;
  const win = {
    performance: { now: () => now },
    setTimeout: (fn, ms) => timers.push({ fn, ms, at: now + ms }),
    clearTimeout: (id) => {
      if (timers[id - 1]) timers[id - 1].fn = null;
    },
    matchMedia: () => ((mediaQueries += 1), motion),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    IntersectionObserver: class {
      constructor(callback) {
        this.callback = callback;
        this.targets = new Set();
        observers.push(this);
      }
      observe(el) {
        this.targets.add(el);
      }
      unobserve(el) {
        this.targets.delete(el);
      }
    },
  };
  const el = () => {
    const props = new Map();
    return { isConnected: true, props, style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) }, ownerDocument: { defaultView: win } };
  };
  return {
    win,
    el,
    motion,
    observers,
    mediaQueries: () => mediaQueries,
    pending: () => timers.filter((t) => t.fn),
    /** Runs the clock `ms` on, its timers as they fall due. */
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.fn && t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        const fn = due.fn;
        due.fn = null;
        fn();
      }
      now = end;
    },
    /** The observer reports these elements on or off screen. */
    report(entries) {
      observers[0].callback(entries.map(([target, isIntersecting]) => ({ target, isIntersecting })));
    },
  };
}

const WORKING = { frames: 8, duration: 1.6 }; // a frame every 200 ms

beforeEach(() => stopSprites());

test("one clock samples all live faces at the selected rate and leaves pixel timing alone", () => {
  for (const fps of [12, 30, 60]) {
    const w = fakeWindow();
    if (fps !== 12) setBlobFps(w.win, fps);
    w.win.requestAnimationFrame = () => assert.fail("fixed rates should sleep until their next tick");
    const first = [], second = [];
    const pixel = w.el();
    setSprite(w.el(), { draw: (ms) => first.push(ms) }, null);
    setSprite(w.el(), { draw: (ms) => second.push(ms) }, null);
    setSprite(pixel, WORKING, WORKING);
    w.advance(999);
    assert.deepEqual(first, Array.from({ length: fps }, (_, i) => i * (1000 / fps)));
    assert.deepEqual(second, first);
    assert.equal(pixel.props.get("--t3plus-bot-x"), "57.143%");
    assert.equal(pixel.props.get("--t3plus-badge-x"), "57.143%");
    assert.equal(w.pending().length, 1);
    stopSprites(w.win);
    assert.equal(w.pending().length, 0);
  }
});

test("matching the display uses animation frames only while visible and motion is allowed", () => {
  const w = fakeWindow();
  const el = w.el();
  const samples = [];
  w.win.requestAnimationFrame = (fn) => w.win.setTimeout(fn, 8);
  w.win.cancelAnimationFrame = w.win.clearTimeout;
  setSprite(el, { draw: (ms) => samples.push(ms) }, null);
  w.advance(20);
  assert.deepEqual(samples, [0]);
  setBlobFps(w.win, "display");
  w.advance(24);
  assert.deepEqual(samples, [0, 20, 28, 36, 44]);
  w.report([[el, false]]);
  w.advance(120);
  assert.equal(samples.at(-1), 44);
  assert.equal(w.pending()[0].ms, 10_000);
  w.report([[el, true]]);
  w.advance(0);
  assert.equal(samples.at(-1), 164);
  const visibility = (state) => {
    w.win.document.visibilityState = state;
    w.win.document.dispatchEvent(new Event("visibilitychange"));
  };
  visibility("hidden");
  w.advance(100);
  assert.equal(samples.at(-1), 164);
  visibility("visible");
  w.advance(0);
  assert.equal(samples.at(-1), 264);
  w.motion.matches = true;
  w.motion.dispatchEvent(new Event("change"));
  w.advance(100);
  assert.equal(samples.at(-1), 0);
  assert.equal(w.pending()[0].ms, 10_000);
  w.motion.matches = false;
  w.motion.dispatchEvent(new Event("change"));
  w.advance(0);
  assert.equal(samples.at(-1), 364);
  setBlobFps(w.win, 12);
  w.advance(100);
  assert.equal(samples.at(-1), 5 * (1000 / 12));
  assert.equal(w.pending().length, 1, "no animation frame left over from matching the display");
  stopSprites(w.win);
  visibility("visible");
  assert.equal(w.pending().length, 0);
});

test("frame rate and teardown are independent for each window", () => {
  const a = fakeWindow(), b = fakeWindow();
  const first = [], second = [];
  setBlobFps(a.win, 60);
  setSprite(a.el(), { draw: (ms) => first.push(ms) }, null);
  setSprite(b.el(), { draw: (ms) => second.push(ms) }, null);
  a.advance(999);
  b.advance(999);
  assert.equal(first.length, 60);
  assert.equal(second.length, 12);
  stopSprites(a.win);
  b.advance(1000);
  assert.equal(second.length, 24);
  assert.equal(spriteCount(), 1);
  stopSprites(b.win);
});

test("sprite clock: a face off screen (scrolled away, a hidden profile's, under the Status view) is not stepped, and the clock sleeps while none on screen moves", () => {
  const w = fakeWindow();
  const shown = w.el();
  const hidden = w.el();
  setSprite(shown, WORKING, null);
  setSprite(hidden, WORKING, null);
  assert.equal(w.observers.length, 1, "one observer for the window");
  assert.deepEqual([...w.observers[0].targets], [shown, hidden], "each face watched");
  w.advance(16);
  assert.equal(hidden.props.get("--t3plus-bot-x"), "0.000%", "on screen until said otherwise");
  w.report([[hidden, false]]);
  w.advance(400);
  assert.equal(shown.props.get("--t3plus-bot-x"), "28.571%", "the one on screen moves");
  assert.equal(hidden.props.get("--t3plus-bot-x"), "0.000%", "the one off screen keeps its frame");
  w.report([[shown, false]]);
  w.advance(200);
  const writes = shown.props.get("--t3plus-bot-x");
  w.advance(5000);
  assert.equal(shown.props.get("--t3plus-bot-x"), writes, "nothing on screen: nothing stepped");
  assert.ok(w.pending().every((t) => t.ms >= 10_000), "and no wake but a slow look now and then");
  // Back on screen: on its frame of the moment at once, and moving again.
  w.report([[hidden, true]]);
  w.advance(0);
  assert.equal(hidden.props.get("--t3plus-bot-x"), "57.143%", "at 5616 ms: the 28th frame step, frame 4 of 8");
  w.advance(200);
  assert.equal(hidden.props.get("--t3plus-bot-x"), "71.429%");
  stopSprites();
  assert.equal(w.observers[0].targets.size, 0, "stopped: nothing watched");
  assert.equal(hidden.props.has("--t3plus-bot-x"), false, "and back on its first frame");
});

test("sprite clock: a face that leaves the page off screen is let go of at the next slow look; one on screen as soon as it is reported gone", () => {
  const w = fakeWindow();
  const a = w.el();
  const b = w.el();
  setSprite(a, WORKING, null);
  setSprite(b, WORKING, null);
  w.advance(16);
  w.report([[a, false], [b, false]]);
  w.advance(400);
  a.isConnected = false; // T3 took the sidebar down with it in a hidden folder: no report comes
  w.advance(10_000);
  assert.equal(spriteCount(), 1, "the slow look let go of it");
  assert.equal(w.observers[0].targets.has(a), false);
  w.report([[b, true]]);
  b.isConnected = false;
  w.report([[b, false]]);
  assert.equal(spriteCount(), 0, "reported off the page: let go at once");
  assert.equal(w.pending().length, 1, "the pending look finds nothing and stops");
  w.advance(10_000);
  assert.equal(w.pending().length, 0);
  stopSprites();
});

test("sprite clock: telling it the same sprite again costs nothing; reduced motion holds every face on its first frame until it is lifted", () => {
  const w = fakeWindow();
  const face = w.el();
  setSprite(face, WORKING, null);
  w.advance(16);
  w.advance(600);
  const asked = w.mediaQueries();
  const timers = w.pending().length;
  for (let i = 0; i < 50; i += 1) setSprite(face, { ...WORKING }, null);
  assert.equal(w.pending().length, timers, "no wake asked for");
  assert.equal(face.props.get("--t3plus-bot-x"), "42.857%", "its place kept");
  w.motion.matches = true;
  w.advance(200);
  assert.equal(face.props.get("--t3plus-bot-x"), "0.000%", "reduced motion: the first frame");
  w.advance(5000);
  assert.equal(face.props.get("--t3plus-bot-x"), "0.000%", "and no other");
  assert.equal(w.mediaQueries(), asked, "one media query for the window, asked again and again");
  w.motion.matches = false;
  w.advance(10_000);
  assert.notEqual(face.props.get("--t3plus-bot-x"), "0.000%", "moving again once it is lifted");
  stopSprites();
});
