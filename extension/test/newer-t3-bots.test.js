import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyBots, decorateBotBreadcrumb, decorateBotRows, noteBotRowChanges } from "../src/bots.js";
import { DEFAULT_BOT_MARKER, STORAGE_KEYS, T3PLUS, T3_SELECTORS } from "../src/config.js";
import { createDemoMode } from "../src/demoMode.js";
import { projectInitials } from "../src/demoText.js";
import { threadProjectColor } from "../src/projectColor.js";
import { findSidebarInner, scanSidebar } from "../src/sidebar.js";
import { createApp, createDom, createFakeChromeStorage, ruleBody, settle } from "./helpers.js";

// Bot rows and screenshot mode on T3 0.1.14+ (SidebarThreadRow.tsx, threadRowLayout.ts: rows can
// be arranged), and as they were on 0.1.10.

const BOT = `${DEFAULT_BOT_MARKER} Ops`;
const badgeSrc = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#059669"/><text>AC</text></svg>').toString("base64")}`;

// The items as itemNode draws them.
const ITEM = {
  icon: `<img src="${badgeSrc}" alt="" class="size-3.5 shrink-0 rounded-[25%] object-contain size-4">`,
  project: '<span class="truncate font-normal text-secondary-label text-xs min-w-0 max-w-max basis-0 grow-[100]">acme</span>',
  title: (title = BOT) => `<span class="text-start text-sm transition-opacity min-w-12 basis-0 grow-[100] font-medium truncate text-foreground" dir="ltr">${title}</span>`,
  // The time's place: the time, or the status in it (its icon, word and working time).
  time: (inner = "2h") => `<span class="min-w-0 shrink-[0.01] truncate text-secondary-label text-xs tabular-nums [&_svg]:size-3.5">${inner}</span>`,
  working: '<span class="inline-flex items-center gap-1 font-medium text-info-foreground"><svg class="lucide lucide-circle-dashed size-4" aria-hidden="true"></svg>Working<span aria-hidden="true"><span class="tabular-nums">2m</span></span></span>',
  spacer: '<span class="min-w-0 flex-1"></span>',
  machine: '<span class="flex items-center gap-1.5 text-secondary-label text-xs"><svg class="lucide lucide-laptop size-3.5"></svg><span class="min-w-0 truncate">Studio</span></span>',
  agents: '<span aria-hidden="true" class="pointer-events-none inline-flex shrink-0 items-center gap-1"><svg class="size-3.5 opacity-60"></svg></span>',
};

/**
 * A NEW card row with these items on its lines (null: a line that folds). `slot`: what the
 * status slot shows, T3's time when the layout ends the top line with it, else nothing.
 */
function cardRow({ key = "env1:c1", title = BOT, label = `${title}, acme`, top, middle = null, bottom = null, slot = "" }) {
  const statusSlot = `<span class="group/sidebar-status-slot relative ml-auto flex h-5 shrink-0 items-stretch justify-end text-xs${slot ? " min-w-8" : ""}"><span class="pointer-events-none flex items-center self-center justify-self-end tabular-nums text-secondary-label">${slot}</span></span>`;
  return `<li data-thread-item="${key}" class="list-none py-0.5"><div role="button" tabindex="0" data-sidebar-row="${key}" aria-label="${label}" data-testid="sidebar-row-card" class="group/sidebar-row relative w-full">
    <div class="relative z-10 px-(--sidebar-row-content-inset) py-(--sidebar-content-inset) h-(--sidebar-card-height)">
      <div class="flex min-w-0 gap-1.5 h-5 items-center"><div class="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-clip -mr-0.75 pr-0.75">${top.join("")}</div>${statusSlot}</div>
      ${middle ? `<div class="mt-1 flex min-w-0 gap-1.5 overflow-hidden -mr-0.75 pr-0.75 h-5 items-center">${middle.join("")}</div>` : ""}
      ${bottom ? `<div class="mt-0.5 flex min-h-4 min-w-0 items-center gap-1.5 overflow-x-clip text-secondary-label text-xs -mr-0.75 pr-0.75">${bottom.join("")}</div>` : ""}
    </div></div></li>`;
}

/** A card row of T3 0.1.10: its lines hold their items themselves; the time is in the status slot. */
function oldCardRow({ key = "env1:o1", title = BOT }) {
  return `<li data-thread-item="${key}"><div role="button" data-sidebar-row="${key}" aria-label="${title}, Working, acme"><div class="relative z-10 h-[4.875rem]">
    <div class="flex h-5 min-w-0 items-center gap-1.5">${ITEM.icon}<span class="min-w-0 flex-1 truncate font-normal text-secondary-label text-xs">acme</span>
      <span class="group/sidebar-status-slot relative ml-auto flex h-5 min-w-8 shrink-0 items-stretch justify-end text-xs"><span class="flex items-center self-center justify-self-end tabular-nums text-secondary-label"><span class="inline-flex items-center gap-1 font-medium"><svg class="lucide lucide-circle-dashed size-4"></svg>Working<span aria-hidden="true"><span class="tabular-nums">4m</span></span></span></span></span></div>
    <div class="mt-1 flex min-w-0 items-center gap-1.5"><span class="min-w-0 flex-1 text-start text-sm font-medium truncate" dir="ltr">${title}</span></div>
    <div class="mt-0.5 flex min-w-0 items-center gap-1.5 text-secondary-label text-xs"><span class="flex min-w-0 flex-1">main</span>
      <a data-slot="inline-button" class="inline-flex shrink-0 items-center gap-0.5 font-medium"><span class="contents font-normal text-xs tabular-nums"><svg class="size-3"></svg><span>#412</span></span></a></div>
  </div></div></li>`;
}

const sidebar = (rows) => createDom("/", `<div data-slot="sidebar-inner"><ul>${rows.join("")}</ul></div>`);

/** Decorates every bot of the sidebar `dom` (as the DOM watcher would after T3 changed a row). */
function decorate(dom) {
  const doc = dom.window.document;
  for (const row of doc.querySelectorAll("[data-sidebar-row]")) noteBotRowChanges([{ target: row }]);
  const scan = scanSidebar(findSidebarInner(doc));
  const bots = classifyBots(scan, DEFAULT_BOT_MARKER);
  decorateBotRows(doc, scan, bots, {}, () => "Deployed the fix.");
  return bots;
}

/** Whether `el` shows: no hide mark on it or on any container up to its row. */
function shows(el) {
  if (!el) return false;
  for (let up = el; up && !up.hasAttribute("data-sidebar-row"); up = up.parentElement) if (up.hasAttribute("data-t3plus-bot-hide")) return false;
  return true;
}

const timeOf = (doc) => doc.querySelector(T3_SELECTORS.rowTimeItem);
const linesOf = (doc) => [...doc.querySelector(".relative.z-10").children];

// Nightly 6158 sets dir on each label, even the one in the machine badge.
const nightlyRow = (name) => cardRow({
  title: name,
  top: [ITEM.icon, ITEM.project.replace("<span ", '<span dir="ltr" '), ITEM.spacer],
  middle: [ITEM.title(name).replace(' dir="ltr"', name === "🤖" ? "" : ' dir="ltr"')],
  bottom: [ITEM.machine.replace('class="min-w-0 truncate"', 'dir="ltr" class="min-w-0 truncate"')],
  slot: "5m",
});

test("pinned bots use T3's monogram, project, remote environment and entire provider stack in place", () => {
  const monogram = '<span data-slot="project-monogram" aria-hidden="true" class="inline-flex size-4"><svg><text>AC</text></svg></span>';
  const pin = '<button class="group/unpin"><svg class="lucide lucide-pin"></svg></button>';
  const bot = '<span role="img" aria-label="Bot" class="inline-flex shrink-0 items-center"><svg class="lucide lucide-bot"></svg></span>';
  const providers = ITEM.agents.replace(/<svg.*<\/svg>/, '<span class="inline-flex"><span><svg class="grayscale opacity-35"></svg></span><span><svg class="fill-current opacity-60"></svg></span></span>');
  const dom = sidebar([cardRow({
    top: [monogram, pin, ITEM.project, ITEM.spacer], middle: [ITEM.title()],
    bottom: [ITEM.machine.replace("lucide-laptop", "lucide-server"), ITEM.spacer, bot, providers], slot: ITEM.working,
  })]);
  const doc = dom.window.document;
  const [top, , bottom] = linesOf(doc);
  const [badge, button, project, spacer] = top.firstElementChild.children;
  const [machine, gap, indicator, models] = bottom.children;
  decorate(dom);
  const items = [...doc.querySelectorAll("[data-t3plus-bot-detail]")];
  assert.deepEqual(items, [badge, project, machine, models]);
  assert.deepEqual(items.map((el) => el.dataset.t3plusBotDetail), ["badge", "project", "environment", "models"]);
  assert.ok(items.every(shows));
  assert.ok([button, spacer, gap, indicator].every((el) => !shows(el)));
  assert.equal(models.querySelectorAll("svg").length, 2);
  assert.equal(doc.querySelectorAll("[data-t3plus-owned] [data-t3plus-bot-detail]").length, 0);

  const demo = createDemoMode(doc);
  demo.apply({ sidebarInner: findSidebarInner(doc) });
  assert.equal(project.textContent, demo.label("project", "acme"));
  assert.equal(badge.textContent, projectInitials(project.textContent));
  assert.equal(machine.textContent, demo.label("machine", "Studio"));
  demo.restore();
  assert.deepEqual([badge.textContent, project.textContent, machine.textContent], ["AC", "acme", "Studio"]);

  project.firstChild.nodeValue = "Workspace B";
  machine.lastElementChild.firstChild.nodeValue = "Server B";
  assert.deepEqual([items[1].textContent, items[2].textContent], ["Workspace B", "Server B"]);
  models.outerHTML = ITEM.agents;
  decorate(dom);
  const replacement = doc.querySelector('[data-t3plus-bot-detail="models"]');
  assert.equal(replacement, bottom.lastElementChild);
  assert.equal(replacement.querySelectorAll("svg").length, 1);
  assert.equal(models.isConnected, false);
});

test("a branch, pull request and status icon alone do not create a details line", () => {
  const branch = '<span class="flex items-center"><span role="img"><svg></svg></span><span class="flex min-w-0">main</span></span>';
  const pr = '<a data-slot="inline-button"><svg></svg><span class="truncate">#21</span></a>';
  const dom = sidebar([cardRow({ top: [ITEM.spacer], middle: [ITEM.title()], bottom: [branch, pr], slot: ITEM.working })]);
  const doc = dom.window.document;
  decorate(dom);
  assert.equal(doc.querySelectorAll("[data-t3plus-bot-detail]").length, 0);
  assert.equal(shows(linesOf(doc)[2]), false);
  assert.ok(shows(doc.querySelector("[data-t3plus-bot-status]")));
});

test("6158: a manual bot uses its thread name, yields to native rename, then updates the name and hover card", async () => {
  const dom = sidebar([nightlyRow("灯塔, 值班")]);
  const doc = dom.window.document;
  const storage = createFakeChromeStorage();
  storage.area.data.set(STORAGE_KEYS.manualBots, { "env1:c1": true });
  const { app } = createApp(dom, storage, { throttleMs: 0 });
  await app.start();
  const row = doc.querySelector("[data-sidebar-row]");
  const title = row.querySelector(".text-start");
  const name = () => row.querySelector("[data-t3plus-bot-name]")?.dataset.t3plusBotName;
  assert.equal(name(), "灯塔, 值班");
  assert.equal(row.querySelector("[data-t3plus-bot-title]"), title);
  const input = doc.createElement("input");
  input.dir = "auto";
  row.addEventListener("contextmenu", () => title.replaceWith(input));
  title.dispatchEvent(new dom.window.MouseEvent("contextmenu", { bubbles: true }));
  app.watcher.flush();
  assert.ok(input.isConnected && shows(input));
  assert.equal(name(), undefined);
  assert.equal(app.state.knownBots["env1:c1"].title, "灯塔, 值班");
  input.replaceWith(title);
  app.watcher.flush();
  assert.equal(name(), "灯塔, 值班");
  // The remote rename arrives after T3 has already closed the editor.
  title.firstChild.nodeValue = "风铃";
  row.setAttribute("aria-label", "风铃, acme");
  await settle();
  await settle();
  assert.equal(name(), "风铃");
  assert.equal(app.state.knownBots["env1:c1"].title, "风铃");
  doc.body.insertAdjacentHTML("beforeend", '<div data-slot="tooltip-positioner"><div data-slot="tooltip-popup"><div dir="ltr" class="truncate font-medium">风铃</div></div></div>');
  await settle();
  assert.equal(doc.querySelector("[data-t3plus-bot-hover]")?.dataset.t3plusBotHoverLabel, "风铃");
});

test("6158: direction on other labels does not mask emoji, a marker or an identically named title", () => {
  for (const name of ["🤖", BOT, "acme"]) {
    const dom = sidebar([nightlyRow(name)]);
    const doc = dom.window.document;
    const [thread] = scanSidebar(findSidebarInner(doc)).threads;
    assert.equal(thread.title, name);
    assert.equal(thread.titleEl, doc.querySelector(".text-start"));
    const demo = createDemoMode(doc);
    demo.apply({ sidebarInner: findSidebarInner(doc) });
    assert.notEqual(thread.titleEl.textContent, name);
    assert.equal(scanSidebar(findSidebarInner(doc), { textOf: demo.realText }).threads[0].title, name);
  }
});

test("only overflowing replies animate, with fresh measurements for a resized row or a changed reply", () => {
  const dom = sidebar([nightlyRow(BOT)]);
  const win = dom.window;
  const doc = win.document;
  const title = doc.querySelector(".text-start");
  const observed = new Set();
  let resize, width = 80;
  win.ResizeObserver = class {
    constructor(cb) { resize = (available) => cb([{ target: title, contentRect: { width: available } }]); }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
  };
  win.getComputedStyle = (el, pseudo) => {
    assert.equal(el, title);
    assert.equal(pseudo, "::after");
    return { width: width + "px" };
  };
  const scan = scanSidebar(findSidebarInner(doc));
  const bots = classifyBots(scan, DEFAULT_BOT_MARKER);
  const show = (text) => decorateBotRows(doc, scan, bots, {}, () => text);
  const motion = () => title.style.getPropertyValue("--t3plus-reply-motion");
  show("Short");
  assert.ok(observed.has(title));
  resize(300);
  assert.equal(motion(), "");
  width = 800;
  show("Long reply ".repeat(15));
  resize(300);
  assert.match(motion(), /t3plus-reply-scroll/);
  assert.equal(title.style.getPropertyValue("--t3plus-reply-shift"), "-500px");
  resize(850);
  assert.equal(motion(), "");
  resize(400);
  show("Changed");
  assert.equal(motion(), "", "restart at the beginning");
  decorateBotRows(doc, scan, [], {});
  assert.equal(observed.size, 0);
  assert.equal(title.getAttribute("style"), null);
});

test("T3's time item is the only part of a row, in either build, with both of its classes", () => {
  const dom = createDom("/", `<ul>${cardRow({ top: [ITEM.icon, ITEM.time(ITEM.working), ITEM.project], middle: [ITEM.title()], slot: "" })}${oldCardRow({})}
    <li><div role="button" data-sidebar-row="env1:f1" class="flex h-9"><span dir="ltr">Folder row</span><span class="relative ml-auto flex h-6 min-w-8 shrink-0 items-center justify-end"><span class="inline-flex justify-end tabular-nums text-secondary-label"><span class="inline-flex items-center gap-1 text-xs text-info-foreground tabular-nums">9:00</span></span></span></div></li></ul>`);
  const found = [...dom.window.document.querySelectorAll(T3_SELECTORS.rowTimeItem)];
  assert.equal(found.length, 1);
  assert.ok(found[0].classList.contains("shrink-[0.01]"), "NEW's time item, not a slot's time, a working time or a pull request's number");
});

test("a bot keeps T3's time beside its title where a layout puts it there (title on the bottom or middle line)", () => {
  for (const [name, layout] of [
    ["title on the bottom line", { top: [ITEM.icon, ITEM.project], middle: [ITEM.machine], bottom: [ITEM.title(), ITEM.spacer, ITEM.time(ITEM.working), ITEM.agents] }],
    ["title on the middle line", { top: [ITEM.icon, ITEM.project], middle: [ITEM.title(), ITEM.spacer, ITEM.time()], bottom: [ITEM.machine] }],
  ]) {
    const dom = sidebar([cardRow(layout)]);
    const doc = dom.window.document;
    assert.equal(decorate(dom).length, 1, name);
    const time = timeOf(doc);
    const titleLine = doc.querySelector("[data-t3plus-bot-title-line]");
    assert.ok(titleLine.contains(time), name);
    assert.ok(shows(time), `${name}: the time shows`);
    assert.equal(time.hasAttribute("data-t3plus-bot-time"), true, `${name}: marked as T3's time`);
    assert.equal(shows(doc.querySelector("[dir]")), true, `${name}: the title`);
    assert.deepEqual([...titleLine.children].filter((c) => c !== time && !c.hasAttribute("dir")).map(shows), name.includes("bottom") ? [false, true] : [false], `${name}: hide the spacer and keep provider icons`);
    // The status slot stays the row's status (t3+'s jump hints go in the first one: profiles.js).
    assert.equal(doc.querySelector("[data-t3plus-bot-status]"), doc.querySelector(T3_SELECTORS.rowStatusSlot), name);
    assert.equal(doc.querySelectorAll("[data-t3plus-bot-time]").length, 1, name);
  }
});

test("a bot keeps T3's time on its top line where a layout puts it before other items there", () => {
  const dom = sidebar([cardRow({ top: [ITEM.icon, ITEM.time(ITEM.working), ITEM.project], middle: [ITEM.title()], bottom: [ITEM.machine] })]);
  const doc = dom.window.document;
  decorate(dom);
  const [top, middle, meta] = linesOf(doc);
  const [wrapper, slot] = top.children;
  const time = timeOf(doc);
  assert.equal(shows(time), true, "the time shows");
  const check = () => {
    assert.equal(wrapper.hasAttribute("data-t3plus-bot-group"), true);
    assert.equal(wrapper.hasAttribute("data-t3plus-bot-time"), false, "status icon hiding must not reach the badge");
    assert.equal(wrapper.hasAttribute("data-t3plus-bot-status"), false);
    assert.equal(doc.querySelector("[data-t3plus-bot-status]"), slot);
    assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-time]")], [time]);
    assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-detail]")].map((el) => el.dataset.t3plusBotDetail), ["badge", "project", "environment"]);
    assert.ok([middle, meta, time, ...wrapper.children, ...meta.children].every(shows));
  };
  check();
  // T3 moves the same time item to the meta line and back again.
  meta.append(time);
  decorate(dom);
  check();
  wrapper.insertBefore(time, wrapper.lastElementChild);
  decorate(dom);
  check();
});

test("times arranged separately stay beside the name even on lines shared with details", () => {
  for (const [name, layout, timeLineAt] of [
    // The layout the finding names: the time at the end of the bottom line.
    ["time ending the bottom line", { top: [ITEM.icon, ITEM.project], middle: [ITEM.title()], bottom: [ITEM.machine, ITEM.spacer, ITEM.agents, ITEM.time()] }, 2],
    ["the status in the time's place on the bottom line", { top: [ITEM.icon, ITEM.project], middle: [ITEM.title()], bottom: [ITEM.time(ITEM.working), ITEM.machine] }, 2],
    ["the time on the middle line, the title on the bottom one", { top: [ITEM.icon, ITEM.project], middle: [ITEM.machine, ITEM.spacer, ITEM.time()], bottom: [ITEM.title(), ITEM.agents] }, 1],
    ["the title on the top line, the time on the bottom one", { top: [ITEM.icon, ITEM.title(), ITEM.project], bottom: [ITEM.machine, ITEM.time()] }, 1],
    ["the title on the top line, the time on the middle one, the environment below", { top: [ITEM.icon, ITEM.title(), ITEM.project], middle: [ITEM.time()], bottom: [ITEM.machine] }, 1],
  ]) {
    const dom = sidebar([cardRow(layout)]);
    const doc = dom.window.document;
    assert.equal(decorate(dom).length, 1, name);
    const lines = linesOf(doc);
    const time = timeOf(doc);
    const timeLine = lines[timeLineAt];
    assert.ok(timeLine.contains(time), name);
    assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-time]")], [time], name);
    assert.equal(timeLine.hasAttribute("data-t3plus-bot-group"), true, name);
    assert.equal(shows(timeLine), true, `${name}: that line shows`);
    assert.equal(timeLine.hasAttribute("data-t3plus-bot-title-line"), false, name);
    assert.deepEqual([...timeLine.children].filter((el) => shows(el) && !el.hasAttribute("data-t3plus-bot-detail")), [time], `${name}: only the time and details`);
    assert.equal(time.hasAttribute("data-t3plus-bot-time"), true, `${name}: marked as T3's time (its status icon is hidden)`);
    assert.equal(shows(doc.querySelector("[dir]")), true, `${name}: the title`);
    // The status slot stays the row's status (t3+'s jump hints go in the first one: profiles.js).
    assert.equal(doc.querySelector("[data-t3plus-bot-status]"), doc.querySelector(T3_SELECTORS.rowStatusSlot), name);
    assert.equal(shows(doc.querySelector('[data-t3plus-bot-detail="environment"]')), true, name);
    assert.equal(doc.querySelector("[data-t3plus-bot-title-line] [data-t3plus-bot-time]"), null, name);
  }
});

test("the subagent strip follows the details and stays separate from a rearranged time", () => {
  const dom = sidebar([
    cardRow({ key: "env1:t1", top: [ITEM.icon, ITEM.project], middle: [ITEM.title()], bottom: [ITEM.machine, ITEM.spacer, ITEM.agents, ITEM.time()] }),
    oldCardRow({ key: "env1:o1", title: `${DEFAULT_BOT_MARKER} Old` }),
    cardRow({ key: "env1:n1", title: `${DEFAULT_BOT_MARKER} New`, top: [ITEM.icon, ITEM.project, ITEM.spacer], middle: [ITEM.title(`${DEFAULT_BOT_MARKER} New`)], bottom: [ITEM.machine, ITEM.spacer, ITEM.agents], slot: "2h" }),
  ]);
  const doc = dom.window.document;
  const scan = scanSidebar(findSidebarInner(doc));
  const subagents = [{ title: "Scout", status: "running" }];
  decorateBotRows(doc, scan, classifyBots(scan, DEFAULT_BOT_MARKER), {}, () => "Deployed the fix.", (key) => (key === "env1:t1" ? subagents : []));
  const [body] = doc.querySelectorAll("[data-t3plus-bot-body]");
  const [, middle, bottom, strip] = body.children;
  assert.deepEqual([...doc.querySelectorAll(".t3plus-bot-subs")], [strip]);
  assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-time]")], [bottom.lastElementChild]);
  assert.equal(middle.hasAttribute("data-t3plus-bot-title-line"), true);
  assert.deepEqual([...bottom.children].map(shows), [true, false, true, true]);
  assert.match(ruleBody(".t3plus-bot-subs"), /order: 10;[\s\S]*flex: 0 0 100%;/);
});

test("removing a bot restores all native lines, including the time, details and hidden items", () => {
  const dom = sidebar([cardRow({ top: [ITEM.icon, ITEM.project, ITEM.spacer], middle: [ITEM.title()], bottom: [ITEM.machine, ITEM.time(), ITEM.agents] })]);
  const doc = dom.window.document;
  const row = doc.querySelector("[data-sidebar-row]");
  const original = row.innerHTML;
  decorate(dom);
  assert.equal(row.querySelectorAll("[data-t3plus-bot-detail]").length, 4);
  assert.equal(row.querySelectorAll("[data-t3plus-bot-time]").length, 1);
  doc.querySelector("[dir]").textContent = "Ops";
  row.setAttribute("aria-label", "Ops, acme");
  assert.equal(decorate(dom).length, 0);
  assert.equal(row.innerHTML, original.replace(BOT, "Ops"));
  assert.equal(row.hasAttribute(T3PLUS.botAttr), false);
});

test("a bot with its title and T3's time on the top line keeps both on the message's part of it", () => {
  const dom = sidebar([cardRow({ top: [ITEM.icon, ITEM.title(), ITEM.time(), ITEM.project], bottom: [ITEM.machine] })]);
  const doc = dom.window.document;
  decorate(dom);
  const top = linesOf(doc)[0];
  const [wrapper, slot] = top.children;
  assert.equal(top.hasAttribute("data-t3plus-bot-title-line"), true);
  // content.css lays the shared line out by these: the status beside the name, the rest under them.
  assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-top][data-t3plus-bot-title-line] > [data-t3plus-bot-status]")], [slot]);
  assert.deepEqual([...doc.querySelectorAll("[data-t3plus-bot-top][data-t3plus-bot-title-line] > :not([data-t3plus-bot-hide], [data-t3plus-bot-status])")], [wrapper]);
  assert.equal(wrapper.hasAttribute("data-t3plus-bot-time"), false, "the title's part is no time part");
  assert.deepEqual([...wrapper.children].map(shows), [true, true, true, true]);
  assert.equal(top.querySelector("[data-t3plus-bot-title-line] [data-t3plus-bot-time]"), timeOf(doc));
  assert.deepEqual([...wrapper.querySelectorAll("[data-t3plus-bot-detail]")].map((el) => el.dataset.t3plusBotDetail), ["badge", "project"]);
});

test("OLD's rows and NEW's default layout get no time mark (their time is in the status slot)", () => {
  const dom = sidebar([
    oldCardRow({ key: "env1:o1", title: `${DEFAULT_BOT_MARKER} Old` }),
    cardRow({ key: "env1:n1", title: `${DEFAULT_BOT_MARKER} New`, top: [ITEM.icon, ITEM.project, ITEM.spacer], middle: [ITEM.title(`${DEFAULT_BOT_MARKER} New`)], bottom: [ITEM.machine, ITEM.spacer, ITEM.agents], slot: "2h" }),
  ]);
  const doc = dom.window.document;
  assert.equal(decorate(dom).length, 2);
  assert.equal(doc.querySelectorAll("[data-t3plus-bot-time]").length, 0);
  for (const key of ["env1:o1", "env1:n1"]) {
    const row = doc.querySelector(`[data-sidebar-row="${key}"]`);
    const [top, middle, bottom] = row.querySelector(".relative.z-10").children;
    assert.equal(top.hasAttribute("data-t3plus-bot-top"), true, key);
    assert.equal(top.lastElementChild.hasAttribute("data-t3plus-bot-status"), true, key);
    assert.equal(middle.hasAttribute("data-t3plus-bot-title-line"), true, key);
    assert.equal(shows(bottom), key === "env1:n1", "only the new card has a machine or provider on this line");
    const details = [...row.querySelectorAll("[data-t3plus-bot-detail]")];
    assert.deepEqual(details.map((el) => el.dataset.t3plusBotDetail), key === "env1:o1" ? ["badge", "project"] : ["badge", "project", "environment", "models"]);
    assert.ok(details.every(shows));
  }
});

test("content.css: the name and status, single reply, then workspace, environment and model stack", () => {
  assert.match(ruleBody("[data-t3plus-bot-body]"), /display: flex !important;[\s\S]*flex-flow: row wrap !important;/);
  assert.match(ruleBody("[data-t3plus-bot-group]"), /display: contents !important;/);
  assert.match(ruleBody("[data-t3plus-bot-top]::after,\n[data-t3plus-bot-body]::after"), /flex: 0 0 100%;[\s\S]*height: 0;/);
  const order = (selector) => Number(ruleBody(selector).match(/order: (\d+);/)[1]);
  const details = ["badge", "project", "environment", "models"].map((kind) => `[data-t3plus-bot-detail="${kind}"]`);
  assert.deepEqual([
    "[data-t3plus-bot-status]", "[data-t3plus-bot-top]::after",
    "[data-t3plus-bot-title]", "[data-t3plus-bot-title-line] [data-t3plus-bot-time]", "[data-t3plus-bot-body]::after",
    ...details, ".t3plus-bot-subs",
  ].map(order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(ruleBody("[data-t3plus-bot-time]"), /flex: none;/);
  assert.match(ruleBody("[data-t3plus-bot-time] svg:not(button svg)"), /display: none !important;/);
  assert.match(ruleBody("[data-t3plus-bot-title]"), /max-width: none;[\s\S]*flex: 1 1 0 !important;/);
  assert.match(ruleBody(details.slice(1, 3).join(",\n")), /min-width: 0;[\s\S]*max-width: max-content;[\s\S]*text-overflow: ellipsis;/);
  assert.match(ruleBody(details[3]), /flex: none;[\s\S]*margin-inline-start: auto;/);
});

test("content.css: a bot's title line is one line where T3 keeps two for a wrapping title, and folds with no message to show", () => {
  const LINE = "[data-t3plus-bot-body] > [data-t3plus-bot-title-line]:not([data-t3plus-bot-top])";
  const WRAPPED = `${LINE}.h-10`;
  const FOLDS = `${LINE}:has(> [data-t3plus-bot-title=""]):not(:has([data-t3plus-bot-time]))`;
  const SPACED = '[data-t3plus-bot-title]:not([data-t3plus-bot-title=""]),\n[data-t3plus-bot-title-line] [data-t3plus-bot-time]';
  assert.match(ruleBody(SPACED), /margin-top: var\(--spacing, 0\.25rem\);/);
  assert.match(ruleBody("[data-t3plus-bot-title]::after"), /line-height: 1\.25rem;/);
  // NEW (SidebarThreadRow.tsx 1709-1716, 2150-2160): a wrapping title's line is h-10 where rows
  // keep one height, min-h-5 where they fit it; else h-5.
  const named = (n) => `${DEFAULT_BOT_MARKER} ${n}`;
  const wrap = (html, cls) => html.replace("pr-0.75 h-5 items-center", `pr-0.75 ${cls}`);
  const dom = sidebar([
    wrap(cardRow({ key: "env1:w1", title: named("Keep"), top: [ITEM.icon, ITEM.project], middle: [ITEM.title(named("Keep"))], bottom: [ITEM.machine], slot: "2h" }), "h-10 items-start"),
    wrap(cardRow({ key: "env1:w2", title: named("Fit"), top: [ITEM.icon, ITEM.project], middle: [ITEM.title(named("Fit"))], bottom: [ITEM.machine], slot: "2h" }), "min-h-5 items-start"),
    cardRow({ key: "env1:w3", title: named("One"), top: [ITEM.icon, ITEM.project], middle: [ITEM.title(named("One"))], bottom: [ITEM.machine], slot: "2h" }),
    cardRow({ key: "env1:w4", title: named("Time"), top: [ITEM.icon, ITEM.project], middle: [ITEM.machine], bottom: [ITEM.title(named("Time")), ITEM.time()] }),
    // A wrapping title on a shared top line is h-10 too: no title line of its own.
    cardRow({ key: "env1:w5", title: named("Top"), top: [ITEM.icon, ITEM.title(named("Top"))], bottom: [ITEM.machine], slot: "2h" }).replace("gap-1.5 h-5 items-center", "gap-1.5 h-10 items-start"),
    oldCardRow({ key: "env1:w6", title: named("Old") }),
    // A title on the top line with T3's time beside it.
    cardRow({ key: "env1:w7", title: named("TopTime"), top: [ITEM.icon, ITEM.title(named("TopTime")), ITEM.time(), ITEM.spacer], bottom: [ITEM.machine] }),
  ]);
  const doc = dom.window.document;
  const lineOf = (key) => doc.querySelector(`[data-sidebar-row="${key}"] [data-t3plus-bot-title]`).closest("[data-t3plus-bot-title-line]");
  const decorateWith = (preview) => {
    for (const row of doc.querySelectorAll("[data-sidebar-row]")) noteBotRowChanges([{ target: row }]);
    const scan = scanSidebar(findSidebarInner(doc));
    decorateBotRows(doc, scan, classifyBots(scan, DEFAULT_BOT_MARKER), {}, () => preview);
  };
  decorateWith("Deployed the fix.");
  assert.deepEqual([...doc.querySelectorAll(WRAPPED)], [lineOf("env1:w1")], "only a wrapping title's own line kept at two lines");
  assert.equal(doc.querySelectorAll(FOLDS).length, 0, "a message shows: no line folds");
  // No message yet (no feed entry for the bot): the empty lines fold, as OLD's does by itself.
  decorateWith("");
  assert.deepEqual([...doc.querySelectorAll(FOLDS)], ["env1:w1", "env1:w2", "env1:w3", "env1:w6"].map(lineOf));
  assert.equal(lineOf("env1:w4").querySelector("[data-t3plus-bot-time]")?.textContent, "2h", "T3's time beside the title keeps its line");
  // OLD's title line has no height of its own: the rule changes nothing there.
  assert.doesNotMatch(lineOf("env1:w6").className, /(^| )(min-)?h-/);
  // A title on the top line (NEW): the message's row of that line folds, as a title line of
  // its own does, unless T3's time shows on it. OLD has no such line.
  const TOP_FOLDS = '[data-t3plus-bot-top][data-t3plus-bot-title-line]:has([data-t3plus-bot-title=""]):not(:has([data-t3plus-bot-time]))';
  assert.deepEqual([...doc.querySelectorAll(SPACED)].map((item) => item.closest("[data-t3plus-bot-title-line]")), [lineOf("env1:w4"), lineOf("env1:w7")]);
  assert.ok([...doc.querySelectorAll("[data-t3plus-bot-title-line]")].every((line) => line.hasAttribute("data-t3plus-bot-group")), "T3's fixed heights all yield to the content");
  assert.deepEqual([...doc.querySelectorAll(TOP_FOLDS)], [lineOf("env1:w5")]);
  assert.equal(lineOf("env1:w7").querySelector("[data-t3plus-bot-time]")?.textContent, "2h", "T3's time beside a top title keeps the message's row");
  decorateWith("Deployed the fix.");
  assert.equal(doc.querySelectorAll(TOP_FOLDS).length, 0, "a message shows: the top line keeps its two rows");
});

test("a bot row being renamed is no bot until its title is back: T3's input shows, nothing of t3+'s hides it", () => {
  const dom = sidebar([cardRow({ top: [ITEM.icon, ITEM.project], middle: [ITEM.title()], bottom: [ITEM.machine], slot: "2h" })]);
  const doc = dom.window.document;
  decorate(dom);
  const row = doc.querySelector("[data-sidebar-row]");
  assert.equal(row.hasAttribute(T3PLUS.botAttr), true);
  // T3 swaps the title span for its rename input (ThreadRenameInput): the title cannot be read.
  const span = doc.querySelector("[dir]");
  const input = doc.createElement("input");
  input.setAttribute("dir", "auto");
  input.value = BOT;
  span.replaceWith(input);
  assert.equal(decorate(dom).length, 0);
  assert.equal(row.hasAttribute(T3PLUS.botAttr), false, "T3's own row while renaming");
  assert.equal(shows(input), true);
  assert.equal(doc.querySelectorAll("[data-t3plus-bot-hide]").length, 0);
  // The rename done: a bot again.
  input.replaceWith(span);
  assert.equal(decorate(dom).length, 1);
  assert.equal(row.hasAttribute(T3PLUS.botAttr), true);
});

test("the actions label t3+ puts back is T3's latest, also once T3 wrote t3+'s words itself", () => {
  const dom = createDom("/", `<header data-chat-header><nav aria-label="Thread breadcrumb"><button type="button" aria-label="Thread-Aktionen für ${BOT}" aria-haspopup="menu"><h2 dir="ltr">${BOT}</h2><svg data-thread-title-chevron aria-hidden="true"></svg></button></nav></header>`);
  const doc = dom.window.document;
  const button = doc.querySelector("button");
  const bot = { key: "env1:a", titleLabel: "Ops", status: "idle", thread: { title: BOT }, prefs: {} };
  decorateBotBreadcrumb(doc, bot);
  assert.equal(button.getAttribute("aria-label"), "Thread-Aktionen für Ops");
  // The marker taken off in T3, the thread still a bot (every thread is one by default): T3's label is t3+'s words.
  doc.querySelector("h2").textContent = "Ops";
  button.setAttribute("aria-label", "Thread-Aktionen für Ops");
  // Screenshot mode names it: made from that label, which is kept as T3's.
  decorateBotBreadcrumb(doc, { ...bot, titleLabel: "Atlas", thread: { title: "Ops" } });
  assert.equal(button.getAttribute("aria-label"), "Thread-Aktionen für Atlas");
  decorateBotBreadcrumb(doc, null);
  assert.equal(button.getAttribute("aria-label"), "Thread-Aktionen für Ops", "T3's latest label, not the marked one from before");
});

// ---------- Screenshot mode ----------

/** A slim row (settled or snoozed, outside a folder): its project only in its badge and label. */
const slimRow = ({ key = "env1:s1", title = "Fix login", label, titleHtml = null }) => `
  <li data-thread-item="${key}"><div role="button" tabindex="0" data-sidebar-row="${key}" data-sidebar-parent="shelf:settled" aria-label="${label}" data-testid="sidebar-row-slim" class="flex h-9 items-center gap-2.5 px-2.5">
    <div class="contents"><span class="flex shrink-0 items-center transition-opacity opacity-40 grayscale">${ITEM.icon}</span>
      ${titleHtml ?? `<span class="min-w-0 text-start text-sm truncate" dir="ltr">${title}</span>`}
      <span class="relative ml-auto flex h-6 min-w-8 shrink-0 items-center justify-end"><span class="inline-flex justify-end tabular-nums text-secondary-label"><span class="text-xs">2d</span></span></span>
    </div></div></li>`;

test("slim bots keep the native project badge and any machine and provider items", () => {
  const dom = sidebar([slimRow({ title: BOT, label: `${BOT}, acme`, titleHtml: ITEM.title() + ITEM.machine + ITEM.agents })]);
  const doc = dom.window.document;
  decorate(dom);
  const row = doc.querySelector('[data-t3plus-bot-body="slim"]');
  const details = [...row.querySelectorAll("[data-t3plus-bot-detail]")];
  assert.deepEqual(details.map((el) => el.dataset.t3plusBotDetail), ["badge", "environment", "models"]);
  assert.equal(details[0].querySelector("img"), row.querySelector("img"));
  assert.ok(details.every(shows));
  assert.ok(shows(row.querySelector("[data-t3plus-bot-status]")));
});

/** The letters screenshot mode drew on the slim row's badge (its --t3plus-demo-badge SVG). */
function badgeLetters(img) {
  const value = decodeURIComponent(img.style.getPropertyValue("--t3plus-demo-badge"));
  return /<text[^>]*>([^<]*)<\/text>/.exec(value)?.[1] ?? null;
}

function demoOn(rows) {
  const doc = sidebar(rows).window.document;
  const demo = createDemoMode(doc);
  demo.apply({ sidebarInner: doc.querySelector(T3_SELECTORS.sidebarInner) });
  return { doc, demo };
}

test("screenshot mode reads a slim row's project past a status word in another language", () => {
  const { doc, demo } = demoOn([slimRow({ label: "Fix login, Arbeitet, acme" })]);
  const img = doc.querySelector("img");
  assert.equal(img.getAttribute("data-t3plus-demo-badge"), "");
  assert.equal(badgeLetters(img), projectInitials(demo.label("project", "acme")), "the project's stand-in, not one for \"Arbeitet, acme\"");
  // In English, as before.
  const en = demoOn([slimRow({ label: "Fix login, Working, acme" })]);
  assert.equal(badgeLetters(en.doc.querySelector("img")), projectInitials(en.demo.label("project", "acme")));
});

test("screenshot mode reads a slim row's title as the sidebar does, not with the copy T3 shimmers over it", () => {
  const shimmering = '<span class="min-w-0 text-start text-sm relative truncate text-muted-foreground" dir="ltr">Fix login<span aria-hidden="true" class="live-activity-focus pointer-events-none absolute inset-y-0 select-none"><span class="live-activity-focus-counter block"><span class="live-activity-focus-aligned block truncate">Fix login</span></span></span></span>';
  const { doc, demo } = demoOn([slimRow({ label: "Fix login, Working, acme", titleHtml: shimmering })]);
  const img = doc.querySelector("img");
  assert.equal(img.getAttribute("data-t3plus-demo-badge"), "", "the badge is covered");
  assert.equal(badgeLetters(img), projectInitials(demo.label("project", "acme")));
  assert.notEqual(doc.querySelector("[dir]").firstChild.nodeValue, "Fix login", "the title has its stand-in");
});

test("screenshot mode keeps a project named with a comma whole when the sidebar has shown it", () => {
  const card = cardRow({ key: "env1:c1", title: "Plan launch", label: "Plan launch, Acme, Inc.", top: [ITEM.icon, ITEM.project.replace("acme", "Acme, Inc.")], middle: [ITEM.title("Plan launch")], slot: "2h" });
  const { doc, demo } = demoOn([card, slimRow({ label: "Fix login, Arbeitet, Acme, Inc." })]);
  const img = doc.querySelector('[data-sidebar-row="env1:s1"] img');
  assert.equal(badgeLetters(img), projectInitials(demo.label("project", "Acme, Inc.")));
  // English: the known word goes, the rest is the project, commas and all.
  const en = demoOn([slimRow({ label: "Fix login, Working, Acme, Inc." })]);
  assert.equal(badgeLetters(en.doc.querySelector("img")), projectInitials(en.demo.label("project", "Acme, Inc.")));
});

test("screenshot mode on builds up to 2026-11-16 reads the rest of a slim row's label as its project, commas and all (they word every status in English)", () => {
  const cases = [["0.1.10-nightly.20261116.4800", "Acme, Inc."], ["0.1.15-nightly.20261206.5838", "Inc."], ["unknown", "Inc."], [null, "Inc."], [undefined, "Inc."]];
  for (const [version, project] of cases) {
    const dom = sidebar([slimRow({ label: "Fix login, Acme, Inc." })]);
    if (version !== undefined) dom.window.__t3plusBoot = { t3Version: version };
    const doc = dom.window.document;
    const demo = createDemoMode(doc);
    demo.apply({ sidebarInner: doc.querySelector(T3_SELECTORS.sidebarInner) });
    // Newer builds word a status in the page's language: there the project not yet seen is the label's last part.
    assert.equal(badgeLetters(doc.querySelector("img")), projectInitials(demo.label("project", project)), String(version));
  }
});

test("screenshot mode leaves the composer's permissions control as it is, in any language; the machine is still covered", () => {
  const control = (attrs, icon, text) => `<button type="button" class="relative inline-flex shrink-0 ms-auto min-w-0" ${attrs} data-composer-context-control aria-haspopup="menu"><svg class="lucide lucide-${icon} size-3" aria-hidden="true"></svg><span data-composer-label class="min-w-0"><span data-composer-label-motion class="block w-full min-w-0 truncate">${text}</span></span></button>`;
  for (const [lang, permissions] of [
    ["English", control('aria-label="Permissions: Full access"', "shield-off", "Full access")],
    ["German", control('aria-label="Berechtigungen: Vollzugriff"', "shield-off", "Vollzugriff")],
    ["German, supervised", control('aria-label="Berechtigungen: Überwacht"', "lock", "Überwacht")],
  ]) {
    const dom = createDom("/", `<div data-chat-composer-overlay="true"><div data-chat-composer-surface="true"></div>
      <div class="flex"><button type="button" data-composer-context-control data-composer-shortcut="composer.host" aria-label="Run on studio-mac"><svg class="lucide lucide-laptop"></svg><span data-composer-label><span data-composer-label-motion>studio-mac</span></span></button>${permissions}</div></div>`);
    const doc = dom.window.document;
    const [machine, perms] = doc.querySelectorAll("[data-composer-label-motion]");
    const before = perms.textContent;
    const demo = createDemoMode(doc);
    demo.apply({});
    assert.equal(perms.textContent, before, `${lang}: T3's word for the mode stays`);
    assert.notEqual(machine.textContent, "studio-mac", `${lang}: the machine has its stand-in`);
    demo.restore();
    assert.equal(machine.textContent, "studio-mac");
  }
});

// ---------- Project color ----------

test("a bot takes its project's color from the badge on another line of an arranged card (NEW); OLD's top line as before", () => {
  const scan = { folders: new Map() };
  const colorOf = (html) => threadProjectColor(scan, { folderKey: null, row: createDom("/", `<ul>${html}</ul>`).window.document.querySelector("[data-sidebar-row]") });
  assert.equal(colorOf(cardRow({ top: [ITEM.project], middle: [ITEM.icon, ITEM.title()] })), "#059669", "the icon on the middle line");
  assert.equal(colorOf(cardRow({ top: [ITEM.project], middle: [ITEM.title()], bottom: [ITEM.icon, ITEM.machine] })), "#059669", "on the meta line");
  assert.equal(colorOf(cardRow({ top: [ITEM.icon, ITEM.project], middle: [ITEM.title()] })), "#059669", "on the top line");
  assert.equal(colorOf(cardRow({ top: [ITEM.project], middle: [ITEM.title()], bottom: [ITEM.machine] })), null, "no badge shown: no color");
  // A project icon still loading (a hidden <img>) is not its badge.
  assert.equal(colorOf(cardRow({ top: [ITEM.project], middle: [ITEM.icon.replace("<img ", "<img hidden "), ITEM.title()] })), null);
  assert.equal(colorOf(oldCardRow({})), "#059669", "OLD's badge on its top line");
});
