#!/usr/bin/env node
/* global process */
/**
 * Give every story skill the same JSON input/output contract:
 *
 *   1. Shape the author's request as <skill>-input JSON and grill for gaps.
 *   2. Validate it against references/data/<skill>-input.schema.json.
 *   3. Emit only <skill>-output JSON, or needs_input with questions.
 *
 * The SKILL.md block is managed between markers, so rerunning replaces it
 * instead of stacking copies. Existing schema files are never overwritten.
 *
 * Usage:
 *   node scripts/apply-story-io-contract.mjs [--check] [--apply]
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const skillsRoot = join(root, "packages", "knowledge", "oh-story", "skills");
const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const force = args.has("--force");
const check = args.has("--check");

const BEGIN = "<!-- story-io-contract begin -->";
const END = "<!-- story-io-contract end -->";

function inputSchema(skill) {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "oh-story/" + skill + "-input/v1",
    title: skill + " input",
    type: "object",
    additionalProperties: false,
    required: ["schema_version", "kind", "request"],
    properties: {
      schema_version: { const: 1 },
      kind: { const: skill + "-input" },
      request: { type: "string", minLength: 1 },
      book: { type: "string" },
      args: { type: "object" },
    },
  };
}

function outputSchema(skill) {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "oh-story/" + skill + "-output/v1",
    title: skill + " output",
    type: "object",
    additionalProperties: false,
    required: ["schema_version", "kind", "status", "summary"],
    properties: {
      schema_version: { const: 1 },
      kind: { const: skill + "-output" },
      status: { enum: ["ok", "needs_input", "pending_accept", "blocked"] },
      summary: { type: "string", minLength: 1 },
      proposal_id: { type: "string", minLength: 1 },
      questions: { type: "array", items: { $ref: "oh-story/core/v1#/$defs/Question" } },
      artifacts: { type: "array", items: { type: "string" } },
    },
  };
}

function block(skill) {
  return [
    BEGIN,
    "## JSON 輸入與輸出契約",
    "",
    "1. 先把作者的需求整理成 `" + skill + "-input` JSON（schema 在 `references/data/" + skill + "-input.schema.json`）。",
    "2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。",
    "3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。",
    "4. 完成後只輸出 `" + skill + "-output` JSON（schema 在 `references/data/" + skill + "-output.schema.json`）；需要更多資訊時用 `status: needs_input` 並列 `questions`。",
    "5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。",
    "6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。",
    "7. 純查詢或分析（不改書）可以直接輸出，不必提案。",
    END,
  ].join("\n");
}

function withBlock(text, skill) {
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start >= 0 && end > start) {
    return text.slice(0, start) + block(skill) + text.slice(end + END.length);
  }
  const frontmatter = /^---\r?\n[\s\S]*?\r?\n---\r?\n/u.exec(text);
  const at = frontmatter === null ? 0 : frontmatter[0].length;
  return text.slice(0, at) + "\n" + block(skill) + "\n" + text.slice(at);
}

const skills = readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && (entry.name === "story" || entry.name.startsWith("story-")))
  .map((entry) => entry.name)
  .sort();

const problems = [];
let written = 0;
for (const skill of skills) {
  const skillDir = join(skillsRoot, skill);
  const dataDir = join(skillDir, "references", "data");
  const files = [
    [join(dataDir, skill + "-input.schema.json"), inputSchema(skill)],
    [join(dataDir, skill + "-output.schema.json"), outputSchema(skill)],
  ];
  for (const [file, schema] of files) {
    if (existsSync(file) && !force) continue;
    if (apply) {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(file, JSON.stringify(schema, null, 2) + "\n");
      written += 1;
    } else {
      problems.push("missing " + file.slice(root.length + 1));
    }
  }
  const skillFile = join(skillDir, "SKILL.md");
  if (!existsSync(skillFile)) {
    problems.push("missing " + skillFile.slice(root.length + 1));
    continue;
  }
  const text = readFileSync(skillFile, "utf8");
  const next = withBlock(text, skill);
  if (next === text) continue;
  if (apply) writeFileSync(skillFile, next);
  else problems.push("needs contract block " + skillFile.slice(root.length + 1));
}

process.stdout.write("skills " + skills.length + "  schemas written " + written + "  problems " + problems.length + "\n");
if (problems.length > 0) {
  for (const problem of problems) process.stdout.write(problem + "\n");
}
if (check && problems.length > 0) process.exit(1);
