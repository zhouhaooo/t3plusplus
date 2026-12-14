import { BOT_STYLES, SIDEBAR_ROW_PREFIX, T3_ATTRS, T3_SELECTORS, T3PLUS } from "./config.js";
import { loadBotClient } from "./botClient.js";
import { parseBotTitle } from "./bots.js";
import { createBuilder, uniqueId } from "./dom.js";
import { drawStyleFace, styleFace } from "./settingsPreviews.js";
import { SUPER_AGENT_PROMPT } from "./superAgent.js";

const NAMES = "灯塔 橘子 海豚 松鼠 熊猫 鲸鱼 白兔 星星 月亮 云朵 雪花 贝壳 风铃 竹子 河流 溪水 山谷 海浪 绿洲 森林 麦穗 树叶 玫瑰 苹果 柠檬 葡萄 西瓜 樱桃 核桃 栗子 南瓜 蘑菇 企鹅 蜜蜂 蝴蝶 燕子 海鸥 金鱼 纸船 风筝 铅笔 书签 画笔 火车 帆船 雨伞 背包 木马 积木 气球".split(" ");

const botName = (title) => parseBotTitle(title)?.label ?? title.trim();

export function suggestName(titles, previous) {
  const taken = new Set(titles.map(botName));
  for (let n = 1; ; n += 1) {
    const free = NAMES.map((name) => n === 1 ? name : name + n).filter((name) => !taken.has(name));
    if (!free.length) continue;
    const pool = free.length > 1 ? free.filter((name) => name !== previous) : free;
    return pool[Math.floor(Math.random() * pool.length)];
  }
}

export function createNewBot({ win, doc, settingsFor, markBot, openThread, routePath, loadClient = loadBotClient }) {
  const h = createBuilder(doc);
  const owned = { [T3PLUS.ownedAttr]: true };
  const buttons = new Map();
  let dialog = null;
  let picker = null;
  let previous;
  let stopped = false;

  function close() {
    picker?.abort();
    picker = null;
    dialog?.close?.();
    dialog?.remove();
    dialog = null;
  }

  function show(folder) {
    if (dialog) return;
    const path = routePath();
    let client, project;
    let edited = false;
    const id = uniqueId("bot-name");
    const name = h("input", { id, required: true, autocomplete: "off", "aria-label": "Bot 名称" });
    const projectTitle = h("span", { text: "选择项目" });
    const detail = h("small");
    const choose = h("button", { type: "button", "aria-haspopup": "dialog", disabled: true,
      class: "t3plus-bot-project" }, [h("span", { text: "项目" }), h("span", {}, [projectTitle, detail])]);
    let control = choose;
    const cancel = h("button", { type: "button", class: "t3plus-button t3plus-button-ghost", text: "取消" });
    const confirm = h("button", { type: "submit", class: "t3plus-button", text: "确认" });
    const error = h("p", { role: "alert" });
    const form = h("form", {}, [
      h("label", { for: id, text: "新建 Bot" }), name, choose, error,
      h("div", { class: "t3plus-new-bot-actions" }, [cancel, confirm]),
    ]);
    dialog = h("dialog", { ...owned, class: "t3plus-new-bot-dialog", "aria-label": "新建 Bot", "aria-modal": "true" }, form);
    name.readOnly = true;
    function validate() { confirm.disabled = !!picker || !project || !name.value.trim() || name.disabled; }
    function selectProject(ref) {
      const info = ref ? client.projectInfo(ref) : null;
      const titles = ref ? client.titles(ref) : [];
      if (!edited && (!name.value || titles.some((t) => botName(t) === name.value))) {
        name.value = previous = suggestName(titles, previous);
      }
      project = ref;
      projectTitle.textContent = info?.title ?? "选择项目";
      detail.textContent = info?.detail ?? "";
      choose.title = [projectTitle.textContent, detail.textContent].filter(Boolean).join(" · ");
      error.textContent = "";
      validate();
    }
    // Older builds without the palette hook still allow explicit selection.
    function useProjectList() {
      const options = client.projectOptions();
      const list = h("select", { class: "t3plus-bot-project", "aria-label": "选择项目" });
      list.append(h("option", { text: "选择项目", value: "", disabled: true }));
      for (const [i, ref] of options.entries()) {
        const { title, detail } = client.projectInfo(ref);
        list.append(h("option", { text: [title, detail].filter(Boolean).join(" · "), value: i }));
      }
      list.selectedIndex = 1 + options.findIndex((ref) => ref.environmentId === project?.environmentId && ref.projectId === project?.projectId);
      list.addEventListener("change", () => selectProject(options[list.value]));
      choose.replaceWith(list);
      control = list;
    }
    choose.addEventListener("click", async () => {
      if (picker || name.disabled || !client?.pickProject) return;
      picker = new win.AbortController();
      validate();
      current.close();
      try {
        const ref = await client.pickProject(picker.signal);
        if (current !== dialog) return;
        if (ref === undefined) return close();
        if (ref) selectProject(ref);
      } catch (reason) {
        if (current === dialog) error.textContent = reason.message || "无法选择项目。";
      } finally {
        if (current === dialog) {
          picker = null;
          validate();
          current.showModal();
          choose.focus();
        }
      }
    });
    validate();
    name.addEventListener("input", () => { edited = true; validate(); });
    cancel.addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!name.disabled) close();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog && !name.disabled) close();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = name.value.trim();
      if (!title || !project || name.disabled || picker) return;
      name.disabled = control.disabled = cancel.disabled = confirm.disabled = true;
      error.textContent = "";
      let thread;
      try {
        const { superAgent, superAgentPrompt } = settingsFor(project.environmentId);
        thread = await client.create(project, title, superAgent ? (superAgentPrompt || SUPER_AGENT_PROMPT) : null);
      } catch (reason) {
        error.textContent = reason.message || "创建失败，请重试。";
        name.disabled = control.disabled = cancel.disabled = false;
        validate();
        name.focus();
        return;
      }
      // A settings write failure must never retry a successful T3 creation.
      try {
        await markBot(thread.key);
      } catch {
        thread.warning += "线程已创建，但未能保存 Bot 设置。";
      }
      close();
      if (!stopped) {
        openThread(thread.key);
        if (thread.warning) win.alert(thread.warning);
      }
    });
    doc.body.append(dialog);
    dialog.showModal();
    const current = dialog;
    loadClient(win).then((api) => {
      if (current !== dialog) return;
      client = api;
      selectProject(client.project(path, folder));
      if (client.pickProject) choose.disabled = false;
      else useProjectList();
      name.readOnly = false;
      validate();
      name.select();
    }).catch((reason) => {
      if (current === dialog) error.textContent = reason.message || "无法读取 T3 项目。";
    });
  }

  function sync(inner, style) {
    const attr = T3_ATTRS.sidebarActionFor;
    const prefix = SIDEBAR_ROW_PREFIX.folder;
    const anchors = new Set(inner?.querySelectorAll(`${T3_SELECTORS.newThreadButton}, button[${attr}^="${prefix}"]`));
    for (const [anchor, button] of buttons) {
      if (anchors.has(anchor) && anchor.nextElementSibling === button) continue;
      button.remove();
      buttons.delete(anchor);
    }
    for (const anchor of anchors) {
      if (anchor.closest("[inert], [aria-hidden=true]")) continue;
      let button = buttons.get(anchor);
      if (!button) {
        const face = styleFace(h);
        button = h("button", { ...owned, type: "button", class: "t3plus-new-bot", "aria-label": "新建 Bot", title: "新建 Bot", "aria-haspopup": "dialog" }, face);
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          show(anchor.getAttribute(attr)?.slice(prefix.length));
        });
        anchor.after(button);
        buttons.set(anchor, button);
      }
      if (button.disabled !== anchor.disabled) button.disabled = anchor.disabled;
      if (button.dataset.style !== style) {
        button.dataset.style = style;
        drawStyleFace(button.firstElementChild, BOT_STYLES[style]);
      }
    }
  }

  return {
    sync,
    stop() {
      stopped = true;
      close();
      for (const button of buttons.values()) button.remove();
      buttons.clear();
    },
  };
}
