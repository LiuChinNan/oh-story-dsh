/**
 * Fixture maintenance helper (throwaway): recompute manifest md5 rows from the
 * exact entry-file bytes, and wordcount_records for chapters 9..13 from the
 * chapter files, keeping target/metric/resolution from the existing record.
 * Uses the repo's own md5 + visible_chars_v1 implementations.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import crypto from "node:crypto";
const require = createRequire(import.meta.url);
const wc = require(resolve("packages/knowledge/oh-story/shared/scripts/wordcount_core.js"));
const ROOT = "/Users/cnliu/project_cn/github.work.dsh.oh-story-dsh";
const book = resolve(process.argv[2]);
const overlayPath = join(book, "overlay.json");
const base = existsSync(overlayPath)
  ? join(dirname(book), JSON.parse(readFileSync(overlayPath, "utf8")).base)
  : book;
const entryFile = (rel) => {
  const own = join(book, "tracking", rel);
  return existsSync(own) ? own : join(base, "tracking", rel);
};
const statePath = join(book, "tracking/_tracking-state.json");
const state = JSON.parse(readFileSync(statePath, "utf8"));

for (const row of state.manifest) {
  const file = entryFile(row.path);
  row.md5 = crypto.createHash("md5").update(readFileSync(file)).digest("hex");
}

for (const chapter of [9, 10, 11, 12, 13]) {
  const record = state.wordcount_records[String(chapter)];
  if (!record) continue;
  const files = readdirSync(join(book, "chapters")).filter((n) => n.startsWith(`第${String(chapter).padStart(3, "0")}章`));
  if (files.length !== 1) throw new Error(`chapter ${chapter}: ${files.length} files`);
  const raw = readFileSync(join(book, "chapters", files[0]));
  const text = raw.toString("utf8");
  const result = wc.evaluateWordcount(text, record.target);
  record.actual = result.actual;
  record.status = result.status;
  record.body_md5 = crypto.createHash("md5").update(raw).digest("hex");
}

if ("trigger_position" in state) delete state.trigger_position;
writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
console.log("repaired", book, "rows", state.manifest.length);
