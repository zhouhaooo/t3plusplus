import assert from "node:assert/strict";
import { test } from "node:test";
import { botMapper } from "../../inject/bot-map.mjs";
import { loadBotClient, loadBotReplies } from "../src/botClient.js";
import { createRemoteReplies } from "../src/botFeed.js";
import { DEFAULT_BOT_MARKER, STORAGE_KEYS } from "../src/config.js";
import { normalizeManualBots } from "../src/bots.js";
import { suggestName } from "../src/newBot.js";
import { SUPER_AGENT_PROMPT } from "../src/superAgent.js";
import { createScopesStore } from "../src/settingsScopes.js";
import { createApp, createDom, createFakeChromeStorage, settle } from "./helpers.js";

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
  win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const created = [];
  const prompts = new Map();
  const draft = {
    stickyActiveProvider: null, stickyModelSelectionByProvider: {},
    setPrompt: ({ environmentId, threadId }, text) => prompts.set(environmentId + ":" + threadId, text),
    getDraftSession: (id) => id === "abc" ? { environmentId: "env", projectId: "draft-project" } : null,
  };
  const runtime = {
    Nw: { get: () => true }, Ko: { getState: () => draft }, mt: () => ({}), Oa: { label: ["web-primary-environment-id"] },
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
    YS: { create: { label: "environment-data:commands:thread:create", run() {} } },
    Fp: ({ threadId }) => threadId === "old" ? project : null,
    Mp: (ref) => sidebar.Np().find((p) => ref.environmentId === p.environmentId && ref.projectId === p.id),
    Np: () => [
      { environmentId: "env", id: "here", title: "Local", workspaceRoot: "/local" },
      { environmentId: "remote", id: "other", title: "Remote", workspaceRoot: "/remote" },
    ],
    Th: () => ({}), $d: { getState: () => ({ projectOrder: [] }) }, Cm: () => true,
    Oo: ({ groups }) => ({ projectGroups: groups }), Mu: () => null,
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
  const storage = createFakeChromeStorage();
  const { app } = createApp(dom, storage, { loadBotClient: connect, scopesStore: createScopesStore(storage.area, storage.onChanged) });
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

test("linked bots use the visible thread's latest assistant reply and release T3's subscription", async () => {
  const dom = createDom("/", '<link rel="modulepreload" href="/assets/thread.js">');
  const win = dom.window;
  const ref = { environmentId: "work", threadId: "thread:one" };
  let send, visible, updates = 0, released = 0;
  const observed = new Set();
  win.IntersectionObserver = class {
    constructor(cb) { visible = (target, isIntersecting) => cb([{ target, isIntersecting }]); }
    observe(row) { observed.add(row); }
    unobserve(row) { observed.delete(row); }
    disconnect() { observed.clear(); }
  };
  win.__t3plusBoot = { botBindings: Object.fromEntries(["thread", "registry", "primary"].map((name) => [name, { file: "thread.js", name }])) };
  const mod = {
    primary: { label: ["web-primary-environment-id"] },
    thread() {},
    registry: {
      get: () => "local",
      subscribe(atom, cb, options) {
        assert.deepEqual(atom, ref);
        assert.ok(options.immediate);
        send = (messages, environmentId = "work") => cb({ environmentId, projection: { thread: { id: ref.threadId }, messages } });
        send([{ role: "user", text: "private prompt" }]);
        return () => { released++; };
      },
    },
    store: { threadAtom: (ref) => ref, visibleTurnItemsAtom() {} },
  };
  const replies = createRemoteReplies(win, () => loadBotReplies(win, () => mod), () => { updates++; });
  const row = win.document.createElement("div");
  const bots = [{ key: "work:thread:one", thread: { row } }, { key: "local:thread:one", thread: { row: win.document.body } }];
  replies.sync(bots);
  await settle();
  replies.sync(bots);
  assert.deepEqual([...observed], [row]);
  assert.equal(send, undefined, "nothing fetched for hidden rows");
  visible(row, true);
  assert.equal(replies.preview(row), "暂无回复");
  send([{ role: "assistant", text: "Other" }], "other");
  assert.equal(replies.preview(row), "暂无回复");
  const messages = [{ role: "assistant", text: "First" }, { role: "assistant", text: "**更新**\n [完成](url)" }, { role: "user", text: "Next" }, { role: "assistant", text: "" }];
  send(messages);
  assert.equal(replies.preview(row), "完成");
  const n = updates;
  send(messages);
  replies.sync(bots);
  assert.equal(updates, n, "no resubscribe or redrawing identical replies");
  send([{ role: "assistant", text: "前文".repeat(4000) + "\r\n~~~sh\r\necho ok\r\n~~~\r\n \t" }]);
  assert.equal(replies.preview(row), "echo ok", "select the last line before trimming to preview length");
  send([{ role: "assistant", text: "标题\r最后一行\r" }, { role: "assistant", text: "\n```\n " }]);
  assert.equal(replies.preview(row), "最后一行", "an empty code fence is not a reply");
  send([{ role: "assistant", text: "🤖".repeat(400) }]);
  assert.equal(replies.preview(row), "🤖".repeat(279) + "…");
  visible(row, false);
  assert.equal(released, 1);
  visible(row, true);
  replies.sync([]);
  assert.equal(released, 2);
  assert.equal(replies.preview(row), undefined);
  replies.sync(bots);
  visible(row, true);
  replies.stop();
  assert.equal(released, 3);
  assert.equal(observed.size, 0);
});

function installPalette(win) {
  let state = { open: false, session: 5 };
  const listeners = new Set();
  const palette = {
    getState: () => state,
    setState: (next) => {
      state = { ...state, ...next };
      for (const listener of listeners) listener(state);
    },
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  win.__t3plusBotPalette = () => palette;
  return {
    palette, listeners,
    async finish(ref) {
      const { openIntent } = state;
      assert.equal(openIntent.kind, "new-thread-in");
      palette.setState({ open: false, openIntent: null });
      if (ref) await openIntent.t3plusPick(ref);
      await settle();
    },
  };
}

test("the native picker preserves the name and switches the Bot's project and environment only on confirmation", async () => {
  const { win, created, el, show, confirm, runtime } = await setup();
  const { palette, listeners, finish } = installPalette(win);
  runtime.Qt = (id) => ({ label: id, serverConfig: { settings: { id } } });
  runtime.Ca = ({ id }, projectId) => ({ settings: { defaultModelSelection: { model: id + "/" + projectId } } });
  const name = await show();
  name.value = "自由命名";
  const button = el("button.t3plus-bot-project");
  assert.match(button.title, /Local.*local/);
  button.click();
  assert.equal(el("dialog").open, false);
  assert.equal(palette.getState().session, 6);
  confirm();
  await finish({ environmentId: "remote", projectId: "other" });
  assert.equal(el("dialog").open, true);
  assert.equal(name.value, "自由命名");
  assert.match(button.title, /Remote.*remote.*\/remote/);
  button.click();
  await finish(); // Escape, Back, or dismissing the palette
  assert.match(button.title, /Remote/);
  assert.equal(listeners.size, 0);
  assert.equal(created.length, 0);
  confirm();
  assert.equal(button.disabled, true);
  await settle();
  assert.equal(created.length, 1);
  assert.equal(created[0].environmentId, "remote");
  assert.equal(created[0].input.projectId, "other");
  assert.equal(created[0].input.title, "自由命名");
  assert.deepEqual(created[0].input.modelSelection, { model: "remote/other" });
});

test("No project opens T3's scratch project only after confirmation", async () => {
  const { win, runtime, sidebar, created, el, show, confirm } = await setup();
  const { finish } = installPalette(win);
  let opened = 0;
  sidebar.projects = { openScratch: { label: "environment-data:projects:open-scratch", run() {} } };
  const run = runtime.gE;
  runtime.gE = (registry, command, args) => {
    if (command !== sidebar.projects.openScratch) return run(registry, command, args);
    opened++;
    assert.equal(args.environmentId, "remote");
    return { _tag: "Success", value: { environmentId: "remote", id: "other" } };
  };
  await show();
  el("button.t3plus-bot-project").click();
  await finish({ environmentId: "remote", projectId: null });
  assert.match(el("button.t3plus-bot-project").title, /无项目/);
  assert.equal(opened, 0);
  assert.equal(created.length, 0);
  confirm();
  await settle();
  assert.equal(opened, 1);
  assert.equal(created[0].input.projectId, "other");
  assert.equal(created[0].environmentId, "remote");
});

test("stopping the extension closes only its own picker and leaves no subscription", async () => {
  const { win, el, show, app, created } = await setup();
  const { palette, listeners } = installPalette(win);
  await show(true);
  const button = el("button.t3plus-bot-project");
  assert.match(button.title, /Remote/);
  button.click();
  assert.equal(listeners.size, 1);
  app.stop();
  await settle();
  assert.equal(listeners.size, 0);
  assert.equal(palette.getState().open, false);
  assert.equal(el("dialog"), null);
  assert.equal(created.length, 0);
});

test("without a palette hook the project list can change the target or supply a missing default", async () => {
  const { win, sidebar, el, show, confirm, created } = await setup();
  sidebar.To = () => [];
  const name = await show(true);
  assert.equal(el("dialog [type=submit]").disabled, true);
  const select = el("select.t3plus-bot-project");
  assert.equal(select.selectedIndex, 0);
  select.selectedIndex = 2;
  select.dispatchEvent(new win.Event("change"));
  assert.ok(name.value);
  confirm();
  await settle();
  assert.equal(created[0].input.projectId, "other");
  assert.equal(created[0].environmentId, "remote");
});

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

test("a new Bot copies its destination's custom prompt once, only when enabled", async () => {
  const { app, storage, created, prompts, show, confirm } = await setup();
  await app.actions.setSidebarFeature("superAgent", true);
  const custom = "Coordinate work.\n  Keep indentation.\n{task}";
  await app.actions.setSidebarFeature("superAgentPrompt", custom);
  await storage.area.set({ [STORAGE_KEYS.scopes]: { version: 1, overrides: { "*|remote": { "sidebar.superAgentPrompt": "远程提示词" } } } });
  await show();
  confirm();
  await settle();
  const first = "env:" + created[0].input.threadId;
  assert.equal(prompts.get(first), custom + "\n\n");
  await show(true);
  confirm();
  await settle();
  assert.equal(prompts.get("remote:" + created[1].input.threadId), "远程提示词\n\n");
  await app.actions.setSidebarFeature("superAgent", false);
  await show();
  confirm();
  await settle();
  assert.equal(prompts.size, 2);
  assert.equal(prompts.get(first), custom + "\n\n");
  assert.equal(created.length, 3);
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
  sidebar.$d.getState = () => ({ projectOrder: [], sidebarProjectScopeKeys: ["work"] });
  sidebar.Oo = ({ groups, keys }) => ({ projectGroups: groups.filter((g) => keys.includes(g.projectKey)) });
  sidebar.Mu = ({ scopedProjectGroups }) => ({ environmentId: scopedProjectGroups[0].targetProject.environmentId, projectId: "other" });
  assert.deepEqual((await connect()).project("/env/old"), { environmentId: "remote", projectId: "other" });
});

test("unknown builds and unrelated preloads never dispatch or import a guessed module", async () => {
  const { win, doc, created, sidebar, show, el } = await setup();
  sidebar.YS.create.label = "unrelated";
  await show();
  assert.match(el("dialog [role=alert]").textContent, /未能识别/);
  assert.ok(el("dialog [type=submit]").disabled);
  doc.head.querySelector("link").href = "https://other.invalid/assets/diffRendering-CKlYK1FA.js";
  const imports = [];
  await assert.rejects(loadBotClient(win, (url) => imports.push(url)), /未能识别/);
  assert.deepEqual(imports, []);
  assert.deepEqual(created, []);
});

test("a repacked frontend resolves the new imports, exports and creation command", async () => {
  const { win, doc, created, runtime, sidebar } = await setup();
  for (const link of doc.querySelectorAll("link")) link.remove();
  const mapper = botMapper();
  // Two callbacks use the same local name. Only the second reads the last project.
  mapper.script("entry.js", `
    import{a as bad,b as reg,c as layout,d as ready,g as groups,h as config,i as primary,j as env,k as resolve,l as drafts,m as model,p as project,q as projects,r as providers,s as select}from"./native.js";
    import{x as last,y as choose}from"./routes.js";
    let unrelated=()=>{let e=bad();return e},current=()=>{let e=last(),n=f();return{activeDraftThread:n,activeThread:null,defaultProjectRef:choose(projects(),layout.getState().projectOrder,e,reg.get(ready(e)),groups(config()))}};
    let options={primaryEnvironmentId:reg.get(primary),resolveEnvironmentLabel:f};
    d.applyStickyState(t);let a=project(u),b=env(u.environmentId)?.serverConfig?.settings,c=providers(u.environmentId)??[];
    let def=a?resolve(b,u.projectId,a??void 0).settings.defaultModelSelection:null;
    select({defaultSelection:def??(drafts.getState().stickyActiveProvider!==null||!a?null:model(c,b,u.projectId)),fallbackSelection:null});
  `);
  const wait = "function wait(e,t=5e3){return f({registry:r,atom:a.threadShellAtom(e),predicate:n=>n!==null,timeoutMs:t})}";
  mapper.script("native.js", `
    function thread(e){return r.get(a.threadShellAtom(e))}
    function threads(){return r.get(a.threadShellsAtom)}
    function project(e){return r.get(a.projectAtom(e))}
    function projects(){return r.get(a.projectsAtom)}
    function providers(e){return r.get(a.providersByEnvironmentAtom).get(e)}
    function select(e){let d=e.explicitSelection??e.defaultSelection}
    function run(r,c,i,o={},l=console){return f(g(()=>c.run(r,i)),{...o,label:o.label??c.label},l)}
    function groups(e){return f({projects:e.projects,groupScratchProjects:e.groupScratchProjects})}
    function scope(e){return{projectScopeKeys:k,projectGroups:g,scopedProjectKeys:s}}
    function scoped(e){let[a,...b]=e.scopedProjectGroups;if(e.shiftKey)return a}
    function targets(e){let p=e.preferredProjectRef,g=e.groups.flatMap(f)}
    ${wait}
    function deleted(e,t=5e3){return f({registry:r,atom:a.threadShellAtom(e),predicate:n=>n===null,timeoutMs:t})}
    export{thread as t,threads as u,project as p,projects as q,providers as r,select as s,run as $R,groups as v,scope as w,scoped as z,targets as T,wait as W,deleted as D}
  `);
  const bindings = mapper.bindings();
  assert.deepEqual(bindings.lastProject, { file: "routes.js", name: "x" });
  assert.deepEqual(bindings.waitForShell, { file: "native.js", name: "W" });
  win.__t3plusBoot = { botBindings: bindings };
  const native = {
    b: runtime.Nw, c: sidebar.$d, d: sidebar.Cm, g: sidebar.Th, h: runtime.mt, i: runtime.Oa,
    j: runtime.Qt, k: runtime.Ca, l: runtime.Ko, m: runtime.Wc, p: sidebar.Mp, q: sidebar.Np,
    r: runtime.$t, s: runtime.Pv, t: sidebar.Fp, u: sidebar.Ip, $R: runtime.gE, v: sidebar.To,
    w: sidebar.Oo, z: sidebar.Mu, T: sidebar.wo, W: sidebar.xm, C: sidebar.YS,
  };
  const routes = { x: () => "last", y: (_, __, last) => last === "last" ? project : null };
  const imports = [];
  const connect = () => loadBotClient(win, (url) => {
    imports.push(url);
    return url.endsWith("/native.js") ? native : routes;
  });
  doc.head.innerHTML += '<link rel="modulepreload" href="/assets/native.js"><link rel="modulepreload" href="/assets/routes.js">';
  const client = await connect();
  assert.equal(imports.length, 2);
  assert.deepEqual(client.project("/"), project);
  await client.create(client.project("/env/old"), "灯塔", null);
  assert.equal(created[0].input.title, "灯塔");
  assert.deepEqual(created[0].input.modelSelection, selection);

  native.duplicate = { create: { ...native.C.create } };
  await assert.rejects(connect(), /未能识别/);
  delete native.duplicate;
  delete native.$R;
  await assert.rejects(connect(), /未能识别/);
  imports.length = 0;
  mapper.script("other.js", wait + "export{wait}");
  win.__t3plusBoot.botBindings = mapper.bindings();
  assert.equal(win.__t3plusBoot.botBindings.waitForShell, undefined);
  await assert.rejects(connect(), /未能识别/);
  win.__t3plusBoot.botBindings = bindings;
  doc.querySelector('link[href="/assets/routes.js"]').href = "https://other.invalid/assets/routes.js";
  await assert.rejects(connect(), /未能识别/);
  assert.deepEqual(imports, []);
  assert.equal(created.length, 1);
});

test("suggestions and Bot choices stay independent beyond the noun list and 200 threads", () => {
  const titles = [];
  for (let i = 0; i < 205; i += 1) titles.push(suggestName(titles));
  assert.equal(new Set(titles).size, titles.length);
  const choices = Object.fromEntries(titles.map((_, index) => ["env:" + index, true]));
  assert.deepEqual(normalizeManualBots(choices), choices);
});
