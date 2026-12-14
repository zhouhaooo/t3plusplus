// Shared by the desktop feed worker and the bundled sidebar for linked machines.
"use strict";

/** Markdown to one plain line: drop code fences, links, emphasis and headings. */
function plain(text, max = 280) {
  let t = String(text ?? "").replace(/```[\s\S]*?```/g, " ");
  // A preview's worth of what is left: the rules below scan ahead from each mark, which
  // over a 60 KB line took seconds, and only max characters are kept in the end.
  t = t.trimStart().slice(0, 16 * max);
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  t = t.replace(/`([^`]*)`/g, "$1");
  // Emphasis within a line, and not too long; "_" only at a word's edges, as in CommonMark
  // (user_id and snake_case_name keep theirs).
  t = t.replace(/(\*\*|\*|~~)(?=\S)([^\n]{1,200}?)(?<=\S)\1/g, "$2");
  t = t.replace(/(?<![\p{L}\p{N}_])(__|_)(?=\S)([^\n]{1,200}?)(?<=\S)\1(?![\p{L}\p{N}_])/gu, "$2");
  t = t.replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, "");
  t = t.replace(/\s+/g, " ").trim();
  const chars = [...t];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : t;
}

// Pick a line before flattening Markdown or limiting the preview. During
// streaming, only scan back through the tail, even for a very long reply.
function lastReplyLine(text, format = plain) {
  if (typeof text !== "string") return "";
  for (let end = text.length; end > 0;) {
    let start = end;
    while (start > 0 && text[start - 1] !== "\n" && text[start - 1] !== "\r") start--;
    const line = text.slice(start, end).trim();
    end = start - 1;
    if (!line || /^(?:`{3,}|~{3,}|-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    const preview = format(line);
    if (preview) return preview;
  }
  return "";
}

module.exports = { lastReplyLine, plain };
