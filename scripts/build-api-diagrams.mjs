#!/usr/bin/env node
/* global process */
/**
 * Build the API class diagrams from the JSON Schemas.
 *
 * Each class is a schema object (`$defs` entry or a document root), each field
 * is a property, and each local `$ref` becomes a composition edge. The output
 * is one self-contained HTML page under docs/api/ that renders the diagrams
 * with Mermaid; the Mermaid source is also kept in the page as a fallback.
 *
 * Usage:
 *   node scripts/build-api-diagrams.mjs [--check]
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = join(root, "packages", "knowledge", "oh-story");
const outFile = join(root, "docs", "api", "index.html");
const glossary = JSON.parse(readFileSync(join(bundle, "shared", "references", "data", "field-glossary.json"), "utf8")).fields ?? {};

/** One dramaturgy reading and one short novel use per diagram. */
const NOTES = {
  Core: {
    drama: "共用的語彙層：事實、信念、段落與拒絕。戲劇上它區分「世界真的是什麼」與「誰以為是什麼」，這是所有衝突的根。",
    use: "小說化用：當設定、追蹤與提案的共同語言，避免每個檔案各說一套。",
  },
  Character: {
    drama: "角色是欲望遇上阻礙的交叉點。圖把 want／need／obstacle／turn 拆開，讓弧線可以被檢查而不是只被形容。",
    use: "小說化用：寫角色卡、判斷台詞、排弧線與關係。",
  },
  Faction: {
    drama: "派閥是有共同利益的人。目標、規矩、立場與繼承分開，衝突才有結構。",
    use: "小說化用：設計家族與組織的角力、繼承與倒台。",
  },
  World: {
    drama: "世界觀不是背景，是壓在角色身上的規則。規則、代價、揭示時機與戲劇作用要分開。",
    use: "小說化用：設世界機制、決定讀者何時知道、安排代價。",
  },
  "Relationship map": {
    drama: "關係是互相的期待與籌碼。以 edge 為單位，才能說誰欠誰、誰誤解誰。",
    use: "小說化用：排人物網、找衝突對、追蹤關係變化。",
  },
  Premise: {
    drama: "前提是故事的起點處境。題材、賣點與對標決定讀者為什麼要翻下一頁。",
    use: "小說化用：開書定位、選賣點、記下不學的作品。",
  },
  "Setting index": {
    drama: "索引是作者的全知視角：有哪些人、勢力與世界，哪裡重複。",
    use: "小說化用：查設定、找同名與重複條目。",
  },
  "Book outline": {
    drama: "全書大綱是節奏與承諾的總表：每一卷要升什麼、還什麼。",
    use: "小說化用：排卷、看整體節律、管理主線與支線。",
  },
  "Volume outline": {
    drama: "卷綱是一段完整升降。章節範圍、意圖、情緒曲線、事件與承諾要在同一張圖上。",
    use: "小說化用：排章、排事件、檢查爽點與疲勞。",
  },
  "Chapter card": {
    drama: "章綱是單章的戲。目標、beat、情緒、伏筆與停筆點決定這一章推進什麼。",
    use: "小說化用：寫章前先確認這一章的轉變與鉤子。",
  },
  "Scene plan": {
    drama: "分鏡決定讀者從誰的眼睛看、先知道什麼。視點與揭露順序就是懸念。",
    use: "小說化用：排視點、揭露順序、聲音與剪接。",
  },
  Knowledge: {
    drama: "事實只有一份，信念有很多份。誰知道、何時知道、怎麼知道，決定悲劇與誤解。",
    use: "小說化用：控制角色認知、寫秘密與揭穿。",
  },
  Event: {
    drama: "事件是時間線上的一點：客觀發生了什麼，讀者知道多少，角色知道多少。",
    use: "小說化用：記事件、排因果、避免提前爆雷。",
  },
  "Character state": {
    drama: "角色快照是「截至現在」的狀態，不是全部歷史。位置、目標、身心與關係要在場。",
    use: "小說化用：續寫前確認角色現在在哪、想要什麼。",
  },
  Context: {
    drama: "續寫上下文把位置、約束、近三章與風險壓成一頁。",
    use: "小說化用：每章開寫前的狀態摘要。",
  },
  Timeline: {
    drama: "時間線把故事時間與章節順序分開，揭露狀態是讀者的位置。",
    use: "小說化用：追蹤誰在何時知道、何時公開。",
  },
  "Tracking state": {
    drama: "主帳是唯一權威：位置、快照、伏筆與時間線都由它派生。",
    use: "小說化用：續寫與檢查時讀它，不手改派生視圖。",
  },
  Proposal: {
    drama: "提案是 AI 與作者之間的契約：先提出，再接受、部分接受或否決，否決理由留下。",
    use: "小說化用：任何改書的動作都先提案，等作者點頭。",
  },
  "Adult scene": {
    drama: "成年場景把人物、地點、同意、動作與高潮分開；結構穩定，尺度才可控。",
    use: "小說化用：寫 R-18 場面前確認參與者成年、同意狀態與敘事功能。",
  },
  "Skill input": {
    drama: "輸入是作者的需求，先整理成欄位，缺的就問，不含糊開工。",
    use: "小說化用：把一句話需求變成可驗證的工單。",
  },
  "Skill output": {
    drama: "輸出是嚴格的回覆契約：結果、狀態、問題與提案 id。",
    use: "小說化用：讓每個 skill 用同一種 JSON 回答。",
  },
};

/** Curated diagram list: readable size and useful to API readers. */
const DIAGRAMS = [
  ["Core", "core", "shared/references/data/core.schema.json"],
  ["Character", "settings", "skills/story-proposal/references/data/character.schema.json"],
  ["Faction", "settings", "skills/story-proposal/references/data/faction.schema.json"],
  ["World", "settings", "skills/story-proposal/references/data/world.schema.json"],
  ["Relationship map", "settings", "skills/story-proposal/references/data/relationship-map.schema.json"],
  ["Premise", "settings", "skills/story-proposal/references/data/premise.schema.json"],
  ["Setting index", "settings", "skills/story-bible/references/data/setting-index.schema.json"],
  ["Book outline", "outline", "skills/story-proposal/references/data/book-outline.schema.json"],
  ["Volume outline", "outline", "skills/story-proposal/references/data/volume-outline.schema.json"],
  ["Chapter card", "outline", "skills/story-proposal/references/data/chapter-card.schema.json"],
  ["Scene plan", "outline", "skills/story-proposal/references/data/scene-plan.schema.json"],
  ["Knowledge", "tracking", "skills/story-proposal/references/data/tracking-knowledge.schema.json"],
  ["Event", "tracking", "skills/story-proposal/references/data/tracking-event.schema.json"],
  ["Character state", "tracking", "skills/story-proposal/references/data/tracking-character.schema.json"],
  ["Context", "tracking", "skills/story-proposal/references/data/tracking-context.schema.json"],
  ["Timeline", "tracking", "skills/story-proposal/references/data/tracking-timeline.schema.json"],
  ["Tracking state", "tracking", "skills/story-proposal/references/data/tracking-state.schema.json"],
  ["Proposal", "proposal", "skills/story-proposal/references/data/proposal.schema.json"],
  ["Adult scene", "adult", "skills/story-proposal/references/data/adult-scene.schema.json"],
  ["Skill input", "skills", "skills/story/references/data/story-input.schema.json"],
  ["Skill output", "skills", "skills/story/references/data/story-output.schema.json"],
];

function pascal(value) {
  return String(value)
    .replace(/\.schema\.json$/u, "")
    .split(/[^A-Za-z0-9]+/u)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function className(value) {
  return pascal(value).replace(/^(\d)/u, "N$1");
}

function typeOf(prop) {
  if (prop === undefined || prop === null) return "any";
  if (prop.$ref !== undefined) return className(prop.$ref.split("/").at(-1));
  if (prop.const !== undefined) return "literal";
  if (Array.isArray(prop.enum)) {
    const shown = prop.enum.slice(0, 3).map((value) => String(value).replace(/\s/gu, "_"));
    return "enum(" + shown.join("|") + (prop.enum.length > 3 ? "|…" : "") + ")";
  }
  if (prop.oneOf !== undefined || prop.anyOf !== undefined) return "variant";
  const type = prop.type;
  if (Array.isArray(type)) return type.join("_or_");
  if (type === "array") return typeOf(prop.items) + "[]";
  return type ?? "any";
}

function refsOf(prop, out = []) {
  if (prop === null || typeof prop !== "object") return out;
  if (typeof prop.$ref === "string") out.push(className(prop.$ref.split("/").at(-1)));
  if (prop.items !== undefined) refsOf(prop.items, out);
  if (prop.additionalProperties !== undefined && typeof prop.additionalProperties === "object") refsOf(prop.additionalProperties, out);
  for (const child of Object.values(prop.properties ?? {})) refsOf(child, out);
  for (const key of ["oneOf", "anyOf", "allOf"]) {
    if (Array.isArray(prop[key])) prop[key].forEach((entry) => refsOf(entry, out));
  }
  return out;
}

function fieldLine(name, prop) {
  const entry = glossary[name];
  const hint = entry === undefined
    ? ""
    : "：" + String(entry.zh).split("。")[0].slice(0, 40).replace(/[{}|]/gu, "/");
  return "+" + typeOf(prop) + " " + name + hint;
}

function buildDiagram(relative) {
  const schema = JSON.parse(readFileSync(join(bundle, relative), "utf8"));
  const classes = new Map();
  const edges = new Set();

  const addClass = (name, node) => {
    if (!classes.has(name)) classes.set(name, []);
    const fields = classes.get(name);
    for (const [field, prop] of Object.entries(node.properties ?? {})) {
      fields.push(fieldLine(field, prop));
    }
  };

  const documentName = className(basename(relative));
  addClass(documentName, schema);

  for (const [name, node] of Object.entries(schema.$defs ?? {})) {
    if (node === null || typeof node !== "object" || node.properties === undefined) continue;
    addClass(className(name), node);
  }

  const owners = [[documentName, schema], ...Object.entries(schema.$defs ?? {}).map(([name, node]) => [className(name), node])];
  for (const [owner, node] of owners) {
    if (node === null || typeof node !== "object") continue;
    for (const prop of Object.values(node.properties ?? {})) {
      for (const target of refsOf(prop)) {
        if (target !== owner && classes.has(target)) edges.add(owner + " *-- " + target);
      }
    }
  }

  const lines = ["classDiagram", "  direction LR"];
  for (const [name, fields] of [...classes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push("  class " + name + " {");
    for (const field of fields) lines.push("    " + field.replace(/[{}]/gu, "_"));
    lines.push("  }");
  }
  for (const edge of [...edges].sort()) lines.push("  " + edge);
  return { mermaid: lines.join("\n"), classes: classes.size, edges: edges.size };
}

function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderHtml(diagrams) {
  const groups = [...new Set(diagrams.map((entry) => entry.group))];
  const nav = groups.map((group) => "      <a href=\"#" + group + "\">" + group + "</a>").join("\n");
  const sections = groups.map((group) => {
    const items = diagrams.filter((entry) => entry.group === group);
    const cards = items.map((entry) => {
      const note = NOTES[entry.title] ?? { drama: "", use: "" };
      return [
        "      <section class=\"card\">",
        "        <h3>" + escapeHtml(entry.title) + " <span class=\"count\">" + entry.classes + " classes · " + entry.edges + " edges</span></h3>",
        note.drama ? "        <p class=\"drama\">" + escapeHtml(note.drama) + "</p>" : "",
        note.use ? "        <p class=\"use\">" + escapeHtml(note.use) + "</p>" : "",
        "        <pre class=\"mermaid\">" + escapeHtml(entry.mermaid) + "</pre>",
        "      </section>",
      ].filter(Boolean).join("\n");
    }).join("\n");
    return [
      "    <section id=\"" + group + "\" class=\"group\">",
      "      <h2>" + group + "</h2>",
      cards,
      "    </section>",
    ].join("\n");
  }).join("\n");

  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Oh Story API class diagrams</title>
<style>
  :root { color-scheme: light dark; --bg: #f7f7f5; --fg: #1d2320; --muted: #5c6660; --card: #ffffff; --line: #d9ded9; --accent: #2f6f5e; }
  @media (prefers-color-scheme: dark) { :root { --bg: #14181a; --fg: #e6ebe8; --muted: #9aa7a1; --card: #1b2124; --line: #2b3438; --accent: #7fc9b4; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 "Noto Sans TC", "Helvetica Neue", Arial, sans-serif; }
  header { padding: 48px 24px 24px; max-width: 1180px; margin: 0 auto; }
  h1 { margin: 0 0 8px; font-size: 32px; letter-spacing: .02em; }
  header p { margin: 0; color: var(--muted); max-width: 70ch; }
  nav { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
  nav a { color: var(--accent); text-decoration: none; border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; font-size: 14px; }
  nav a:hover { border-color: var(--accent); }
  main { max-width: 1180px; margin: 0 auto; padding: 0 24px 64px; }
  .group { margin-top: 40px; }
  .group > h2 { font-size: 20px; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 8px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 20px 8px; margin: 20px 0; overflow-x: auto; }
  .card h3 { margin: 0 0 12px; font-size: 17px; }
  .card .drama { margin: 0 0 6px; }
  .card .use { margin: 0 0 12px; color: var(--muted); font-size: 14px; }
  .count { color: var(--muted); font-weight: 400; font-size: 13px; margin-left: 8px; }
  .mermaid { margin: 0; }
  footer { max-width: 1180px; margin: 0 auto; padding: 0 24px 48px; color: var(--muted); font-size: 13px; }
</style>
</head>
<body>
  <header>
    <h1>Oh Story API class diagrams</h1>
    <p>Generated from the JSON Schemas in <code>packages/knowledge/oh-story</code>. Each box is a schema class, each field a property, each arrow a <code>$ref</code> composition. Regenerate with <code>node scripts/build-api-diagrams.mjs</code>. Rendering uses the Mermaid CDN; without network the diagram source stays readable inside each card.</p>
    <nav>
${nav}
    </nav>
  </header>
  <main>
${sections}
  </main>
  <footer>Source: docs/api/index.html · generator: scripts/build-api-diagrams.mjs</footer>
  <script type="module">
    import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
    mermaid.initialize({
      startOnLoad: true,
      theme: "base",
      class: { useMaxWidth: true },
      themeVariables: { fontFamily: "Noto Sans TC, Helvetica Neue, Arial, sans-serif", primaryColor: "#e7f2ee", primaryBorderColor: "#2f6f5e", lineColor: "#5c6660" }
    });
  </script>
</body>
</html>
`;
}

const diagrams = DIAGRAMS.map(([title, group, file]) => ({ title, group, file, ...buildDiagram(file) }));
const html = renderHtml(diagrams);
const check = process.argv.includes("--check");
if (check) {
  const current = existsSync(outFile) ? readFileSync(outFile, "utf8") : "";
  if (current !== html) {
    process.stderr.write("docs/api/index.html is stale; run node scripts/build-api-diagrams.mjs\n");
    process.exitCode = 1;
  } else {
    process.stdout.write("api diagrams OK\n");
  }
} else {
  mkdirSync(join(root, "docs", "api"), { recursive: true });
  writeFileSync(outFile, html);
  process.stdout.write("wrote " + diagrams.length + " diagrams, "
    + diagrams.reduce((sum, entry) => sum + entry.classes, 0) + " classes, "
    + diagrams.reduce((sum, entry) => sum + entry.edges, 0) + " edges -> docs/api/index.html\n");
}
