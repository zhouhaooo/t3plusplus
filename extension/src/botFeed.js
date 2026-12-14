import { BOT_LIMITS, STORAGE_KEYS } from "./config.js";
import { BOT_FEED_ENDPOINT, CONFIG_LIMITS } from "./hosts.js";
import { createCachedFeed } from "./runtimeFetch.js";
import { lastReplyLine, plain } from "../../inject/bot-preview.js";

// t3plus-bots.json: the latest reply of each bot thread, published by
// server/publish_bot_feed.py, or in the desktop app by inject/feeds-worker.js (both
// read-only on T3's database). Format v1, as read here (other fields are ignored):
//   { version: 1, generatedAt, environmentId,
//     bots: { "<threadId>": { text, role, at, model?, computer?,
//                              subagents?: [{ title, status }] } } }
// subagents: the latest run's subagents while any of them is still working.
// Keyed by thread id (the part of the sidebar key after "<environmentId>:").

/** @returns {{ entries: Map<string, { text, role, at }>, environmentId: string | null, generatedAt: string | null } | null} */
export function parseBotFeedText(text) {
  if (typeof text !== "string" || !text.trim() || text.length > CONFIG_LIMITS.maxChars) return null;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !raw.bots || typeof raw.bots !== "object") return null;
  const entries = new Map();
  for (const [threadId, entry] of Object.entries(raw.bots).slice(0, BOT_LIMITS.maxBots * 4)) {
    if (!entry || typeof entry !== "object" || !threadId || /\s/.test(threadId)) continue;
    const short = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
    // The desktop feed already contains plain text. Older feeds can still have line breaks.
    const line = lastReplyLine(entry.text, (s) => short(s, BOT_LIMITS.maxPreviewChars * 2));
    const clean = [...line].slice(0, BOT_LIMITS.maxPreviewChars).join("");
    const model = short(entry.model, 32);
    const computer = short(entry.computer, 32);
    const subagents = (Array.isArray(entry.subagents) ? entry.subagents : [])
      .slice(0, 12)
      .filter((s) => s && typeof s === "object")
      .map((s) => ({ title: short(s.title, 60), status: short(s.status, 16) }));
    const spendUsd = Number(entry.spend?.usd);
    const spendTokens = Number(entry.spend?.tokens);
    const spend = Number.isFinite(spendUsd) && Number.isFinite(spendTokens) && spendTokens > 0 ? { usd: Math.max(0, spendUsd), tokens: Math.max(0, Math.round(spendTokens)) } : null;
    // An empty entry means a covered thread with no reply yet.
    entries.set(threadId, {
      text: clean,
      role: entry.role === "user" ? "user" : "assistant",
      at: typeof entry.at === "string" ? entry.at.slice(0, 40) : null,
      model,
      computer,
      subagents,
      spend,
    });
  }
  return {
    entries,
    environmentId: typeof raw.environmentId === "string" ? raw.environmentId : null,
    generatedAt: typeof raw.generatedAt === "string" ? raw.generatedAt.slice(0, 40) : null,
  };
}

/** Thread id from a sidebar key "<environmentId>:<threadId>" (thread ids may contain ":"). */
export const threadIdFromKey = (key) => {
  const i = String(key).indexOf(":");
  return i < 0 ? String(key) : String(key).slice(i + 1);
};

/** Old feeds may hold a prompt. Never show that or another machine's reply. */
export function botPreviewText(feed, key, empty = "暂无回复") {
  if (feed?.environmentId && !key.startsWith(feed.environmentId + ":")) return "";
  const entry = feed?.entries.get(threadIdFromKey(key));
  if (!entry) return "";
  return entry.role === "user" || !entry.text ? empty : entry.text;
}

/** The last content line of the most recent assistant reply. */
function lastReply(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "assistant") continue;
    const text = lastReplyLine(m.text, (line) => plain(line, BOT_LIMITS.maxPreviewChars));
    if (text) return text;
  }
  return "暂无回复";
}

// Only visible linked-machine bots need T3's live thread subscription. Never
// persist their replies in this machine's feed or hold a detached row open.
export function createRemoteReplies(win, load, changed) {
  const rows = new Map();
  let source, loading;
  function show(entry, visible) {
    if (!visible) {
      entry.off?.();
      entry.off = null;
    } else if (!entry.off) {
      try {
        entry.off = source.subscribe(entry.key, (messages) => {
          const text = lastReply(messages);
          if (entry.text === text) return;
          entry.text = text;
          changed();
        });
      } catch {
        // An unavailable thread must not interfere with T3's own row.
      }
    }
  }
  const observer = win.IntersectionObserver && new win.IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const entry = rows.get(target);
      if (entry) show(entry, isIntersecting);
    }
  });
  return {
    sync(bots) {
      if (!source) {
        if (bots.length && !loading) {
          loading = load(win).then((value) => { source = value; changed(); }).catch(() => {});
        }
        return;
      }
      const wanted = new Map();
      for (const { key, thread } of bots) {
        if (thread.row && !key.startsWith(source.localId + ":")) wanted.set(thread.row, key);
      }
      for (const [row, entry] of rows) {
        if (wanted.get(row) === entry.key) continue;
        observer?.unobserve(row);
        show(entry, false);
        rows.delete(row);
      }
      for (const [row, key] of wanted) {
        if (rows.has(row)) continue;
        const entry = { key };
        rows.set(row, entry);
        if (observer) observer.observe(row);
        else show(entry, true);
      }
    },
    preview(row) { return rows.get(row)?.text; },
    stop() {
      observer?.disconnect();
      for (const entry of rows.values()) show(entry, false);
      rows.clear();
    },
  };
}

/** What the thread has cost so far ({ usd, tokens }), or null. */
export function threadSpend(feed, key) {
  return feed?.entries.get(threadIdFromKey(key))?.spend ?? null;
}

/** The bot's subagents while any is working ([] otherwise). */
export function botSubagents(feed, key) {
  return feed?.entries.get(threadIdFromKey(key))?.subagents ?? [];
}

/** "GPT-6.1 Sol · studio-mac": the bot's model and computer, from the feed. */
export function botMetaText(feed, key) {
  const entry = feed?.entries.get(threadIdFromKey(key));
  return entry ? [entry.model, entry.computer].filter(Boolean).join(" · ") : "";
}

/**
 * The bot feed, loaded through the background worker (or the desktop loader's copy),
 * with a stored copy to fall back to (runtimeFetch.js createCachedFeed). load() resolves
 * to the parsed feed or null; an unchanged feed is the same object.
 */
export const createBotFeed = ({ area, fetchRemote, endpoint = BOT_FEED_ENDPOINT, readLocal }) =>
  createCachedFeed({ area, key: STORAGE_KEYS.botFeedCache, fetchRemote, endpoint, parse: parseBotFeedText, readLocal });
