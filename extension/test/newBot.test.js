import assert from "node:assert/strict";
import { test } from "node:test";
import { loadBotClient } from "../src/botClient.js";
import { DEFAULT_BOT_MARKER, STORAGE_KEYS } from "../src/config.js";
import { normalizeManualBots } from "../src/bots.js";
import { suggestName } from "../src/newBot.js";
import { SUPER_AGENT_PROMPT } from "../src/superAgent.js";
import { createApp, createDom, settle } from "./helpers.js";

const project = { environmentId: "env", projectId: "here" };
const selection = { instanceId: "provider", model: "model", options: [{ id: "reasoningEffort", value: "high" }] };

async function setup() {
  const dom = createDom("/env/old", `
    <div data-slot="sidebar-inner"><div class="isolate"><div><input type="search" role="combobox"></div>
        <div class="shrink-0">
          <button class="size-7" aria-label="Projekte" aria-haspopup="listbox" aria-expanded="false"></button>
          <button class="size-7" aria-label="Neuer Thread"></button>
        </div>
      </div>
      <ul><li data-testid="sidebar-project-folder"><button data-sidebar-row="folder:work"></button>
        <span><button data-sidebar-action-for="folder:work"></button></span>
      </li></ul>
    </div>`);
  const win = dom.window;
  const doc = win.document;
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector("input").focus(); };
  const created = [];
  const prompts = new Map();
  const draft = {
    stickyActiveProvider: null, stickyModelSelectionByProvider: {},
    setPrompt: ({ environmentId, threadId }, text) => prompts.set(environmentId + ":" + threadId, text),
    getDraftSession: (id) => id === "abc" ? { environmentId: "env", projectId: "draft-project" } : null,
  };
  const runtime = {
    Nw: { get: () => true }, Ko: { getState: () => draft }, mt: () => ({}),
    Qt: () => ({ serverConfig: { settings: {} } }), $t: () => [],
    Ca: () => ({ settings: { defaultModelSelection: selection, defaultRuntimeMode: "on-request" } }),
    Pv: ({ defaultSelection }) => ({ selection: defaultSelection }), Wc: () => null,
    gE: async (_, command, args) => {
      assert.equal(command, sidebar.YS.create);
      created.push(args);
      return { _tag: "Success" };
    },
  };
  const sidebar = {
    YS: { create: { label: "environment-data:commands:thread:create" } },
    Fp: ({ threadId }) => threadId === "old" ? project : null,
    Mp: () => ({}), Np: () => [], Th: () => ({}), $d: { getState: () => ({}) }, Cm: () => true,
    To: () => [{ projectKey: "work", targetProject: { environmentId: "remote", id: "other" } }],
    wo: ({ groups }) => groups, xm: async () => {},
    Ip: () => [
      { ...project, title: DEFAULT_BOT_MARKER + " 灯塔" },
      { ...project, projectId: "other", title: "海豚" },
      ...created.map(({ environmentId, input }) => ({ environmentId, ...input })),
    ],
  };
  const modules = {
    "diffRendering-CKlYK1FA.js": runtime,
    "collapsible-BlSZ7nae.js": sidebar,
    "refresh-icon-B6yTr2hW.js": { m: () => project, p: () => null },
  };
  for (const file of Object.keys(modules)) {
    doc.head.insertAdjacentHTML("beforeend", `<link rel="modulepreload" href="/assets/${file}">`);
  }
  const connect = () => loadBotClient(win, (url) => modules[url.split("/").pop()]);
  const { app, storage } = createApp(dom, undefined, { loadBotClient: connect });
  await app.start();
  const el = (selector) => doc.querySelector(selector);
  const show = async (folder = false) => {
    el((folder ? "[data-sidebar-action-for]" : ".size-7") + " + .t3plus-new-bot").click();
    await settle();
    return el("dialog input");
  };
  const confirm = () => el('dialog [type="submit"]').click();
  return { win, doc, app, runtime, draft, sidebar, storage, created, prompts, el, show, confirm, connect };
}

test("New Bot suggests a different unused name, supports cancel, Escape and backdrop, and cleans up", async () => {
  const { win, app, doc, created, el, show, confirm, connect } = await setup();
  app.watcher.flush();
  assert.equal(doc.querySelectorAll(".t3plus-new-bot").length, 2);
  assert.deepEqual((await connect()).titles(project), [DEFAULT_BOT_MARKER + " 灯塔"]);
  const first = await show();
  assert.equal(doc.activeElement, first);
  const initial = first.value;
  assert.ok(initial && initial !== "灯塔");
  first.value = "   ";
  first.dispatchEvent(new win.Event("input"));
  assert.ok(el("dialog [type=submit]").disabled);
  confirm();
  el("dialog [type=button]").click();
  assert.equal(el("dialog"), null);
  assert.notEqual((await show()).value, initial);
  el("dialog").dispatchEvent(new win.Event("cancel", { cancelable: true }));
  assert.equal(el("dialog"), null);
  await show();
  el("dialog").click();
  assert.equal(el("dialog"), null);
  await show();
  app.stop();
  assert.equal(el(".t3plus-new-bot, dialog"), null);
  assert.deepEqual(created, []);
});

test("the header button remains usable before the first thread and follows native disabled state", async () => {
  const { doc, app, el, show } = await setup();
  el("ul").remove();
  const native = el('[aria-label="Neuer Thread"]');
  native.setAttribute("aria-label", "新建会话");
  native.classList.remove("size-7");
  native.disabled = true;
  app.watcher.flush();
  assert.equal(doc.querySelectorAll(".t3plus-new-bot").length, 1);
  assert.equal(native.nextElementSibling.disabled, true);
  native.disabled = false;
  app.watcher.flush();
  native.nextElementSibling.click();
  await settle();
  assert.ok(el("dialog input").value);
});

test("idle creations keep the user title, project, provider options and bot choice with either switch value", async () => {
  const { app, win, storage, created, show, confirm, el, prompts } = await setup();
  await app.actions.setSidebarFeature("superAgent", true);
  (await show()).value = "  小船  ";
  confirm();
  confirm();
  await settle();
  app.watcher.flush();
  assert.equal(created.length, 1);
  const { threadId } = created[0].input;
  assert.deepEqual(created[0], { environmentId: "env", input: {
    threadId, title: "小船", modelSelection: selection, projectId: "here",
    runtimeMode: "on-request", interactionMode: "default", branch: null, worktreePath: null,
  } });
  assert.equal(win.location.pathname, "/env/" + threadId);
  assert.equal(el("dialog"), null);
  assert.equal(prompts.get("env:" + threadId), SUPER_AGENT_PROMPT + "\n\n");
  await app.actions.setSidebarFeature("superAgent", false);
  const name = (await show(true)).value;
  confirm();
  await settle();
  app.watcher.flush();
  const other = created[1].input;
  assert.notEqual(other.threadId, threadId);
  assert.equal(other.title, name);
  assert.equal(other.projectId, "other");
  assert.equal(win.location.pathname, "/remote/" + other.threadId);
  assert.equal(prompts.size, 1);
  assert.equal(prompts.get("env:" + threadId), SUPER_AGENT_PROMPT + "\n\n");
  assert.deepEqual(storage.area.data.get(STORAGE_KEYS.manualBots), { ["env:" + threadId]: true, ["remote:" + other.threadId]: true });
});

test("two bots in one project get independent idle threads, native drafts and desktop routes", async () => {
  const { win, app, draft, created, prompts, show, confirm, connect } = await setup();
  win.location.hash = "#/env/old";
  await app.actions.setSidebarFeature("superAgent", true);
  for (const title of ["松鼠", "海鸥"]) {
    (await show()).value = title;
    confirm();
    await settle();
    const { input } = created.at(-1);
    assert.equal(input.projectId, "here");
    assert.equal(input.title, title);
    assert.equal(win.location.hash, "#/env/" + input.threadId);
    assert.equal(prompts.get("env:" + input.threadId), SUPER_AGENT_PROMPT + "\n\n");
    if (title === "松鼠") draft.setPrompt({ environmentId: "env", threadId: input.threadId }, "编辑中的需求");
  }
  assert.equal(created.length, 2);
  assert.notEqual(created[0].input.threadId, created[1].input.threadId);
  assert.equal(prompts.get("env:" + created[0].input.threadId), "编辑中的需求");
  assert.deepEqual((await connect()).titles(project).slice(-2), ["松鼠", "海鸥"]);
});

test("a rejected creation keeps the name editable and leaves no pending message", async () => {
  const { win, app, runtime, el, show, confirm, prompts } = await setup();
  await app.actions.setSidebarFeature("superAgent", true);
  runtime.gE = async () => ({ _tag: "Failure" });
  const input = await show();
  const before = input.value;
  confirm();
  await settle();
  assert.ok(el("dialog [role=alert]").textContent);
  assert.equal(input.disabled, false);
  assert.equal(input.value, before);
  assert.equal(win.location.pathname, "/env/old");
  assert.equal(prompts.size, 0);
});

test("a draft failure after creation opens the committed thread without offering duplicate creation", async () => {
  const { app, win, draft, created, show, confirm, el } = await setup();
  await app.actions.setSidebarFeature("superAgent", true);
  draft.setPrompt = () => { throw new Error("storage"); };
  let warning;
  win.alert = (message) => { warning = message; };
  await show();
  confirm();
  await settle();
  assert.match(warning, /未能预置/);
  assert.equal(created.length, 1);
  assert.equal(el("dialog"), null);
  assert.equal(win.location.pathname, "/env/" + created[0].input.threadId);
});

test("without a configured model the native provider selection and its options are preserved", async () => {
  const { runtime, draft, created, prompts, connect } = await setup();
  runtime.Ca = () => ({ settings: { defaultModelSelection: null, defaultRuntimeMode: "on-request" } });
  draft.stickyActiveProvider = "provider";
  draft.stickyModelSelectionByProvider.provider = selection;
  const client = await connect();
  await client.create(project, "松鼠", null);
  assert.deepEqual(created[0].input.modelSelection, selection);
  draft.stickyActiveProvider = null;
  await assert.rejects(() => client.create(project, "星星", SUPER_AGENT_PROMPT), /默认模型/);
  assert.equal(created.length, 1);
  assert.equal(prompts.size, 0);
});

test("draft, project and folder targets use the native project refs", async () => {
  const { connect, sidebar } = await setup();
  const client = await connect();
  assert.deepEqual(client.project("/draft/abc"), { environmentId: "env", projectId: "draft-project" });
  assert.deepEqual(client.project("/projects/work"), { environmentId: "remote", projectId: "other" });
  assert.deepEqual(client.project("/"), project);
  assert.equal(client.project("/env/old", "missing"), null);
  sidebar.$d.getState = () => ({ sidebarProjectScopeKeys: ["work"] });
  sidebar.Oo = ({ groups, keys }) => ({ projectGroups: groups.filter((g) => keys.includes(g.projectKey)) });
  sidebar.Mu = ({ scopedProjectGroups }) => ({ environmentId: scopedProjectGroups[0].targetProject.environmentId, projectId: "other" });
  assert.deepEqual((await connect()).project("/env/old"), { environmentId: "remote", projectId: "other" });
});

test("unknown builds and unrelated preloads never dispatch or import a guessed module", async () => {
  const { win, doc, created, sidebar, show, el } = await setup();
  sidebar.YS.create.label = "unrelated";
  await show();
  assert.match(el("dialog [role=alert]").textContent, /不支持/);
  assert.ok(el("dialog [type=submit]").disabled);
  doc.head.querySelector("link").href = "https://other.invalid/assets/diffRendering-CKlYK1FA.js";
  await assert.rejects(loadBotClient(win, () => assert.fail("unexpected import")), /不支持/);
  assert.deepEqual(created, []);
});

test("suggestions and Bot choices stay independent beyond the noun list and 200 threads", () => {
  const titles = [];
  for (let i = 0; i < 205; i += 1) titles.push(suggestName(titles));
  assert.equal(new Set(titles).size, titles.length);
  const choices = Object.fromEntries(titles.map((_, index) => ["env:" + index, true]));
  assert.deepEqual(normalizeManualBots(choices), choices);
});
