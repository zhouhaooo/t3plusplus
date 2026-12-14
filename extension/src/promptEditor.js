import { setAttr, setHidden, setText, uniqueId } from "./dom.js";
import { scopeKey } from "./settingsScopes.js";
import { SUPER_AGENT_PROMPT } from "./superAgent.js";

// Keep drafts out of settings until Save. The switch and the prompt are
// independent overrides, so a device can inherit one but change the other.
export function createPromptEditor({ ui, t }, savePrompt) {
  const id = uniqueId("prompt");
  const trigger = ui("button", { type: "button", class: "t3plus-button", "aria-controls": id, "aria-expanded": "false", text: "Edit prompt" });
  const input = ui("textarea", { class: "t3plus-prompt-input", "aria-label": "Super Agent prompt", spellcheck: "false", rows: "10", dir: "auto" });
  const reset = ui("button", { type: "button", class: "t3plus-button t3plus-button-ghost", text: "Restore default" });
  const cancel = ui("button", { type: "button", class: "t3plus-button t3plus-button-ghost", text: "Cancel" });
  const save = ui("button", { type: "button", class: "t3plus-button", text: "Save" });
  const hint = ui("span", { class: "t3plus-prompt-hint", role: "status", id: uniqueId("prompt-hint") });
  input.setAttribute("aria-describedby", hint.id);
  const editor = ui("div", { class: "t3plus-prompt", id, hidden: true }, [
    input, ui("div", { class: "t3plus-prompt-actions" }, [reset, hint, cancel, save]),
  ]);
  let current = SUPER_AGENT_PROMPT;
  let scope, session, saving = false, failed = false;

  function paint() {
    const empty = !input.value.trim();
    setText(hint, failed ? t("Could not save. Try again.") : empty ? t("Enter a prompt or restore the default.") :
      input.value === SUPER_AGENT_PROMPT ? t("Built-in prompt") : t("Custom prompt"));
    setAttr(input, "aria-invalid", String(empty));
    save.disabled = saving || empty || (!failed && input.value === current);
    reset.disabled = saving || input.value === SUPER_AGENT_PROMPT;
    cancel.disabled = input.readOnly = saving;
  }
  function close(refocus = false) {
    if (!session) return;
    session = null;
    input.value = "";
    setHidden(editor, true);
    setAttr(trigger, "aria-expanded", "false");
    if (refocus) trigger.focus({ preventScroll: true });
  }
  trigger.addEventListener("click", () => {
    if (session) return close();
    session = {};
    saving = failed = false;
    input.value = current;
    paint();
    setHidden(editor, false);
    setAttr(trigger, "aria-expanded", "true");
    input.focus();
    input.setSelectionRange(0, 0);
    input.scrollTop = 0;
  });
  input.addEventListener("input", () => { failed = false; paint(); });
  reset.addEventListener("click", () => {
    input.value = SUPER_AGENT_PROMPT;
    input.scrollTop = 0;
    paint();
    input.focus();
  });
  cancel.addEventListener("click", () => close(true));
  save.addEventListener("click", async () => {
    if (save.disabled || !session) return;
    const attempt = session;
    saving = true;
    paint();
    const ok = await savePrompt(input.value === SUPER_AGENT_PROMPT ? "" : input.value);
    if (session !== attempt) return;
    if (ok !== false) return close(true);
    saving = false;
    failed = true;
    paint();
  });
  editor.addEventListener("keydown", (e) => {
    if (e.isComposing || saving) return;
    if (e.key === "Escape") close(true);
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  return {
    trigger, editor, close,
    update(value, edit) {
      const key = scopeKey(edit);
      if (scope !== key) close();
      scope = key;
      // Pick up another window's change unless the user is editing this copy.
      if (session && !saving && !failed && input.value === current && (value || SUPER_AGENT_PROMPT) !== current) {
        input.value = value || SUPER_AGENT_PROMPT;
      }
      current = value || SUPER_AGENT_PROMPT;
      if (session) paint();
    },
  };
}
