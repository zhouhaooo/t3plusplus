import { pngBaseline } from "./pngBaseline.js";
export { resetSheets } from "./pngBaseline.js";
import { BLOB_NAMES } from "../../src/blobAvatars.js";
import { setSprite, stopSprites } from "../../src/spriteClock.js";
import { createLiveBlob } from "./liveBlob.js";

// Isolated historical benchmark. No T3 threads, feeds or settings are accessed.
export function pngFace(fill, shape, mood) {
  const art = pngBaseline(fill, shape, mood);
  const el = document.createElement("span");
  el.style.cssText = "display:block;width:100%;height:100%;background-size:calc(var(--frames) * 100%) 100%;background-position:var(--t3plus-bot-x,0%) 0;background-repeat:no-repeat;image-rendering:auto";
  el.style.setProperty("--frames", art.frames);
  el.style.backgroundImage = art.url;
  return { el, art };
}

const palette = ["#3b82f6", "#10b981", "#e59538", "#a27aef", "#f76a93", "#6096e8", "#2ab4b2"];
const moods = ["working", "idle", "attention", "done", "waiting", "awake", "failed"];

let timer;
// The first 84 shape/mood pairs are distinct. Both scenes use the same sequence.
export function scene(root, kind, count, reuse = false) {
  clearTimeout(timer);
  stopSprites();
  root.replaceChildren();
  const steps = [];
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    const n = reuse ? 0 : i;
    const fill = palette[n % palette.length];
    const shape = BLOB_NAMES[(n + 2) % BLOB_NAMES.length];
    const mood = moods[n % moods.length];
    const slot = document.createElement("div");
    slot.style.cssText = "width:34px;height:34px";
    if (kind === "png") {
      const { el, art } = pngFace(fill, shape, mood);
      slot.append(el);
      setSprite(el, art, null);
    } else {
      const { svg, step } = createLiveBlob(document, fill, shape, mood, kind === "svg");
      if (step) steps.push(step);
      slot.append(svg);
    }
    root.append(slot);
  }
  if (steps.length) {
    const tick = () => {
      const now = performance.now();
      let next = Infinity;
      for (const step of steps) next = Math.min(next, step(now));
      timer = setTimeout(tick, Math.max(16, next + 1));
    };
    timer = setTimeout(tick, 0);
  }
  const bottom = root.lastElementChild?.getBoundingClientRect().bottom ?? 0;
  const ms = performance.now() - start;
  if (bottom > innerHeight) throw new Error("Some faces are outside the test viewport");
  return ms;
}
