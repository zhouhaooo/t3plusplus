import assert from "node:assert/strict";
import { test } from "node:test";
import { SETTINGS_LANGUAGES, STORAGE_KEYS } from "../src/config.js";
import { normalizeSettings } from "../src/settings.js";
import { messages } from "../src/settingsTranslations.js";
import { settingsLanguage, translate } from "../src/settingsText.js";
import { SUPER_AGENT_PROMPT } from "../src/superAgent.js";
import { createApp, createDom, createFakeChromeStorage, settle, T3_APPEARANCE_HTML } from "./helpers.js";

async function open(lang, storage = createFakeChromeStorage()) {
  const dom = createDom("/settings/appearance", T3_APPEARANCE_HTML);
  const doc = dom.window.document;
  doc.documentElement.lang = lang;
  const { app } = createApp(dom, storage);
  await app.start();
  const panel = app.panel.element;
  const el = (selector) => panel.querySelector(selector);
  const select = el(".t3plus-language");
  const change = async (lang) => {
    select.value = lang;
    select.dispatchEvent(new dom.window.Event("change"));
    await settle();
  };
  const editor = el(".t3plus-prompt");
  const trigger = el('[aria-controls="' + editor.id + '"]');
  const [reset, cancel, save] = editor.querySelectorAll("button");
  const input = editor.querySelector("textarea");
  const type = (text) => {
    input.value = text;
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  return { app, doc, panel, storage, el, select, change, editor, trigger, input, type, save, cancel, reset };
}

test("Settings follows T3 live, keeps an open editor intact and remembers a manual override", async () => {
  const { app, doc, panel, storage, el, select, change, trigger, input, type } = await open("zh-Hans-CN");
  assert.equal(select.value, "auto");
  assert.equal(panel.lang, "zh");
  assert.equal(el(".t3plus-card:not([hidden]) .t3plus-row-title").textContent, "背景");
  assert.equal(el(".t3plus-bots-search").placeholder, "搜索 Bot");
  assert.ok(el('[role="switch"][aria-label="状态颜色"]'));
  const rates = el('[role="radiogroup"][aria-label="软团动画帧率"]');
  assert.deepEqual([...rates.querySelectorAll("label")].map((label) => label.textContent), ["12 帧", "30 帧", "60 帧", "跟随屏幕"]);
  assert.equal(el(".t3plus-scope-pick").textContent, "所有配置");
  assert.equal(trigger.textContent, "编辑提示词");
  el(".t3plus-changelog-toggle").click();
  assert.match(el(".t3plus-notes li").textContent, /子代理/);
  assert.equal(doc.querySelector("#appearance h2").textContent, "Colors & themes");
  trigger.click();
  type("Save\n{title} <b>未保存</b>");
  input.setSelectionRange(1, 3);
  doc.documentElement.lang = "ja-JP";
  await settle();
  assert.equal(trigger.textContent, "プロンプトを編集");
  assert.equal(panel.lang, "ja");
  assert.equal(rates.getAttribute("aria-label"), "スライムのフレームレート");
  assert.equal(rates.lastElementChild.textContent, "画面に合わせる");
  assert.match(el(".t3plus-notes li").textContent, /サブエージェント/);
  assert.equal(input.value, "Save\n{title} <b>未保存</b>");
  assert.equal(input.selectionStart, 1);
  assert.equal(doc.activeElement, input);
  await change("en");
  assert.equal(rates.getAttribute("aria-label"), "Blob frame rate");
  assert.equal(rates.lastElementChild.textContent, "Match display");
  assert.equal(el(".t3plus-card:not([hidden]) .t3plus-row-title").textContent, "Background");
  assert.equal(storage.area.data.get(STORAGE_KEYS.settings).general.language, "en");
  doc.documentElement.lang = "zh";
  await settle();
  assert.equal(panel.lang, "en");
  app.stop();
  const reopened = await open("zh", storage);
  assert.equal(reopened.select.value, "en");
  assert.equal(reopened.panel.lang, "en");
  await reopened.change("auto");
  assert.equal(reopened.panel.lang, "zh");
  assert.equal(reopened.doc.documentElement.lang, "zh");
  reopened.doc.documentElement.lang = "de";
  await settle();
  assert.equal(reopened.panel.lang, "en");
});

test("settings translations preserve template slots and use English for unsupported locales", () => {
  const slots = (value) => (value.match(/\{\w+\}/g) ?? []).sort();
  for (const [source, translations] of Object.entries(messages)) {
    for (const lang of SETTINGS_LANGUAGES.filter((lang) => lang !== "en" && lang !== "auto")) {
      assert.ok(translations[lang], source);
      assert.deepEqual(slots(translations[lang]), slots(source), source);
    }
  }
  const doc = { documentElement: { lang: "" }, defaultView: { navigator: { language: "ZH_cn" } } };
  assert.equal(settingsLanguage(doc), "zh");
  assert.equal(translate("zh", "Missing translation"), "Missing translation");
  assert.equal(translate("zh", "Set for {name}.", { name: "{name} $&" }), "已为「{name} $&」单独设置。");
  assert.equal(normalizeSettings({ general: { language: "invalid" } }).general.language, "auto");
});

test("Super Agent edits are explicit, multiline and reversible, independent of the switch", async () => {
  const p = await open("zh");
  p.trigger.click();
  assert.equal(p.input.value, SUPER_AGENT_PROMPT);
  assert.ok(p.save.disabled);
  p.type("  \n");
  assert.ok(p.save.disabled);
  p.type("discard");
  p.cancel.click();
  assert.ok(p.editor.hidden);
  assert.equal(p.app.state.base.sidebar.superAgentPrompt, "");
  const custom = "请先确认目标。\n  1. 保留缩进\n<example>{role}</example>";
  p.trigger.click();
  p.type(custom);
  await p.app.actions.setGlass(false);
  assert.equal(p.input.value, custom, "rendering other settings keeps the draft");
  p.save.click();
  await settle();
  assert.ok(p.editor.hidden);
  assert.equal(p.app.state.base.sidebar.superAgent, false);
  assert.equal(p.storage.area.data.get(STORAGE_KEYS.settings).sidebar.superAgentPrompt, custom);
  p.app.stop();
  const q = await open("en", p.storage);
  q.trigger.click();
  assert.equal(q.input.value, custom);
  q.reset.click();
  assert.equal(q.input.value, SUPER_AGENT_PROMPT);
  q.cancel.click();
  q.trigger.click();
  assert.equal(q.input.value, custom, "cancel after reset leaves storage alone");
  q.reset.click();
  q.save.click();
  await settle();
  assert.equal(q.storage.area.data.get(STORAGE_KEYS.settings).sidebar.superAgentPrompt, "");
  assert.equal(normalizeSettings({ sidebar: { superAgentPrompt: {} } }).sidebar.superAgentPrompt, "");
  assert.equal(normalizeSettings({ sidebar: { superAgentPrompt: " \n  " } }).sidebar.superAgentPrompt, "");
});

test("a failed save leaves the draft open to retry", async () => {
  const p = await open("zh");
  const write = p.storage.area.set;
  p.storage.area.set = async () => { throw new Error("quota"); };
  p.trigger.click();
  p.type("retriable");
  p.save.click();
  await settle();
  assert.equal(p.editor.hidden, false);
  assert.equal(p.save.disabled, false);
  assert.match(p.editor.textContent, /保存失败/);
  p.storage.area.set = write;
  p.save.click();
  await settle();
  assert.ok(p.editor.hidden);
  assert.equal(p.storage.area.data.get(STORAGE_KEYS.settings).sidebar.superAgentPrompt, "retriable");
});
