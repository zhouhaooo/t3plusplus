// The old 68px sheet renderer lives only in the standalone avatar benchmark.
import { blobRig } from "../../src/blobAvatars.js";

const sheets = new Map();
const bodyPaths = new Map();
const RAD = Math.PI / 180;

export function resetSheets() {
  sheets.clear();
}

export function pngBaseline(fill, shape, mood) {
  const key = [fill, shape, mood].join(":");
  if (sheets.has(key)) return sheets.get(key);
  const rig = blobRig(fill, shape, mood);
  const { name, body, eyeShape, gap, tilt, ink } = rig;
  const poses = rig.poses();
  const start = Math.round(rig.offset * poses.length);
  poses.push(...poses.splice(0, start));
  const px = 68;
  const canvas = document.createElement("canvas");
  canvas.width = px * poses.length;
  canvas.height = px;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const Path = ctx.canvas?.ownerDocument?.defaultView?.Path2D ?? globalThis.Path2D;
  if (!bodyPaths.has(name)) bodyPaths.set(name, new Path(rig.outline));
  const outline = bodyPaths.get(name);
  const stroke = eyeShape.stroke ? new Path(eyeShape.stroke) : null;
  const k = px / 24;
  ctx.fillStyle = body;
  ctx.strokeStyle = ink;
  ctx.lineCap = "round";
  poses.forEach((p, i) => {
    ctx.setTransform(k, 0, 0, k, i * px, 0);
    ctx.translate(p.tx, p.ty);
    ctx.scale(p.sx, p.sy);
    if (p.sway) {
      ctx.translate(12, 21.5);
      ctx.rotate(p.sway * RAD);
      ctx.translate(-12, -21.5);
    }
    ctx.fillStyle = body;
    ctx.fill(outline);
    // The eyes, turned about their center.
    ctx.translate(p.ox, p.oy);
    ctx.rotate(tilt * RAD);
    ctx.translate(-p.ox, -p.oy);
    ctx.fillStyle = ink;
    for (const d of [-gap / 2, gap / 2]) {
      ctx.save();
      ctx.translate(p.ox + d, p.oy);
      ctx.scale(p.esx, p.esy);
      if (stroke) {
        ctx.lineWidth = eyeShape.width;
        ctx.stroke(stroke);
      } else {
        ctx.beginPath();
        ctx.roundRect(...eyeShape.rect);
        ctx.fill();
      }
      ctx.restore();
    }
  });
  const art = { url: `url("${canvas.toDataURL("image/png")}")`, frames: poses.length, duration: rig.duration / 1000 };
  sheets.set(key, art);
  return art;
}
