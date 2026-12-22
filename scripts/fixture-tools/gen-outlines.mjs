/**
 * 從已核准的大綱（outline/sequence-001.json + outline/chapter-cuts.json）機械式產生
 * 每章細綱（outline/細綱_第NNN章.md）。只寫功能與結果，不抄正文句子。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const book = process.argv[2];
const seq = JSON.parse(readFileSync(join(book, "outline/sequence-001.json"), "utf8"));
const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
for (const cut of cuts.cuts) {
  const scene = seq.scenes.find((s) => s.chapter === cut.chapter);
  if (!scene) throw new Error(`no scene for chapter ${cut.chapter}`);
  const beats = seq.beats.filter((b) => (scene.beat_ids || []).includes(b.serial_id));
  const lines = [];
  lines.push(`# 細綱_第${String(cut.chapter).padStart(3, "0")}章 ${cut.display_name}`);
  lines.push("");
  lines.push("字數目標：3000");
  lines.push("字數口徑：visible_chars_v1");
  lines.push("");
  lines.push("## 本章的位置");
  lines.push(`- 階段：${cut.stage}`);
  lines.push(`- 場景：${scene.summary}`);
  lines.push(`- 情緒走向：${scene.emotion.start} → ${scene.emotion.end}`);
  lines.push("");
  lines.push("## 必須發生的事（只鎖功能與結果）");
  for (const e of scene.core_events || []) lines.push(`- ${e}`);
  lines.push("");
  lines.push("## 節拍（轉折要落地）");
  for (const b of beats) lines.push(`- ${b.dramaturgy?.is_turn ? "轉折" : "推進"}：${b.beat}`);
  lines.push("");
  lines.push("## 本章不可出現");
  for (const f of (beats.flatMap((b) => b.forbidden || []))) lines.push(`- ${f}`);
  for (const f of scene.forbidden || []) lines.push(`- ${f}`);
  lines.push("");
  if (scene.intimate_plan) {
    lines.push("## 親密段落（要點，不寫成品句）");
    lines.push(`- 階段：${scene.intimate_plan.phase}；呈現：${scene.intimate_plan.depiction}；標籤：${scene.intimate_plan.tags.join("、")}`);
    lines.push(`- 要點：${scene.intimate_plan.note}`);
    lines.push("- 同意要可辨識：一句問、一句答；動作者一律年滿十八歲。");
    lines.push("");
  }
  lines.push("## 收尾落點");
  lines.push(`- ${cut.stop_point}`);
  lines.push(`- 帶往下一章的問題：${cut.hook}`);
  const out = join(book, `outline/細綱_第${String(cut.chapter).padStart(3, "0")}章.md`);
  writeFileSync(out, lines.join("\n") + "\n");
  console.log("wrote", out);
}
