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
const glossaryData = JSON.parse(readFileSync(join(bundle, "shared", "references", "data", "field-glossary.json"), "utf8"));
const glossary = glossaryData.fields ?? {};
const taxonomy = glossaryData.realism_taxonomy ?? {};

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
    drama: "主帳是 checkpoint：位置、修訂、帳簿與 context 段由它持有，條目檔疊在它上面且優先。",
    use: "小說化用：續寫與檢查時讀它；條目 JSON 由工具重繪，不手改，人要讀就跑 tracking_query.js context。",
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
  "Schema contexts": {
    drama: "同一個故事有兩個 root：世界裡有什麼（Fiction），以及它被說成什麼順序（Narrative）。其餘是掛在兩者上的 aspect 或投影。",
    use: "小說化用：寫設定時問 Fiction，排章節與分鏡時問 Narrative，寫成人場景或模擬屬性時問 aspect。",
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
  ["Scene plan", "outline", "skills/story-proposal/references/data/scene-plan.schema.json"],
  ["Knowledge", "tracking", "skills/story-proposal/references/data/tracking-knowledge.schema.json"],
  ["Event", "tracking", "skills/story-proposal/references/data/tracking-event.schema.json"],
  ["Character state", "tracking", "skills/story-proposal/references/data/tracking-character.schema.json"],
  ["Context", "tracking", "skills/story-proposal/references/data/tracking-context.schema.json"],
  ["Tracking state", "tracking", "skills/story-proposal/references/data/tracking-state.schema.json"],
  ["Proposal", "proposal", "skills/story-proposal/references/data/proposal.schema.json"],
  ["Book config", "adult", "skills/story-proposal/references/data/book-config.schema.json"],
  ["Skill input", "skills", "skills/story/references/data/story-input.schema.json"],
  ["Skill output", "skills", "skills/story/references/data/story-output.schema.json"],
];

/** Package view of the semantic contexts over the module ownership map. */
function buildContextDiagram() {
  const map = JSON.parse(readFileSync(join(root, "scripts", "schema-modules.json"), "utf8"));
  const contexts = map.contexts ?? {};
  const notes = map.context_notes ?? {};
  const lines = ["flowchart TB"];
  for (const [context, modules] of Object.entries(contexts)) {
    const label = context.charAt(0).toUpperCase() + context.slice(1);
    const members = modules
      .map((moduleName) => moduleName + (notes[moduleName] ? "（混合）" : ""))
      .join(" · ");
    lines.push(`  ${context}["${label}<br/>${members}"]`);
  }
  return {
    mermaid: lines.join("\n"),
    classes: Object.keys(contexts).length,
    edges: map.modules.length,
    countLabel: `${Object.keys(contexts).length} contexts · ${map.modules.length} modules`,
    detailLabel: "Context 與 module",
    classUnit: "個 context",
    edgeUnit: "個 module",
    details: Object.entries(contexts).map(([context, modules]) => ({
      name: context,
      description: `語意 context；${modules.length} 個 module。混合 module 的拆分記在 schema-modules.json 的 context_notes。`,
      fields: modules.map((moduleName) => ({
        name: moduleName,
        type: `${(map.ownership[moduleName] ?? []).length} $defs`,
        description: notes[moduleName] ?? "",
      })),
    })),
  };
}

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

/** Type text safe inside a Mermaid class member line. */
function diagramType(prop) {
  return typeOf(prop).replace(/[()|]/gu, "_").replace(/\s+/gu, "");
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

/** Chinese half of a bilingual schema description. */
function zhOnly(text) {
  if (typeof text !== "string" || !text.trim()) return "";
  return text.split(" / ")[0].trim();
}

function fieldNote(fullPath, prop) {
  const entry = glossary[fullPath];
  if (entry && typeof entry.zh === "string" && entry.zh.trim()) return entry.zh.trim();
  return zhOnly(prop && prop.description);
}

function buildDiagram(relative) {
  const schema = JSON.parse(readFileSync(join(bundle, relative), "utf8"));
  const classes = new Map();
  const details = new Map();
  const edges = new Set();

  const addClass = (name, node, pointer = "") => {
    if (!classes.has(name)) {
      classes.set(name, []);
      details.set(name, {
        name,
        description: zhOnly(node && node.description),
        fields: [],
      });
    }
    const fields = classes.get(name);
    const fieldsDetail = details.get(name).fields;
    for (const [field, prop] of Object.entries(node.properties ?? {})) {
      const fullPath = schema.$id + "#" + pointer + "/properties/" + field;
      const entry = glossary[fullPath];
      fields.push("+" + diagramType(prop) + " " + field);
      fieldsDetail.push({
        name: field,
        type: typeOf(prop),
        description: fieldNote(fullPath, prop),
        atlas: entry ? [entry.domain, entry.persona, entry.realism].filter(Boolean) : [],
      });
    }
  };

  const documentName = className(basename(relative));
  addClass(documentName, schema);

  for (const [name, node] of Object.entries(schema.$defs ?? {})) {
    if (node === null || typeof node !== "object" || node.properties === undefined) continue;
    addClass(className(name), node, "/$defs/" + name);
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
  return {
    mermaid: lines.join("\n"),
    classes: classes.size,
    edges: edges.size,
    details: [...details.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function slugify(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}

function renderClassDetails(entry) {
  const classes = entry.details.map((item) => {
    const fields = item.fields.map((field) => [
      "            <div class=\"field\">",
      "              <dt><code>" + escapeHtml(field.name) + "</code><span class=\"type\">" + escapeHtml(field.type) + "</span></dt>",
      field.description ? "              <dd>" + escapeHtml(field.description) + "</dd>" : "",
      (field.atlas ?? []).length ? "              <dd class=\"atlas\">" + escapeHtml(field.atlas.join(" · ")) + "</dd>" : "",
      "            </div>",
    ].filter(Boolean).join("\n")).join("\n");
    return [
      "          <article class=\"class\">",
      "            <h4>" + escapeHtml(item.name) + "</h4>",
      item.description ? "            <p class=\"class-desc\">" + escapeHtml(item.description) + "</p>" : "",
      "            <dl>",
      fields,
      "            </dl>",
      "          </article>",
    ].join("\n");
  }).join("\n");
  return [
    "      <details class=\"class-details\">",
    "        <summary>" + (entry.detailLabel ?? "類別與欄位說明") + " <span>" + entry.classes + " " + (entry.classUnit ?? "個類別") + " · " + entry.edges + " " + (entry.edgeUnit ?? "條組成") + "</span></summary>",
    "        <div class=\"class-grid\">",
    classes,
    "        </div>",
    "      </details>",
  ].join("\n");
}

function renderHtml(diagrams) {
  const groups = [...new Set(diagrams.map((entry) => entry.group))];
  const nav = groups.map((group) => "      <a href=\"#" + group + "\">" + group + "</a>").join("\n");
  const sections = groups.map((group) => {
    const items = diagrams.filter((entry) => entry.group === group);
    const cards = items.map((entry) => {
      const note = NOTES[entry.title] ?? { drama: "", use: "" };
      return [
        "      <section class=\"card\" id=\"" + slugify(entry.title) + "\">",
        "        <div class=\"card-head\">",
        "          <h3>" + escapeHtml(entry.title) + " <span class=\"count\">" + escapeHtml(entry.countLabel ?? (entry.classes + " classes · " + entry.edges + " edges")) + "</span></h3>",
        note.drama ? "          <p class=\"drama\"><span class=\"tag\">戲劇讀法</span>" + escapeHtml(note.drama) + "</p>" : "",
        note.use ? "          <p class=\"use\"><span class=\"tag\">小說化用</span>" + escapeHtml(note.use) + "</p>" : "",
        "        </div>",
        "        <div class=\"diagram\"><pre class=\"mermaid\">" + escapeHtml(entry.mermaid) + "</pre></div>",
        renderClassDetails(entry),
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
  :root {
    color-scheme: light dark;
    --bg: #f6f5f1; --fg: #1c2320; --muted: #5b6660; --card: #ffffff;
    --line: #d8ddd8; --accent: #2f6f5e; --accent-soft: #e7f2ee;
    --drama: #8a4b2f; --drama-soft: #f6ece5; --use: #2f5b8a; --use-soft: #e8eef6;
    --shadow: 0 1px 2px rgb(20 30 25 / 6%), 0 12px 32px rgb(20 30 25 / 6%);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #121617; --fg: #e4e9e6; --muted: #98a5a0; --card: #1a2023;
      --line: #2a3336; --accent: #7fc9b4; --accent-soft: #1e2e2a;
      --drama: #e0a583; --drama-soft: #2c211b; --use: #9dc0e8; --use-soft: #1b2531;
      --shadow: 0 1px 2px rgb(0 0 0 / 30%), 0 16px 40px rgb(0 0 0 / 25%);
    }
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; scroll-padding-top: 72px; }
  @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.65 "Noto Sans TC", "PingFang TC", "Helvetica Neue", Arial, sans-serif; }
  code { font: 13px/1.4 "SFMono-Regular", Menlo, Consolas, monospace; background: color-mix(in srgb, var(--line) 45%, transparent); border-radius: 5px; padding: 1px 5px; }
  header { padding: 56px 24px 20px; max-width: 1240px; margin: 0 auto; }
  h1 { margin: 0 0 10px; font-size: clamp(26px, 4vw, 38px); letter-spacing: .01em; }
  header .lede { margin: 0; color: var(--muted); max-width: 78ch; }
  .legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 18px 0 0; padding: 0; list-style: none; color: var(--muted); font-size: 13px; }
  .legend strong { color: var(--fg); font-weight: 600; }
  nav { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px; margin: 18px -24px 0; padding: 10px 24px; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
  nav a { color: var(--accent); text-decoration: none; border: 1px solid var(--line); border-radius: 999px; padding: 3px 12px; font-size: 13px; background: var(--card); }
  nav a:hover, nav a:focus-visible { border-color: var(--accent); outline: none; }
  main { max-width: 1240px; margin: 0 auto; padding: 0 24px 72px; }
  .group { margin-top: 44px; }
  .group > h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .16em; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 8px; margin: 0 0 20px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; margin: 22px 0; box-shadow: var(--shadow); overflow: hidden; }
  .card-head { padding: 18px 22px 4px; }
  .card h3 { margin: 0 0 10px; font-size: 18px; }
  .count { color: var(--muted); font-weight: 400; font-size: 12px; margin-left: 8px; letter-spacing: .02em; }
  .tag { display: inline-block; font-size: 11px; font-weight: 600; letter-spacing: .06em; border-radius: 999px; padding: 1px 9px; margin-right: 8px; vertical-align: 1px; }
  .drama, .use { margin: 0 0 8px; font-size: 14px; }
  .drama .tag { color: var(--drama); background: var(--drama-soft); }
  .use { color: var(--muted); }
  .use .tag { color: var(--use); background: var(--use-soft); }
  .diagram { padding: 8px 18px 14px; overflow-x: auto; border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
  .mermaid { margin: 0; min-width: 520px; }
  .class-details { border-top: 1px solid var(--line); }
  .class-details > summary { cursor: pointer; padding: 12px 22px; font-size: 14px; font-weight: 600; color: var(--accent); list-style: none; user-select: none; }
  .class-details > summary::-webkit-details-marker { display: none; }
  .class-details > summary::before { content: "▸ "; display: inline-block; transition: transform .15s ease; }
  .class-details[open] > summary::before { transform: rotate(90deg); }
  .class-details > summary span { color: var(--muted); font-weight: 400; margin-left: 8px; }
  .class-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 14px; padding: 0 22px 22px; }
  .class { border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; background: color-mix(in srgb, var(--card) 70%, var(--bg)); }
  .class h4 { margin: 0 0 4px; font-size: 15px; color: var(--accent); }
  .class-desc { margin: 0 0 10px; color: var(--muted); font-size: 13px; }
  .class dl { margin: 0; }
  .field { display: grid; grid-template-columns: minmax(120px, 38%); gap: 10px; padding: 6px 0; border-top: 1px dashed color-mix(in srgb, var(--line) 70%, transparent); }
  .field:first-child { border-top: 0; }
  .field dt { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
  .field dt code { background: none; padding: 0; color: var(--fg); font-weight: 600; }
  .field dd { margin: 0; color: var(--muted); font-size: 13px; }
  .field dd.atlas { color: var(--accent); font-size: 11px; letter-spacing: .02em; }
  .taxonomy { max-width: 1240px; margin: 0 auto 28px; padding: 0 24px; }
  .taxonomy summary { cursor: pointer; font-size: 14px; font-weight: 600; color: var(--accent); }
  .taxonomy ul { margin: 10px 0 0; padding-left: 20px; color: var(--muted); font-size: 13px; line-height: 1.6; }
  .taxonomy li { margin-bottom: 6px; }
  .taxonomy code { color: var(--fg); }
  .type { color: var(--accent); font-size: 11px; font-family: "SFMono-Regular", Menlo, Consolas, monospace; }
  footer { max-width: 1240px; margin: 0 auto; padding: 0 24px 48px; color: var(--muted); font-size: 13px; }
  @media print {
    nav { position: static; }
    .card { break-inside: avoid; box-shadow: none; }
    .class-details { display: block; }
    .class-details[open] > summary { display: none; }
  }
</style>
</head>
<body>
  <header>
    <h1>Oh Story API class diagrams</h1>
    <p class="lede">從 <code>packages/knowledge/oh-story</code> 的 JSON Schema 產生。每個方框是一個 schema 類別，每個欄位是一個 property，每條箭頭是一條 <code>$ref</code> 組成。用 <code>node scripts/build-api-diagrams.mjs</code> 重新產生；頁面用 Mermaid CDN 渲染，沒有網路時卡片內的原始碼仍可讀。</p>
    <ul class="legend">
      <li><strong>+</strong> 公開欄位</li>
      <li><strong>Type</strong> 欄位型別</li>
      <li><strong>[]</strong> 陣列</li>
      <li><strong>*--</strong> 組成（$ref）</li>
      <li><strong>戲劇讀法</strong> 這個資料結構在戲裡代表什麼</li>
      <li><strong>小說化用</strong> 寫作時怎麼用</li>
    </ul>
    <nav>
${nav}
    </nav>
  </header>
  <details class="taxonomy">
    <summary>Guide word 的 domain／persona／寫實約束（field-glossary.json v3）</summary>
    <ul>
${Object.entries(taxonomy).map(([key, value]) => "      <li><code>" + escapeHtml(key) + "</code>：" + escapeHtml(value.what) + " " + escapeHtml(value.why) + "</li>").join("\n")}
    </ul>
  </details>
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
      themeVariables: { fontFamily: "Noto Sans TC, PingFang TC, Helvetica Neue, Arial, sans-serif", primaryColor: "#e7f2ee", primaryBorderColor: "#2f6f5e", lineColor: "#5c6660" }
    });
  </script>
</body>
</html>
`;
}

/** UML view of the v3 guide-word derivation chain (single authority, no duplicated prose). */
function buildAtlasDiagram() {
  const count = Object.values(glossary).filter((entry) => entry.realism).length;
  const lines = [
    "classDiagram",
    "  direction LR",
    "  class GuideWord {",
    "    +path: full JSON key path",
    "    +layer: identity|dramaturgy|r18|ck3_shape",
    "    +zh: reviewed prose",
    "  }",
    "  class Domain {",
    "    +fiction / narrative / simulation",
    "    +intimacy / tracking / review / shared / protocol",
    "  }",
    "  class Persona {",
    "    +15 industrial departments",
    "    +null for identity and protocol",
    "  }",
    "  class RealismConstraint {",
    "    +what: real-world status pinned",
    "    +why: continuity it protects",
    "  }",
    "  class Authority {",
    "    +schema-modules.json",
    "    +persona-map.md",
    "    +guide-word-atlas.mjs",
    "  }",
    "  GuideWord --> Domain : domain",
    "  GuideWord --> Persona : persona",
    "  GuideWord --> RealismConstraint : realism",
    "  Authority ..> GuideWord : derives and checks",
  ];
  return {
    mermaid: lines.join("\n"),
    classes: 5,
    edges: 4,
    countLabel: count + " derived guide words · " + Object.keys(taxonomy).length + " realism classes",
    detailLabel: "推導鏈",
    classUnit: "個類別",
    edgeUnit: "條關係",
    details: Object.entries(taxonomy).map(([name, value]) => ({
      name,
      description: value.why,
      fields: [{ name: "what", type: "prose", description: value.what }],
    })),
  };
}

const diagrams = [
  { title: "Schema contexts", group: "architecture", ...buildContextDiagram() },
  { title: "Guide word atlas", group: "architecture", ...buildAtlasDiagram() },
  ...DIAGRAMS.map(([title, group, file]) => ({ title, group, file, ...buildDiagram(file) })),
];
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
