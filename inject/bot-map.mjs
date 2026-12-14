// New Bot reuses T3's own frontend modules. Resolve names while copying the bundled
// scripts, without executing any of them. Match the small exported helpers by their
// definitions, and opaque stores and functions by how T3 imports and uses them.
const pattern = (s) => new RegExp(s.raw[0].replaceAll("ID", "[\\w$]+"), "g");

// T3's "New thread in…" palette already handles grouping, search, pins and
// shortcuts. Only that palette session can supply a different destination for
// the two actions. Keep T3's own resolved ref, including grouped projects.
export function withBotPicker(source) {
  const single = (re) => {
    const matches = [...source.matchAll(re)];
    return matches.length === 1 ? matches[0] : null;
  };
  const store = single(pattern`let\{open:(ID),mode:(ID)\}=(ID)\.getState\(\);if\(!\1\|\|\2===\x60command\x60\)`);
  const props = single(pattern`\{openChildSearch:ID,setOpen:(ID)\}=(ID),`);
  const project = single(pattern`currentProjectKey:[^;]{1,350}?,runProject:async (ID)=>\{[^;]{1,350};await (ID)\(ID\?ID:ID\(\1\.environmentId,\1\.id\)\)\}\}\)`);
  const scratch = single(pattern`shortcutCommand:\x60chat\.newWithoutProject\x60,run:\(\)=>(ID)\((ID)\)\},\.\.\.ID\.slice\(ID\)\]\}\)\(\),ID\(\x60new-thread-in\x60\)`);
  const back = single(pattern`ID=ID\(\(\)=>\{ID\.current\+=1,ID\.invalidate\(\),[^{};]{1,210},ID\(\{type:\x60back\x60\}\)`);
  if (!store || !props || !project || !scratch || !back || source.includes("__t3plusBotPick") ||
      !(props.index < project.index && project.index < scratch.index && scratch.index < back.index)) return source;
  const pick = "__t3plusBotPick";
  return source
    .replace(props[0], () => `${props[0]}${pick}=${props[2]}.openIntent?.t3plusPick,`)
    .replace(project[0], () => project[0].replace(`await ${project[2]}(`, () => `await (${pick}??${project[2]})(`))
    .replace(scratch[0], () => scratch[0].replace("run:()=>", () => `run:()=>${pick}?${pick}({environmentId:${scratch[2]},projectId:null}):`))
    .replace(back[0], () => back[0].replace("()=>{", () => `()=>{if(${pick})return ${props[1]}(!1);`))
    + `\nwindow.__t3plusBotPalette=()=>${store[3]};\n`;
}

// The first column lets the builder skip unrelated chunks before decoding them.
// Capture group 1 is the local name in the module's export list.
const definitions = [
  [".threadShellAtom(", "thread", pattern`function (ID)\((ID)\)\{return ID\.get\(ID\.threadShellAtom\(\2\)\)\}`],
  [".threadShellsAtom)", "threads", pattern`function (ID)\(\)\{return ID\.get\(ID\.threadShellsAtom\)\}`],
  [".projectAtom(", "project", pattern`function (ID)\((ID)\)\{return ID\.get\(ID\.projectAtom\(\2\)\)\}`],
  [".projectsAtom)", "projects", pattern`function (ID)\(\)\{return ID\.get\(ID\.projectsAtom\)\}`],
  [".threadShellAtom(", "waitForShell", pattern`function (ID)\([^)]*\)\{return ID\(\{registry:ID,atom:ID\.threadShellAtom\(ID\),predicate:(ID)=>\2!==null`],
  [".providersByEnvironmentAtom)", "providersFor", pattern`function (ID)\((ID)\)\{return ID\.get\(ID\.providersByEnvironmentAtom\)\.get\(\2\)\}`],
  [".explicitSelection??", "select", pattern`function (ID)\((ID)\)\{let ID=\2\.explicitSelection\?\?\2\.defaultSelection`],
  [".label??", "run", pattern`function (ID)\((ID),(ID),(ID),(ID)=\{\},ID=console\)\{return ID\(ID\(\(\)=>\3\.run\(\2,\4\)\),\{\.\.\.\5,label:\5\.label\?\?\3\.label\}`],
  ["groupScratchProjects:", "groups", pattern`function (ID)\((ID)[^)]*\)\{return ID\(\{projects:\2\.projects,groupScratchProjects:\2\.groupScratchProjects`],
  ["projectScopeKeys:", "projectScope", pattern`function (ID)\(ID\)\{[^{}]{0,400}return\{projectScopeKeys:ID,projectGroups:ID,scopedProjectKeys:`],
  [".scopedProjectGroups;", "scopedProject", pattern`function (ID)\((ID)\)\{let\[ID,\.\.\.ID\]=\2\.scopedProjectGroups;if\(\2\.shiftKey`],
  [".preferredProjectRef,", "targets", pattern`function (ID)\((ID)\)\{let ID=\2\.preferredProjectRef,ID=\2\.groups\.flatMap`],
];

// Each named group is a local import. Keep the last-project lookup inside the
// same block as its use. Minified names are reused even in adjacent callbacks.
const uses = [
  [".getState().projectOrder", pattern`\{let (ID)=(?<lastProject>ID)\(\),[^{};]{0,250};return\{activeDraftThread:[^{};]{0,250},defaultProjectRef:(?<defaultProject>ID)\((?<projects>ID)\(\),(?<layout>ID)\.getState\(\)\.projectOrder,\1,(?<registry>ID)\.get\((?<fallbackReady>ID)\(\1\)\),(?<groupSettings>ID)\((?<clientSettings>ID)\(\)\)\)`],
  ["primaryEnvironmentId:", pattern`primaryEnvironmentId:ID\.get\((?<primary>ID)\),resolveEnvironmentLabel:`],
  [".applyStickyState(", pattern`\.applyStickyState\(ID\);let ID=(?<project>ID)\((ID)\),ID=(?<environment>ID)\(\2\.environmentId\)\?\.serverConfig\?\.settings,ID=(?<providersFor>ID)\(\2\.environmentId\)\?\?\[\]`],
  [".settings.defaultModelSelection", pattern`\?(?<resolve>ID)\(ID,ID\.projectId,ID\?\?void 0\)\.settings\.defaultModelSelection`],
  [".getState().stickyActiveProvider", pattern`(?<select>ID)\(\{defaultSelection:ID\?\?\((?<drafts>ID)\.getState\(\)\.stickyActiveProvider!==null\|\|!ID\?null:(?<defaultModel>ID)\(ID,ID,ID\.projectId\)\),fallbackSelection:`],
];

const names = (list) => list.split(",").map((s) => s.trim().split(/\s+as\s+/));

export function botMapper() {
  const found = new Map();
  function add(role, binding) {
    if (!binding) return;
    const earlier = found.get(role);
    if (earlier === undefined) found.set(role, binding);
    else if (earlier?.file !== binding.file || earlier?.name !== binding.name) found.set(role, null);
  }

  return {
    script(file, data) {
      if (!/^[\w.-]+\.m?js$/.test(file)) return;
      let source;
      const has = (marker) => (source ?? data).includes(marker);
      let exports, imports;
      for (const [marker, role, re] of definitions) {
        if (!has(marker)) continue;
        source ??= data.toString("utf8");
        for (const [, local] of source.matchAll(re)) {
          if (!exports) {
            exports = new Map();
            for (const [, list] of source.matchAll(/export\s*\{([^{}]*)\}/g)) {
              for (const [key, name = key] of names(list)) exports.set(key, name);
            }
          }
          if (exports.has(local)) add(role, { file, name: exports.get(local) });
        }
      }
      for (const [marker, re] of uses) {
        if (!has(marker)) continue;
        source ??= data.toString("utf8");
        for (const { groups } of source.matchAll(re)) {
          if (!imports) {
            imports = new Map();
            for (const [, list, from] of source.matchAll(/import\s*\{([^{}]*)\}\s*from\s*["']\.\/([\w.-]+\.m?js)["']/g)) {
              for (const [name, key = name] of names(list)) imports.set(key, { file: from, name });
            }
          }
          for (const [role, local] of Object.entries(groups)) add(role, imports.get(local));
        }
      }
    },
    bindings: () => Object.fromEntries([...found].filter(([, binding]) => binding)),
  };
}
