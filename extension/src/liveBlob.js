import { blobRig } from "./blobAvatars.js";

// Pose data is independent of color and phase. Cache only the 12 shapes × 7 moods.
// Every size uses one vector outline. The two eyes scale around separate centers.
const tracks = new Map();
function trackFor(rig) {
  const key = rig.name + ":" + rig.mood;
  let track = tracks.get(key);
  if (!track) {
    const poses = rig.poses();
    track = { poses, frames: poses.map((p) => transforms(p, rig.tilt)) };
    tracks.set(key, track);
  }
  return track;
}

function transforms(p, tilt) {
  return {
    body: `translate(${p.tx}px, ${p.ty}px) scale(${p.sx}, ${p.sy}) translate(12px, 21.5px) rotate(${p.sway}deg) translate(-12px, -21.5px)`,
    eye: `translate(${p.ox}px, ${p.oy}px) rotate(${tilt}deg) scale(${p.esx}, ${p.esy})`,
  };
}

// At higher frame rates interpolate the original poses, including the last
// back to the first. Changing the rate never changes blink or loop duration.
function sample(track, phase, tilt) {
  const { poses, frames } = track;
  const i = Math.floor(phase);
  const t = phase - i;
  if (t < 1e-6) return frames[i];
  const j = (i + 1) % poses.length;
  if (t > 1 - 1e-6) return frames[j];
  const a = poses[i], b = poses[j];
  const mix = (key) => a[key] + (b[key] - a[key]) * t;
  return transforms({
    tx: mix("tx"), ty: mix("ty"), sx: mix("sx"), sy: mix("sy"), sway: mix("sway"),
    ox: mix("ox"), oy: mix("oy"), esx: mix("esx"), esy: mix("esy"),
  }, tilt);
}

export function createLiveBlob(doc, fill, shape, mood) {
  const rig = blobRig(fill, shape, mood);
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "display:block;width:100%;height:100%;pointer-events:none";
  const radians = rig.tilt * Math.PI / 180;
  const eye = (x) => `<g transform="translate(${x * Math.cos(radians)} ${x * Math.sin(radians)})"><g fill="${rig.ink}">${rig.eye}</g></g>`;
  svg.innerHTML = `<g><path d="${rig.outline}"/>${eye(-rig.gap / 2)}${eye(rig.gap / 2)}</g>`;
  const body = svg.firstElementChild;
  body.firstElementChild.setAttribute("fill", rig.body);
  const left = body.children[1].firstElementChild;
  const right = body.children[2].firstElementChild;
  const track = trackFor(rig);
  const count = track.poses.length;
  const start = Math.round(rig.offset * count);
  let previous;
  const draw = (ms) => {
    const phase = (start + (ms % rig.duration) * count / rig.duration) % count;
    const pose = sample(track, phase, rig.tilt);
    if (pose.body !== previous?.body) body.style.transform = pose.body;
    if (pose.eye !== previous?.eye) left.style.transform = right.style.transform = pose.eye;
    previous = pose;
  };
  draw(0);
  return { svg, draw };
}
