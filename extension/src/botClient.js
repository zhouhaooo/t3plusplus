import { threadKeyFromPath } from "./sidebar.js";

// T3 Code Nightly 20261211.6081. These are private, minified exports. Only
// reuse modules preloaded by this page with the known export map. Never guess
// at a command on a different build, or load a second copy of T3's stores.
const modules = ["diffRendering-CKlYK1FA.js", "collapsible-BlSZ7nae.js", "refresh-icon-B6yTr2hW.js"];

export async function loadBotClient(win, load = (url) => import(url)) {
  const preloaded = new Set([...win.document.querySelectorAll('link[rel="modulepreload"]')].map((link) => link.href));
  const urls = modules.map((file) => new URL("/assets/" + file, win.location.href).href);
  const unsupported = "当前 T3 版本不支持新建 Bot。";
  if (!urls.every((url) => preloaded.has(url))) throw new Error(unsupported);

  const [runtime, sidebar, routes] = await Promise.all(urls.map((url) => load(url)));
  const { Nw: registry, Ko: drafts, Qt: environment, $t: providersFor, Ca: resolve, Pv: select,
    Wc: defaultModel, gE: run, Oa: primary, mt: clientSettings } = runtime;
  const { YS: commands, Fp: thread, Ip: threads, Mp: project, Np: projects, Th: groupSettings,
    To: groups, wo: targets, $d: layout, Cm: fallbackReady, xm: waitForShell,
    Oo: projectScope, Mu: scopedProject } = sidebar;
  const { m: defaultProject, p: lastProject } = routes;
  if (commands?.create?.label !== "environment-data:commands:thread:create" ||
      typeof drafts?.getState?.().setPrompt !== "function") throw new Error(unsupported);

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
    const last = lastProject();
    const preferredProjectRef = active ? { environmentId: active.environmentId, projectId: active.projectId }
      : defaultProject(all, projectOrder, last, registry.get(fallbackReady(last)), settings);
    if (!groupKey) return preferredProjectRef;
    const group = grouped.find((item) => item.projectKey === groupKey);
    if (!group) return null;
    const target = targets({ groups: [group], preferredProjectRef })[0]?.targetProject;
    return target && { environmentId: target.environmentId, projectId: target.id };
  }

  return {
    project: currentProject,
    titles({ environmentId, projectId }) {
      return threads().filter((t) => t.environmentId === environmentId && t.projectId === projectId).map((t) => t.title);
    },
    async create(ref, title, prompt) {
      const { environmentId, projectId } = ref;
      const item = project(ref);
      const settings = environment(environmentId)?.serverConfig?.settings;
      if (!item || !settings) throw new Error("项目不可用，请检查连接后重试。");
      const defaults = resolve(settings, projectId, item).settings;
      const providers = providersFor(environmentId) ?? [];
      const sticky = drafts.getState();
      const defaultSelection = defaults.defaultModelSelection
        ?? sticky.stickyModelSelectionByProvider[sticky.stickyActiveProvider]
        ?? defaultModel(providers, settings, projectId);
      const { selection } = select({
        defaultSelection, fallbackSelection: settings.fallbackModelSelection,
        providers, settings, projectId, now: Date.now(),
      });
      if (!selection) throw new Error("T3 暂无可用的默认模型，请检查提供方设置。");

      const threadId = win.crypto.randomUUID();
      const result = await run(registry, commands.create, {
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
