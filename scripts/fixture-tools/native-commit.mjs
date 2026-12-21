/**
 * 用 repo 自己的工具把改過的正文重新計數並同步 tracking（storyctl.js chapter commit,
 * mode=revision）。delta 的值取自該章現有的逐章記錄（章準的），不是取自現行 state：
 * 伏筆狀態、揭示狀態、下一章承諾、事後照護、敘事功能都以本章記錄為準。
 * 用法：node scripts/fixture-tools/native-commit.mjs <具現書目錄> <章號>
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
const require = createRequire(import.meta.url);
const ROOT = resolve(".");
const tt = require(join(ROOT, "packages/knowledge/oh-story/shared/scripts/tracking-transaction.js"));
const book = resolve(process.argv[2]);
const chapter = Number(process.argv[3]);
const pad = String(chapter).padStart(3, "0");
const SC = join(ROOT, "packages/knowledge/oh-story/skills/story-long-write/scripts");

const recordPath = join(book, "tracking/records", `ch-${pad}.md`);
const rec = tt.parseChapterRecord(recordPath);
if (!rec) throw new Error("讀不到本章記錄：" + recordPath);
const raw = readFileSync(recordPath, "utf8");

const grab = (label) => {
  const m = new RegExp("^- " + label + "：(.+)$", "m").exec(raw);
  return m ? m[1].trim() : null;
};
const promises = {};
for (const f of readdirSync(join(book, "tracking/foreshadow"))) {
  if (!f.endsWith(".json")) continue;
  const d = JSON.parse(readFileSync(join(book, "tracking/foreshadow", f), "utf8"));
  promises[d.sections?.id ?? f.replace(".json", "")] = d.sections;
}
const events = {};
for (const f of readdirSync(join(book, "tracking/timeline"))) {
  if (!f.endsWith(".json")) continue;
  const d = JSON.parse(readFileSync(join(book, "tracking/timeline", f), "utf8"));
  events[d.sections?.id ?? f.replace(".json", "")] = d.sections;
}

const foreshadow = rec.foreshadow_changes.map((line) => {
  const [id, status, ...rest] = line.split("｜");
  const s = promises[id] || {};
  return {
    action: "upsert", id,
    summary: rest[0] ?? s.summary ?? "",
    opened_at_chapter: s.opened_at?.chapter ?? chapter,
    planned_at_chapter: s.due?.chapter ?? null,
    status,
    importance: s.importance ?? "中",
  };
});
const timeline = rec.timeline_events.map((line) => {
  const [id, story_time, ...rest] = line.split("｜");
  const s = events[id] || {};
  const fact = (rest.find((x) => x.startsWith("事实：")) ?? "").slice(3);
  const belief = (rest.find((x) => x.startsWith("读者：")) ?? "").slice(3);
  const reveal = rest[rest.length - 1];
  return {
    action: "upsert", id,
    story_time: s.at?.story_time ?? story_time,
    objective_fact: s.fact ?? fact,
    reader_belief: s.reader?.belief ?? belief,
    reveal_status: ["未揭示", "部分揭示", "已揭示"].includes(reveal) ? reveal : (s.reader?.reveal_status === "revealed" ? "已揭示" : "未揭示"),
    reveal_chapter: s.reader?.reveal_chapter ?? (["已揭示", "部分揭示"].includes(reveal) ? chapter : null),
    characters: (s.participants ?? []).map((p) => String(p).replace(/^character:/, "")),
  };
});

const draftPath = join(book, `.tmp-draft-${pad}.json`);
const draft = spawnSync(process.execPath, [join(SC, "tracking_commit.js"), "draft", "--project", book, "--chapter", chapter, "--out", draftPath], { encoding: "utf8" });
if (draft.status !== 0) throw new Error("draft 失敗：" + draft.stderr + draft.stdout);
const input = JSON.parse(readFileSync(draftPath, "utf8"));
input.delta.result = rec.result;
input.delta.next_chapter_commitments = (grab("下一章承諾") ?? grab("下一章承诺") ?? "").split("；").filter((x) => x && x !== "无");
input.delta.character_changes = rec.character_changes.map((line) => {
  const [name, ...rest] = line.split("｜");
  return { name, change: rest.slice(1).join("｜") || rest.join("｜") };
});
input.delta.foreshadow_changes = foreshadow;
input.delta.timeline_events = timeline;
input.delta.constraints = rec.constraints.filter((c) => c && c !== "无");
const intimate = rec.intimate ?? {};
if (Object.keys(intimate).length) {
  input.delta.intimate = { ...intimate };
  const after = grab("事後照護") ?? grab("事后照顾");
  const fn = grab("敘事功能") ?? grab("叙事功能");
  if (after) input.delta.intimate.aftercare = after;
  if (fn) input.delta.intimate.narrative_function = fn;
}
writeFileSync(draftPath, JSON.stringify(input, null, 2));

const commit = spawnSync(process.execPath, [
  join(SC, "storyctl.js"), "chapter", "commit", "--project", book, "--chapter", chapter,
  "--input", draftPath, "--allow-gap", "--force",
  "--ack", "length:demo fixture 的小型完整書，正文按 600–1300 字設計，沿用底册 accepted_current_length 慣例",
], { encoding: "utf8" });
const last = commit.stdout.trim().split("\n").pop();
console.log(`ch${pad}`, commit.status === 0 ? "committed" : "FAIL", last ? JSON.parse(last).tracking_committed ?? last.slice(0, 200) : commit.stderr.slice(0, 200));
