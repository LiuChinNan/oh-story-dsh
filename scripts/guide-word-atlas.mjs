#!/usr/bin/env node
/* global process */
/**
 * Derive domain / persona / realism for every full-key-path guide word.
 *
 * Single authority chain (no hand-maintained per-key prose that can drift):
 *   field-glossary.json (layer) + scripts/schema-modules.json (module→context)
 *   + shared/references/build-kit/persona-map.md (department→persona)
 *   + KIND_CONTEXT below (kind-level $defs that are not in module ownership).
 *
 * Usage:
 *   node scripts/guide-word-atlas.mjs            # report distribution (read-only)
 *   node scripts/guide-word-atlas.mjs --check    # exit 1 when glossary drifted
 *   node scripts/guide-word-atlas.mjs --write    # regenerate derived fields
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const GLOSSARY_PATH = resolve(root, "packages/knowledge/oh-story/shared/references/data/field-glossary.json");
const MODULES_PATH = resolve(root, "scripts/schema-modules.json");
const PERSONA_MAP_PATH = resolve(root, "packages/knowledge/oh-story/shared/references/build-kit/persona-map.md");

export const DOMAIN_ORDER = [
  "fiction", "narrative", "simulation", "intimacy", "tracking", "review", "shared", "protocol",
];

export const REALISM_ORDER = [
  "identity",
  "physical_continuity",
  "social_power",
  "asymmetric_information",
  "embodied_consent",
  "dramatic_causality",
  "simulated_disposition",
  "auditability",
  "protocol",
];

/** What each constraint class pins down, and why that makes prose/screenwriting feel real. */
export const REALISM_TAXONOMY = {
  identity: {
    what: "誰是誰、指向哪一份檔、哪個版本與哪一筆指紋。",
    why: "現實裡同一個人不會因為改名或換章就變成另一人；穩定身分讓跨卷、跨檔、跨交易的 continuity 可被質問，而不是靠作者記憶。",
  },
  physical_continuity: {
    what: "何時何地、場所地形、感官條件、隨身物、衣著、身體常態與故事時序。",
    why: "人不能同時在兩地，物品不會凭空出現，衣著與身體也不隨情緒改寫；把這些釘死，鏡頭切換與動作才不會穿幫。",
  },
  social_power: {
    what: "誰掌權、誰持有什麼頭銜、何種敬語與稱謂、哪些規範會被誰執行、信仰立場與教職。",
    why: "真實人際從來不平等；一句稱呼就同時暴露階級、親疏、場合與代價，比十句「他很緊張」更有寫實力。",
  },
  asymmetric_information: {
    what: "真相是什麼、誰知道、誰誤信、從何得知、讀者此刻看到哪一層。",
    why: "每個人的認知都是局部的；誤會、隱瞞、揭露與悲劇都來自真相與信念的落差，而不是作者臨時藏牌。",
  },
  embodied_consent: {
    what: "成年角色的身體常態、敏感與線索、同意結構、界線、強度、體位可行性與事後照護。",
    why: "親密場景的寫實感不來自尺度，而來自身體限制、協商過的界線與事後代價；缺一項就變成作者許願，不是兩人的互動。",
  },
  dramatic_causality: {
    what: "誰想要什麼、阻礙與代價是什麼、這一拍的視點、反轉、揭示與承諾如何兌現。",
    why: "現實事件有動機與後果；把 want／obstacle／turn 拆成可對帳的鍵，情節就不會靠巧合推進。",
  },
  simulated_disposition: {
    what: "長期傾向、已練成的技能、慾望、觸發條件與效果加權。",
    why: "人在壓力下會重複自己的習慣與短板；用封閉的 trigger／effect 語法取代自由形容，行為才有跨章一致的成本。",
  },
  auditability: {
    what: "誰提議、誰接受或否決、何時改、依據哪筆交易、哪些投影由主帳重繪。",
    why: "長篇最怕作者改了設定卻忘了前面；可重建的帳本與否決理由讓「世界現在是什麼」在任何一章都能被質問。",
  },
  protocol: {
    what: "信封、身分 mint、驗證結果、提案狀態與工具交接。",
    why: "這一層不描寫世界，只保證工具不把猜測當成已接受的事實；它支撐寫實，本身不是寫實內容。",
  },
};

/** Context of every kind-level $id that is not a module fragment in schema-modules.json. */
export const KIND_CONTEXT = {
  "bible": "shared",
  "bible-output": "shared",
  "book-config": "shared",
  "book-outline": "narrative",
  "candidate": "review",
  "chapter-cuts": "narrative",
  "character": "fiction",
  "chronicle": "tracking",
  "chronicle-projection": "tracking",
  "concept": "simulation",
  "core": "shared",
  "culture": "fiction",
  "diction": "fiction",
  "document": "fiction",
  "faction": "fiction",
  "image-prompt-set": "fiction",
  "knowledge": "tracking",
  "knowledge-report": "tracking",
  "premise": "shared",
  "presets": "simulation",
  "proposal": "review",
  "prose-style": "narrative",
  "relationship-map": "fiction",
  "religion": "fiction",
  "scene-plan": "narrative",
  "sequence": "narrative",
  "setting-index": "shared",
  "settings-log": "tracking",
  "settings-title": "fiction",
  "snapshot": "tracking",
  "storyboard": "narrative",
  "synopsis": "narrative",
  "topic-chronicle": "tracking",
  "tracking": "tracking",
  "tracking-character": "tracking",
  "tracking-character-state": "tracking",
  "tracking-checkpoint": "tracking",
  "tracking-context": "tracking",
  "tracking-event": "tracking",
  "tracking-fact": "tracking",
  "tracking-faction": "tracking",
  "tracking-foreshadow": "tracking",
  "tracking-knowledge": "tracking",
  "tracking-open-thread": "tracking",
  "tracking-promise": "tracking",
  "tracking-record": "tracking",
  "tracking-relation": "tracking",
  "tracking-religion": "tracking",
  "tracking-secret": "tracking",
  "tracking-world": "tracking",
  "trigger-record": "narrative",
  "visual-setting": "fiction",
  "volume-outline": "narrative",
  "world": "fiction",
};

/** Persona of kind-level $defs that are not in the module ownership table. */
export const KIND_PERSONA = {
  "bible": "故事資料查詢員",
  "bible-output": "故事資料查詢員",
  "book-config": "故事架構師",
  "book-outline": "分鏡導演",
  "candidate": "一致性檢查員",
  "chapter-cuts": "分鏡導演",
  "character": "選角統籌",
  "chronicle": "場記",
  "chronicle-projection": "場記",
  "concept": "敘事資料建模師",
  "culture": "監製",
  "diction": "監製",
  "document": "美術指導",
  "faction": "監製",
  "image-prompt-set": "美術指導",
  "knowledge": "劇情統籌",
  "knowledge-report": "劇情統籌",
  "premise": "故事架構師",
  "presets": "敘事資料建模師",
  "proposal": "一致性檢查員",
  "prose-style": "故事架構師",
  "relationship-map": "角色設計師",
  "religion": "監製",
  "scene-plan": "分鏡導演",
  "sequence": "分鏡導演",
  "setting-index": "資料總管",
  "settings-log": "場記",
  "settings-title": "監製",
  "snapshot": "場記",
  "storyboard": "分鏡導演",
  "synopsis": "故事架構師",
  "topic-chronicle": "場記",
  "tracking": "場記",
  "tracking-character": "場記",
  "tracking-character-state": "場記",
  "tracking-checkpoint": "場記",
  "tracking-context": "場記",
  "tracking-event": "場記",
  "tracking-fact": "劇情統籌",
  "tracking-faction": "場記",
  "tracking-foreshadow": "場記",
  "tracking-knowledge": "劇情統籌",
  "tracking-open-thread": "場記",
  "tracking-promise": "場記",
  "tracking-record": "場記",
  "tracking-relation": "角色設計師",
  "tracking-religion": "監製",
  "tracking-secret": "劇情統籌",
  "tracking-world": "場記",
  "trigger-record": "分鏡導演",
  "visual-setting": "美術指導",
  "volume-outline": "分鏡導演",
  "world": "美術指導",
};

/** Realism of kind-level $defs that have no module ownership and no department override. */
export const KIND_REALISM = {
  "bible": "auditability",
  "bible-output": "auditability",
  "book-config": "protocol",
  "book-outline": "dramatic_causality",
  "candidate": "auditability",
  "chapter-cuts": "dramatic_causality",
  "character": "physical_continuity",
  "chronicle": "auditability",
  "chronicle-projection": "auditability",
  "concept": "simulated_disposition",
  "culture": "social_power",
  "diction": "social_power",
  "document": "physical_continuity",
  "faction": "social_power",
  "image-prompt-set": "physical_continuity",
  "knowledge": "asymmetric_information",
  "knowledge-report": "asymmetric_information",
  "premise": "dramatic_causality",
  "presets": "simulated_disposition",
  "proposal": "auditability",
  "prose-style": "dramatic_causality",
  "relationship-map": "social_power",
  "religion": "social_power",
  "scene-plan": "dramatic_causality",
  "sequence": "dramatic_causality",
  "setting-index": "auditability",
  "settings-log": "auditability",
  "settings-title": "social_power",
  "snapshot": "auditability",
  "storyboard": "dramatic_causality",
  "synopsis": "dramatic_causality",
  "topic-chronicle": "auditability",
  "tracking": "asymmetric_information",
  "tracking-fact": "asymmetric_information",
  "tracking-foreshadow": "asymmetric_information",
  "tracking-knowledge": "asymmetric_information",
  "tracking-secret": "asymmetric_information",
  "trigger-record": "dramatic_causality",
  "visual-setting": "physical_continuity",
  "volume-outline": "dramatic_causality",
  "world": "physical_continuity",
};

const DEPARTMENT_REALISM = {
  "casting": "physical_continuity",
  "costume": "physical_continuity",
  "intimacy": "embodied_consent",
  "character-craft": "dramatic_causality",
  "director": "dramatic_causality",
  "architect": "dramatic_causality",
  "reviewer": "auditability",
  "explorer": "auditability",
  "producer": "social_power",
  "world-art": "physical_continuity",
  "props": "physical_continuity",
  "knowledge": "asymmetric_information",
  "sim": "simulated_disposition",
  "script-supervisor": "auditability",
  "registry-catalog": "auditability",
};

/** Explicit realism overrides for $defs whose department covers two constraint classes. */
const DEF_REALISM = {
  "Relation.Politics": "social_power",
  "Relation.Speech": "social_power",
  "Relation.Intimacy": "social_power",
  "Speech.Voice": "social_power",
  "Speech.Turn": "social_power",
  "Character.Pragmatics": "social_power",
  "Character.StaticTrait": "simulated_disposition",
  "Character.DynamicTrait": "simulated_disposition",
  "Character.State": "simulated_disposition",
  "Character.Init": "simulated_disposition",
  "Character.Delta": "simulated_disposition",
  "Character.DeltaLog": "simulated_disposition",
  "Character.ComposureStates": "simulated_disposition",
  "Character.Sexual": "embodied_consent",
  "FetishEntry": "embodied_consent",
  "Intimacy.Axis": "embodied_consent",
  "Intimacy.Layers": "embodied_consent",
  "Intimacy.Profile": "embodied_consent",
  "Intimacy.Consent": "embodied_consent",
  "Intimacy.Plan": "embodied_consent",
  "Intimacy.PlanCore": "embodied_consent",
  "Intimacy.Record": "embodied_consent",
  "Beat.Intimacy": "embodied_consent",
  "Knowledge.Fact": "asymmetric_information",
  "Knowledge.Belief": "asymmetric_information",
  "Knowledge.BeliefCore": "asymmetric_information",
  "Knowledge.Reveal": "asymmetric_information",
  "Known": "asymmetric_information",
  "Awareness": "asymmetric_information",
  "Visibility": "asymmetric_information",
  "Fact": "asymmetric_information",
  "Finding": "asymmetric_information",
  "Rejection": "asymmetric_information",
  "TrackingEvent.Reveal": "asymmetric_information",
  "Character.Body": "physical_continuity",
  "Character.Breasts": "physical_continuity",
  "Character.BreastDetail": "physical_continuity",
  "Character.NippleDetail": "physical_continuity",
  "Character.AreolaDetail": "physical_continuity",
  "Character.PelvicRegion": "physical_continuity",
  "Character.LabiaMajora": "physical_continuity",
  "Character.LabiaMinora": "physical_continuity",
  "Character.ClitorisDetail": "physical_continuity",
  "Character.AnusDetail": "physical_continuity",
  "Character.Hair": "physical_continuity",
  "Character.Eyes": "physical_continuity",
  "Character.Face": "physical_continuity",
  "Character.Build": "physical_continuity",
  "Character.Garment": "physical_continuity",
  "Character.Outfit": "physical_continuity",
  "Character.Identity": "physical_continuity",
  "Character.HistoryEntry": "physical_continuity",
  "Place": "physical_continuity",
  "Terrain": "physical_continuity",
  "Senses": "physical_continuity",
  "Species": "physical_continuity",
  "Item": "physical_continuity",
  "Calendar.Event": "physical_continuity",
  "Month.Window": "physical_continuity",
  "World.Fact": "physical_continuity",
  "World.State": "physical_continuity",
};

const IO_SUFFIX = /(-input|-output)$/u;

function loadPersonaMap(mapPath = PERSONA_MAP_PATH) {
  const text = readFileSync(mapPath, "utf8");
  const start = text.indexOf("```json persona-map/v1");
  if (start < 0) throw new Error("persona-map.md 缺少 persona-map/v1 區塊");
  const body = text.slice(start).split("\n").slice(1);
  const end = body.findIndex((line) => line.trim() === "```");
  if (end < 0) throw new Error("persona-map/v1 區塊未關閉");
  return JSON.parse(body.slice(0, end).join("\n"));
}

export function loadAtlasContexts() {
  const modules = JSON.parse(readFileSync(MODULES_PATH, "utf8"));
  const personaMap = loadPersonaMap();
  const contextOfModule = {};
  for (const [context, moduleNames] of Object.entries(modules.contexts ?? {})) {
    for (const name of moduleNames) contextOfModule[name] = context;
  }
  const moduleOfDef = {};
  for (const [moduleName, defs] of Object.entries(modules.ownership ?? {})) {
    for (const def of defs) {
      if (moduleOfDef[def]) throw new Error("重複的 $defs owner: " + def);
      moduleOfDef[def] = moduleName;
    }
  }
  const departmentOfDef = {};
  const personaOfDepartment = {};
  for (const dept of personaMap.departments ?? []) {
    personaOfDepartment[dept.department] = dept.persona;
    for (const def of dept.objects ?? []) {
      if (departmentOfDef[def]) throw new Error("重複的主責部門: " + def);
      departmentOfDef[def] = dept.department;
    }
  }
  return { modules, personaMap, contextOfModule, moduleOfDef, departmentOfDef, personaOfDepartment };
}

function nearestDef(pointer) {
  const parts = pointer.split("/");
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i] === "$defs") return parts[i + 1];
  }
  return undefined;
}

export function deriveEntry(fullPath, entry, ctx) {
  const [$id, pointer = ""] = fullPath.split("#");
  const kind = /^oh-story\/(module\/[a-z0-9-]+|[a-z0-9-]+)\/v1$/u.exec($id)?.[1];
  if (!kind) throw new Error("無法解析 $id 的 kind: " + $id);
  const def = nearestDef(pointer);
  const department = def ? ctx.departmentOfDef[def] : undefined;
  const moduleName = def ? ctx.moduleOfDef[def] : undefined;
  const isIO = kind === "skill-io" || IO_SUFFIX.test(kind);

  let domain;
  if (moduleName) domain = ctx.contextOfModule[moduleName];
  else if (isIO) domain = "protocol";
  else domain = KIND_CONTEXT[kind];
  if (!domain) throw new Error("缺少 kind→domain 映射: " + kind + " (" + fullPath + ")");

  let persona = null;
  if (entry.layer !== "identity" && !isIO) {
    if (department) persona = ctx.personaOfDepartment[department];
    else if (!moduleName) persona = KIND_PERSONA[kind] ?? null;
  }

  let realism;
  if (entry.layer === "identity") realism = "identity";
  else if (isIO) realism = "protocol";
  else if (DEF_REALISM[def]) realism = DEF_REALISM[def];
  else if (entry.layer === "r18") realism = "embodied_consent";
  else if (entry.layer === "ck3_shape" && department !== "reviewer" && department !== "explorer" && department !== "script-supervisor") {
    realism = "simulated_disposition";
  } else if (department) realism = DEPARTMENT_REALISM[department];
  else if (KIND_REALISM[kind]) realism = KIND_REALISM[kind];
  else {
    realism = {
      fiction: "physical_continuity",
      narrative: "dramatic_causality",
      simulation: "simulated_disposition",
      intimacy: "embodied_consent",
      tracking: "auditability",
      review: "auditability",
      shared: "protocol",
      protocol: "protocol",
    }[domain];
  }
  if (!REALISM_ORDER.includes(realism)) throw new Error("未知 realism: " + realism);
  return { domain, persona, realism };
}

export function buildAtlas(glossary, ctx = loadAtlasContexts()) {
  const fields = {};
  for (const [fullPath, entry] of Object.entries(glossary.fields ?? {})) {
    fields[fullPath] = { ...entry, ...deriveEntry(fullPath, entry, ctx) };
  }
  return {
    ...glossary,
    schemaVersion: 3,
    domain_order: DOMAIN_ORDER,
    realism_order: REALISM_ORDER,
    realism_taxonomy: REALISM_TAXONOMY,
    fields,
  };
}

/** Drift check: exact equality of derived fields plus taxonomy and version. */
export function atlasFindings(glossary, ctx = loadAtlasContexts()) {
  const findings = [];
  if (glossary.schemaVersion !== 3) findings.push("schemaVersion must be 3");
  if (JSON.stringify(glossary.domain_order) !== JSON.stringify(DOMAIN_ORDER)) findings.push("domain_order drifted");
  if (JSON.stringify(glossary.realism_order) !== JSON.stringify(REALISM_ORDER)) findings.push("realism_order drifted");
  if (JSON.stringify(glossary.realism_taxonomy) !== JSON.stringify(REALISM_TAXONOMY)) findings.push("realism_taxonomy drifted");
  for (const [fullPath, entry] of Object.entries(glossary.fields ?? {})) {
    let expected;
    try { expected = deriveEntry(fullPath, entry, ctx); } catch (error) {
      findings.push(error.message);
      continue;
    }
    for (const key of ["domain", "persona", "realism"]) {
      if (entry[key] !== expected[key]) {
        findings.push(fullPath + " " + key + ": " + JSON.stringify(entry[key]) + " != " + JSON.stringify(expected[key]));
      }
    }
  }
  return findings;
}

function report(atlas) {
  const count = (key) => {
    const out = {};
    for (const entry of Object.values(atlas.fields ?? {})) {
      const value = key === "persona" ? (entry.persona ?? "(none)") : entry[key];
      out[value] = (out[value] ?? 0) + 1;
    }
    return out;
  };
  return {
    schemaVersion: atlas.schemaVersion,
    entries: Object.keys(atlas.fields ?? {}).length,
    domain: count("domain"),
    realism: count("realism"),
    persona: count("persona"),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  const glossary = JSON.parse(readFileSync(GLOSSARY_PATH, "utf8"));
  const ctx = loadAtlasContexts();
  if (args.has("--check")) {
    const findings = atlasFindings(glossary, ctx);
    if (findings.length) {
      process.stderr.write(findings.slice(0, 30).join("\n") + (findings.length > 30 ? `\n... ${findings.length} total` : "") + "\n");
      process.exit(1);
    }
    process.stdout.write("guide-word atlas: OK\n");
  } else if (args.has("--write")) {
    const atlas = buildAtlas(glossary, ctx);
    writeFileSync(GLOSSARY_PATH, JSON.stringify(atlas, null, 2) + "\n");
    process.stdout.write(JSON.stringify(report(atlas), null, 2) + "\n");
  } else {
    process.stdout.write(JSON.stringify(report(glossary), null, 2) + "\n");
  }
}
