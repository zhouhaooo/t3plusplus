import { blobRig } from "../../src/blobAvatars.js";

// One path and two eyes. Transform lengths are in the SVG's 24-unit viewBox.
// Complete the loop explicitly, including interpolation back to pose zero.
const tracks = new Map();
function keyframes(rig) {
  const key = rig.name + ":" + rig.mood;
  if (tracks.has(key)) return tracks.get(key);
  const poses = rig.poses();
  poses.push(poses[0]);
  const body = poses.map((p) => ({
    transform: `translate(${p.tx}px, ${p.ty}px) scale(${p.sx}, ${p.sy}) translate(12px, 21.5px) rotate(${p.sway}deg) translate(-12px, -21.5px)`,
  }));
  const eye = poses.map((p) => ({
    transform: `translate(${p.ox}px, ${p.oy}px) rotate(${rig.tilt}deg) scale(${p.esx}, ${p.esy})`,
  }));
  const frames = { body, eye };
  tracks.set(key, frames);
  return frames;
}

export function createLiveBlob(doc, fill, shape, mood, smooth = true) {
  const rig = blobRig(fill, shape, mood);
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "display:block;width:100%;height:100%;pointer-events:none";
  // Each eye has its own origin. Blinks and stretches preserve the eye spacing.
  const radians = rig.tilt * Math.PI / 180;
  const eye = (x) => `<g transform="translate(${x * Math.cos(radians)} ${x * Math.sin(radians)})"><g fill="${rig.ink}">${rig.eye}</g></g>`;
  svg.innerHTML = `<g><path d="${rig.outline}"/>${eye(-rig.gap / 2)}${eye(rig.gap / 2)}</g>`;
  const body = svg.firstElementChild;
  body.firstElementChild.setAttribute("fill", rig.body);
  const frames = keyframes(rig);
  const left = body.children[1].firstElementChild;
  const right = body.children[2].firstElementChild;
  const { duration, offset } = rig;
  const count = frames.body.length - 1;
  const start = Math.round(offset * count);
  if (smooth) {
    const timing = { duration, iterations: Infinity, delay: -duration * offset };
    const animations = [body.animate(frames.body, timing), left.animate(frames.eye, timing), right.animate(frames.eye, timing)];
    return { svg, animations };
  }

  // Sample exactly the same poses as the PNG clock, without a continuous
  // animation running at the monitor refresh rate between those poses.
  let previous;
  function step(ms) {
    const tick = Math.floor(ms / (duration / count));
    const index = (tick + start) % count;
    if (previous !== index) {
      body.style.transform = frames.body[index].transform;
      left.style.transform = right.style.transform = frames.eye[index].transform;
      previous = index;
    }
    return (tick + 1) * (duration / count) - ms;
  }
  step(0);
  return { svg, step };
}
