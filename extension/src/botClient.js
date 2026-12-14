import { threadKeyFromPath } from "./sidebar.js";

const CREATE = "environment-data:commands:thread:create";
const SCRATCH = "environment-data:projects:open-scratch";
const unsupported = () => new Error("t3+ 未能识别 T3 的新建线程接口，请更新 t3+ 后重试。");
const functions = ["environment", "providersFor", "resolve", "select", "defaultModel", "run", "clientSettings",
  "thread", "threads", "project", "projects", "groupSettings", "groups", "targets", "fallbackReady",
  "waitForShell", "projectScope", "scopedProject", "defaultProject", "lastProject"];
export const BOT_ROLES = [...functions, "registry", "drafts", "layout", "primary"];

// Keep the original, verified 6081 bindings for that exact page, including when
// a running app holds back a frontend rebuild. Never mix builds or reuse aliases.
const legacy = {
  "diffRendering-CKlYK1FA.js": { registry: "Nw", drafts: "Ko", environment: "Qt", providersFor: "$t", resolve: "Ca",
    select: "Pv", defaultModel: "Wc", run: "gE", primary: "Oa", clientSettings: "mt" },
  "collapsible-BlSZ7nae.js": { thread: "Fp", threads: "Ip", project: "Mp", projects: "Np", groupSettings: "Th",
    groups: "To", targets: "wo", layout: "$d", fallbackReady: "Cm", waitForShell: "xm", projectScope: "Oo", scopedProject: "Mu" },
  "refresh-icon-B6yTr2hW.js": { defaultProject: "m", lastProject: "p" },
};

async function nativeModules(win, load, roles) {
  const preloaded = new Set([...win.document.querySelectorAll('link[rel="modulepreload"]')].map((link) => link.href));
  const url = (file) => new URL("/assets/" + file, win.location.href).href;
  let bindings = win.__t3plusBoot?.botBindings;
  if (Object.keys(legacy).every((file) => preloaded.has(url(file)))) {
    bindings = Object.fromEntries(Object.entries(legacy).flatMap(([file, roles]) =>
      Object.entries(roles).map(([role, name]) => [role, { file, name }])));
  }

  // Check every URL before importing any. Only reuse this page's preloaded
  // modules, so a stale map never loads a second copy of a store.
  const files = new Set();
  for (const role of roles) {
    const { file, name } = bindings?.[role] ?? {};
    if (typeof file !== "string" || !/^[\w.-]+\.m?js$/.test(file) || typeof name !== "string" ||
        !/^[\w$]+$/.test(name) || !preloaded.has(url(file))) throw unsupported();
    files.add(file);
  }
  const modules = new Map(await Promise.all([...files].map(async (file) => [file, await load(url(file))])));
  const api = {};
  for (const role of roles) {
    const { file, name } = bindings[role];
    const mod = modules.get(file);
    if (!Object.hasOwn(mod, name)) throw unsupported();
    api[role] = mod[name];
  }
  return { api, modules };
}

// The local worker cannot read threads on linked machines. Reuse the same
// read-only thread state as T3's timeline, independently of the creation APIs.
export async function loadBotReplies(win, load = (url) => import(url)) {
  const { api: { registry, primary }, modules } = await nativeModules(win, load, ["registry", "primary", "thread"]);
  const stores = new Set([...modules.values()].flatMap(Object.values).filter((value) =>
    typeof value?.threadAtom === "function" && typeof value?.visibleTurnItemsAtom === "function"));
  if (stores.size !== 1 || typeof registry?.subscribe !== "function" ||
      primary?.label?.[0] !== "web-primary-environment-id") throw unsupported();
  const [store] = stores;
  const localId = registry.get(primary);
  if (!localId) throw unsupported();
  return {
    localId,
    subscribe(key, update) {
      const split = key.indexOf(":");
      const environmentId = key.slice(0, split);
      const threadId = key.slice(split + 1);
      if (split < 1 || !threadId || environmentId === localId) return;
      return registry.subscribe(store.threadAtom({ environmentId, threadId }), (state) => {
        if (state?.environmentId !== environmentId || state.projection?.thread?.id !== threadId) return;
        const messages = state.projection.messages;
        if (Array.isArray(messages)) update(messages);
      }, { immediate: true });
    },
  };
}

async function nativeBindings(win, load) {
  const { api, modules } = await nativeModules(win, load, BOT_ROLES);
  const commands = new Set();
  const scratch = new Set();
  for (const mod of modules.values()) {
    for (const value of Object.values(mod)) {
      if (value?.create?.label === CREATE && typeof value.create.run === "function") commands.add(value.create);
      if (value?.openScratch?.label === SCRATCH && typeof value.openScratch.run === "function") scratch.add(value.openScratch);
    }
  }
  const draft = api.drafts?.getState?.();
  if (commands.size !== 1 || !functions.every((role) => typeof api[role] === "function") ||
      typeof api.registry?.get !== "function" || api.primary?.label?.[0] !== "web-primary-environment-id" ||
      typeof draft?.setPrompt !== "function" || typeof draft?.getDraftSession !== "function" ||
      !Array.isArray(api.layout?.getState?.().projectOrder)) throw unsupported();
  [api.createThread] = commands;
  if (scratch.size === 1) [api.openScratch] = scratch;
  return api;
}

// Just like OpenNewThreadIn, with a callback scoped to this one palette session.
// T3 closes the palette *before* running the chosen item, in the same event.
async function pickProject(win, palette, signal) {
  const { open, session } = palette.getState();
  if (open || !Number.isInteger(session)) throw new Error("请先关闭当前命令面板。");
  let chosen = null;
  const intent = { kind: "new-thread-in", t3plusPick: async (ref) => { chosen = ref; } };
  const cancel = () => {
    if (palette.getState().openIntent === intent) palette.setState({ open: false, openIntent: null });
  };
  let unsubscribe;
  try {
    await new Promise((resolve) => {
      unsubscribe = palette.subscribe((state) => {
        if (!state.open || state.openIntent !== intent) resolve();
      });
      signal.addEventListener("abort", cancel, { once: true });
      palette.setState({ open: true, mode: "command", openIntent: intent, session: session + 1 }, true);
    });
  } finally {
    unsubscribe?.();
    signal.removeEventListener("abort", cancel);
  }
  // Let the native modal release focus and remove aria-hidden before resuming.
  const deadline = Date.now() + 500;
  while (!signal.aborted && win.document.querySelector("[data-command-palette]") && Date.now() < deadline) {
    await new Promise((resolve) => win.requestAnimationFrame(resolve));
  }
  if (palette.getState().open) return undefined; // another command took over
  return chosen;
}

export async function loadBotClient(win, load = (url) => import(url)) {
  const { registry, drafts, environment, providersFor, resolve, select, defaultModel, run, primary, clientSettings,
    createThread, openScratch, thread, threads, project, projects, groupSettings, groups, targets, layout, fallbackReady,
    waitForShell, projectScope, scopedProject, defaultProject, lastProject } =
    await nativeBindings(win, load).catch(() => { throw unsupported(); });

  function currentProject(path, folder) {
    const key = threadKeyFromPath(path);
    const draft = path.match(/^\/draft\/([^/]+)/);
    const separator = key?.indexOf(":");
    const active = key ? thread({ environmentId: key.slice(0, separator), threadId: key.slice(separator + 1) })
      : draft ? drafts.getState().getDraftSession(decodeURIComponent(draft[1])) : null;
    const client = clientSettings();
    const settings = groupSettings(client);
    const { projectOrder, sidebarProjectScopeKeys: keys } = layout.getState();
    const projectPage = path.match(/^\/projects\/([^/]+)/);
    const groupKey = folder ?? (projectPage && decodeURIComponent(projectPage[1]));
    const all = projects();
    const grouped = groupKey || (!client.boringSidebarEnabled && keys?.length)
      ? groups({ projects: all, settings, groupScratchProjects: true,
        primaryEnvironmentId: registry.get(primary), resolveEnvironmentLabel: () => null })
      : [];
    if (!groupKey && grouped.length) {
      const scoped = projectScope({ groups: grouped, keys, settings });
      const ref = scopedProject({ shiftKey: false, scopedProjectGroups: scoped.projectGroups, viewed: active });
      if (ref) return ref;
    }
    const last = active ? null : lastProject();
    if (last != null && typeof last !== "string") throw unsupported();
    const preferredProjectRef = active ? { environmentId: active.environmentId, projectId: active.projectId }
      : defaultProject(all, projectOrder, last, registry.get(fallbackReady(last)), settings);
    if (!groupKey) return preferredProjectRef;
    const group = grouped.find((item) => item.projectKey === groupKey);
    if (!group) return null;
    const target = targets({ groups: [group], preferredProjectRef })[0]?.targetProject;
    return target && { environmentId: target.environmentId, projectId: target.id };
  }

  const palette = win.__t3plusBotPalette?.();
  const canPick = [palette?.getState, palette?.setState, palette?.subscribe].every((fn) => typeof fn === "function");
  function projectInfo(ref) {
    const { environmentId, projectId } = ref;
    const env = environment(environmentId);
    const item = projectId === null ? null : project(ref);
    const scratch = projectId === null || (item?.workspaceRoot && item.workspaceRoot === env?.serverConfig?.scratchWorkspaceRoot);
    const label = environmentId === registry.get(primary) ? "本地" : env?.label;
    return {
      title: scratch ? "无项目" : item?.title || item?.workspaceRoot || "项目不可用",
      detail: [label, !scratch && item?.workspaceRoot].filter(Boolean).join(" · "),
    };
  }

  return {
    project: currentProject,
    projectInfo,
    pickProject: canPick ? (signal) => pickProject(win, palette, signal) : null,
    projectOptions: () => projects().filter((item) => !item.archivedAt)
      .map(({ environmentId, id }) => ({ environmentId, projectId: id })),
    titles({ environmentId, projectId }) {
      return threads().filter((t) => t.environmentId === environmentId && t.projectId === projectId).map((t) => t.title);
    },
    async create(ref, title, prompt) {
      const { environmentId } = ref;
      // "No project" uses T3's scratch project. Wait for confirmation before
      // asking the selected environment to open or create it.
      if (ref.projectId === null) {
        if (!openScratch) throw new Error("此版本暂时无法使用「无项目」，请选择一个项目。");
        const result = await run(registry, openScratch, { environmentId, input: {} });
        if (result._tag !== "Success" || !result.value?.id || result.value.environmentId !== environmentId) {
          throw new Error("无法打开「无项目」，请检查连接后重试。");
        }
        ref = { environmentId, projectId: result.value.id };
      }
      const { projectId } = ref;
      const item = project(ref);
      const settings = environment(environmentId)?.serverConfig?.settings;
      if (!item || !settings) throw new Error("项目不可用，请检查连接后重试。");
      const defaults = resolve(settings, projectId, item).settings;
      const providers = providersFor(environmentId) ?? [];
      const sticky = drafts.getState();
      const defaultSelection = defaults.defaultModelSelection
        ?? sticky.stickyModelSelectionByProvider?.[sticky.stickyActiveProvider]
        ?? defaultModel(providers, settings, projectId);
      const { selection } = select({
        defaultSelection, fallbackSelection: settings.fallbackModelSelection,
        providers, settings, projectId, now: Date.now(),
      });
      if (!selection) throw new Error("T3 暂无可用的默认模型，请检查提供方设置。");

      const threadId = win.crypto.randomUUID();
      const result = await run(registry, createThread, {
        environmentId, input: {
          threadId, projectId, title, modelSelection: selection,
          runtimeMode: defaults.defaultRuntimeMode, interactionMode: "default",
          branch: null, worktreePath: null,
        },
      });
      if (result._tag !== "Success") throw new Error("创建失败，请检查项目连接后重试。");

      // Creation is committed. A delayed sidebar update must not cause another
      // creation on retry. Only the user's normal composer submission runs a turn.
      const threadRef = { environmentId, threadId };
      let warning = "";
      if (prompt) {
        try {
          drafts.getState().setPrompt(threadRef, prompt + "\n\n");
        } catch {
          warning = "Bot 已创建，但未能预置提示词。";
        }
      }
      try {
        await waitForShell(threadRef);
      } catch {
        // openThread also handles navigation by URL before the row arrives.
      }
      return { key: environmentId + ":" + threadId, warning };
    },
  };
}
