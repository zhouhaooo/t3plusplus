import { pngFace } from "./compare.js";
import { createLiveBlob } from "./liveBlob.js";

const sel = (selector) => document.querySelector(selector);
const shape = sel("#shape");
const mood = sel("#mood");
const time = sel("#time");
const speed = sel("#speed");
const play = sel("#play");
const board = sel(".board");

for (const [name, text] of Object.entries({
  squircle: "圆角方块", drop: "水滴", pebble: "卵石", bean: "豆子", trefoil: "三叶",
  cloud: "云朵", egg: "蛋形", mochi: "麻薯", wobble: "波浪", lean: "斜水滴", tilt: "斜方块", pudding: "布丁",
})) shape.add(new Option(text, name));
for (const [name, text] of Object.entries({
  working: "工作中", attention: "需要关注", idle: "空闲", waiting: "等待中", done: "已完成", failed: "失败", awake: "清醒",
})) mood.add(new Option(text, name));

// Use the native animation timeline as the reference for both stepped faces.
// These preview controls never run in the benchmark.
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let animations = [];
let faces = [];
let request;
let lastIndex;
let duration;

function paint(ms) {
  const { frames } = faces[0].art;
  const index = Math.floor(ms / (duration / frames)) % frames;
  if (index !== lastIndex) {
    for (const { el, step } of faces) {
      el.style.setProperty("--t3plus-bot-x", ((index / (frames - 1)) * 100).toFixed(3) + "%");
      step(ms);
    }
    lastIndex = index;
  }
  time.value = Math.floor(ms % duration);
  sel("output").value = (time.value / 1000).toFixed(2) + " s";
}
function refresh() {
  paint(animations[0].currentTime ?? 0);
  if (playing) request = requestAnimationFrame(refresh);
}
function setPlaying(value, position = animations[0].currentTime ?? 0) {
  playing = value;
  cancelAnimationFrame(request);
  for (const animation of animations) {
    animation.playbackRate = Number(speed.value);
    animation.currentTime = position;
    if (value) animation.play();
    else animation.pause();
  }
  play.textContent = value ? "暂停" : "播放";
  refresh();
}
function mount() {
  for (const animation of animations) animation.cancel();
  animations = [];
  const slots = board.querySelectorAll(".face");
  faces = [0, 3].map((i) => {
    const args = ["#3b82f6", shape.value, mood.value];
    const { el, art } = pngFace(...args);
    const stepped = createLiveBlob(document, ...args, false);
    const live = createLiveBlob(document, ...args);
    slots[i].replaceChildren(el);
    slots[i + 1].replaceChildren(stepped.svg);
    slots[i + 2].replaceChildren(live.svg);
    animations.push(...live.animations);
    return { el, art, step: stepped.step };
  });
  duration = faces[0].art.duration * 1000;
  time.max = duration - 1;
  lastIndex = -1;
  setPlaying(playing, 0);
}
play.onclick = () => setPlaying(!playing);
time.oninput = () => setPlaying(false, Number(time.value));
speed.onchange = () => setPlaying(playing);
shape.onchange = mood.onchange = mount;
sel("#invert").onclick = (event) => event.currentTarget.setAttribute("aria-pressed", board.classList.toggle("invert"));
mount();

const { rounds, period, results, system } = MEASUREMENTS;
const labels = [
  ["png", "PNG 12 帧", "var(--chart-2, #318fa3)"],
  ["step", "SVG 12 帧", "var(--chart-1, #407bec)"],
  ["svg", "SVG 连续", "var(--chart-3, #9973dc)"],
];
function median(values) {
  const a = values.slice().sort((x, y) => x - y);
  const i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}
function chart() {
  const samples = results.filter((r) => r.n === Number(sel("#count").value));
  const columns = ["cold", "main"].map((metric) => labels.map(([kind]) =>
    median(samples.filter((r) => r.kind === kind).map((r) => r[metric]))));
  const root = sel("#chart");
  root.innerHTML = "<small>渲染方式</small><small>首次创建 · ms</small><small>播放 · ms/秒</small>";
  labels.forEach(([, label, color], i) => {
    const row = document.createElement("span");
    row.textContent = label;
    root.append(row);
    for (const values of columns) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.style.setProperty("--bar", color);
      cell.innerHTML = '<div class="track"><i></i></div><b></b>';
      cell.querySelector("i").style.width = (100 * values[i] / Math.max(...values, 0.01)) + "%";
      cell.querySelector("b").textContent = values[i].toFixed(1);
      root.append(cell);
    }
  });
}
sel("#conditions").textContent = system + " · 34 px @2× · 每轮播放 " + period / 1000 + " 秒 · " + rounds + " 轮中位数";
sel("#count").onchange = chart;
chart();
