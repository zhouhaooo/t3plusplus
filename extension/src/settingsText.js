import { SETTINGS_LANGUAGES } from "./config.js";
import { createBuilder, setAttr, setText } from "./dom.js";
import { messages } from "./settingsTranslations.js";

// T3 keeps the document language in sync with its own language preference,
// which can differ from the OS even when both are set explicitly.
export function settingsLanguage(doc, preference = "auto") {
  const locale = preference === "auto" ? doc.documentElement.lang || doc.defaultView?.navigator.language || "en" : preference;
  const language = locale.toLowerCase().split(/[-_]/)[0];
  return language !== "auto" && SETTINGS_LANGUAGES.includes(language) ? language : "en";
}

export function translate(language, key, values) {
  const entry = language !== "en" && Object.hasOwn(messages, key) ? messages[key] : null;
  const text = entry?.[language] ?? key;
  return values ? text.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(values, name) ? values[name] : token) : text;
}

// Bind the fixed labels once. A language switch leaves focus, the open
// pickers, and the prompt draft intact. User content uses the plain builder.
export function createSettingsText(doc) {
  const build = createBuilder(doc);
  const labels = [];
  let language = settingsLanguage(doc);
  const t = (key, values) => translate(language, key, values);
  function apply({ el, field, key }) {
    if (field === "text") setText(el, t(key));
    else setAttr(el, field, t(key));
  }
  function ui(tag, attrs, children) {
    const el = build(tag, attrs, children);
    for (const field of ["text", "title", "aria-label", "placeholder"]) {
      const key = attrs?.[field];
      if (!key || !Object.hasOwn(messages, key)) continue;
      const label = { el, field, key };
      labels.push(label);
      apply(label);
    }
    return el;
  }
  return {
    ui, t,
    get language() { return language; },
    use(preference) {
      const next = settingsLanguage(doc, preference);
      if (next === language) return false;
      language = next;
      for (const label of labels) apply(label);
      return true;
    },
  };
}
