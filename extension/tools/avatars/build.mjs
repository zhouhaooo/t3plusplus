// Regenerate the self-contained preview after running measure.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = new URL("../../../state/avatar-lab/", import.meta.url);
const { results, period, rounds, system } = JSON.parse(readFileSync(new URL("results.json", out), "utf8"));
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("./demo.js", import.meta.url))],
  bundle: true,
  write: false,
  format: "iife",
  minify: true,
  target: "chrome120",
  define: { MEASUREMENTS: JSON.stringify({ results: results.map(({ n, kind, cold, main }) => ({ n, kind, cold, main })), period, rounds, system }) },
});
const html = readFileSync(new URL("./demo.html", import.meta.url), "utf8");
writeFileSync(new URL("index.html", out), html.replace("/* bundle */", () => outputFiles[0].text));
