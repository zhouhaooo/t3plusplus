import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { BLOB_NAMES, blobArt, blobRig } from "../src/blobAvatars.js";
import { createLiveBlob } from "../src/liveBlob.js";

const moods = ["awake", "idle", "waiting", "done", "failed", "working", "attention"];
const fill = "#3b82f6";

test("the live face and sprite sheet share outline, fill, timing and starting pose", () => {
  for (const name of BLOB_NAMES) {
    for (const mood of moods) {
      const rig = blobRig(fill, name, mood);
      const sheet = blobArt(fill, name, mood);
      const svg = decodeURIComponent(sheet.url);
      const poses = rig.poses();
      const first = poses[Math.round(rig.offset * poses.length)];
      const round = (x) => Math.round(x * 100) / 100;
      assert.equal(rig.duration, sheet.duration * 1000);
      assert.equal(poses.length, sheet.frames);
      assert.ok(svg.includes(`fill="${rig.body}" d="${rig.outline}"`));
      assert.ok(svg.includes(rig.eye));
      assert.ok(svg.includes(`translate(0 0)translate(${round(first.tx)} ${round(first.ty)})scale(${round(first.sx)} ${round(first.sy)})`));
    }
  }
});

test("one SVG holds every pose of a loop, with independently anchored eyes", (t) => {
  const { window } = new JSDOM();
  t.after(() => window.close());
  for (const name of BLOB_NAMES) {
    for (const mood of moods) {
      const rig = blobRig(fill, name, mood);
      const { svg, draw } = createLiveBlob(window.document, fill, name, mood);
      const body = svg.firstElementChild;
      const [outline, left, right] = body.children;
      assert.equal(body.children.length, 3);
      assert.equal(outline.getAttribute("d"), rig.outline);
      assert.equal(outline.getAttribute("fill"), rig.body);
      assert.notEqual(left.getAttribute("transform"), right.getAttribute("transform"));
      const initial = svg.outerHTML;
      const poses = rig.poses();
      const start = Math.round(rig.offset * poses.length);
      for (let i = 0; i <= poses.length; i++) {
        draw(i * rig.duration / poses.length);
        const p = poses[(start + i) % poses.length];
        assert.ok(body.style.transform.startsWith(`translate(${p.tx}px, ${p.ty}px) scale(${p.sx}, ${p.sy})`));
        assert.equal(left.firstElementChild.style.transform, `translate(${p.ox}px, ${p.oy}px) rotate(${rig.tilt}deg) scale(${p.esx}, ${p.esy})`);
        assert.equal(left.firstElementChild.style.transform, right.firstElementChild.style.transform);
      }
      assert.equal(svg.outerHTML, initial);
      assert.equal(svg.firstElementChild, body);
    }
  }
});

test("higher rates interpolate the same timeline, including across its last frame", (t) => {
  const { window } = new JSDOM();
  t.after(() => window.close());
  const rig = blobRig(fill, "drop", "working");
  const a = createLiveBlob(window.document, fill, "drop", "working");
  const b = createLiveBlob(window.document, fill, "drop", "working");
  const step = rig.duration / rig.poses().length;
  const scale = (time) => {
    a.draw(time);
    return Number(a.svg.firstElementChild.style.transform.match(/scale\(([^,]+)/)[1]);
  };
  for (const time of [0, rig.duration - step]) {
    const start = scale(time);
    const end = scale(time + step);
    const middle = scale(time + step / 2);
    assert.notEqual(middle, start);
    assert.ok(Math.abs(middle - (start + end) / 2) < 1e-10);
    b.draw(time + step / 2);
    assert.equal(a.svg.outerHTML, b.svg.outerHTML, "matching combinations stay in sync");
  }
});
