import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { botArt, botFillUrl, botStill, setBotArtEncoder } from "../src/botArt.js";
import { applyAvatarVars, clearAvatarVars, resolveBotPresentation } from "../src/bots.js";
import { setBlobFps, stopSprites } from "../src/spriteClock.js";

test("animated blobs skip the pixel encoder and reuse one inline SVG while the rate or badge changes", (t) => {
  const { window } = new JSDOM("<span></span>");
  const el = window.document.querySelector("span");
  let encoded = 0;
  setBotArtEncoder(() => {
    encoded += 1;
    return "data:image/png;base64,AAAA";
  });
  t.after(() => {
    stopSprites(window);
    window.close();
    setBotArtEncoder(null);
  });
  const show = (prefs, status = "working") => {
    const view = resolveBotPresentation({ key: "bot", status }, { color: "teal", shape: "drop", ...prefs });
    applyAvatarVars(el, view);
  };
  show();
  const svg = el.querySelector(".t3plus-bot-face > svg");
  assert.equal(svg.getAttribute("viewBox"), "0 0 24 24");
  assert.equal(el.style.getPropertyValue("--t3plus-bot-fill"), "none");
  assert.equal(el.style.getPropertyValue("--t3plus-bot-frames"), "");
  assert.equal(el.querySelector("use, image, canvas"), null);
  assert.equal(encoded, 0);
  for (const rate of [30, 60, "display", 12]) {
    setBlobFps(window, rate);
    show();
    assert.equal(el.querySelector("svg"), svg);
  }
  show({ badges: true });
  assert.ok(el.querySelector(".t3plus-bot-badge"));
  assert.equal(el.querySelector("svg"), svg);
  show({ color: "red" });
  assert.equal(el.querySelector(".t3plus-bot-badge"), null);
  assert.notEqual(el.querySelector("path").getAttribute("fill"), svg.querySelector("path").getAttribute("fill"));
  show({}, "failed");
  assert.equal(el.querySelectorAll("svg path").length, 3, "two X eyes and the body");
  show({ shape: "circle" });
  assert.equal(el.hasAttribute("data-t3plus-live-blob"), false);
  assert.equal(el.querySelector("svg"), null);
  assert.match(el.style.getPropertyValue("--t3plus-bot-fill"), /data:image\/png/);
  show();
  assert.equal(el.querySelectorAll("svg").length, 1);
  clearAvatarVars(el);
  assert.equal(el.children.length, 0);
  assert.deepEqual(el.getAttributeNames(), []);
});

test("blob swatches and subagents use a single SVG frame even with the pixel encoder enabled", (t) => {
  setBotArtEncoder(() => "data:image/png;base64,AAAA");
  t.after(() => setBotArtEncoder(null));
  for (const shape of ["drop", "circle", "soccer"]) {
    assert.equal(botFillUrl("purple", shape), botStill("purple", shape, "awake").url, shape);
  }
  assert.match(botArt("teal", "drop", "idle").url, /^url\("data:image\/svg\+xml,/);
  assert.match(decodeURIComponent(botFillUrl("purple", "drop")), /viewBox="0 0 24 24"/);
  assert.match(botFillUrl("purple", "circle"), /data:image\/png/);
});
