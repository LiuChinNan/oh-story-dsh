#!/usr/bin/env node
/* global process */
/**
 * One deterministic answer to "does this change the book?".
 *
 * Skills call this instead of deciding from prose, so the same change always
 * gets the same verdict. A mutating change must go through story-proposal and
 * wait for the author's accept.
 *
 * Input (file, --input):
 *   { "changes": [ { "target": "character:lin_wan", "op": "replace",
 *                    "before": { ... }, "after": { ... } } ] }
 * A single change object is also accepted.
 *
 * Output:
 *   { "schema": "story-proposal-classify/v1", "mutates": true,
 *     "proposal_required": true, "categories": ["character_state"],
 *     "reasons": ["character:lin_wan replace", "character:lin_wan sections.identity.life_state changed"] }
 *
 * Exit codes: 0 classified, 2 usage error or invalid input.
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SCHEMA = "story-proposal-classify/v1";

/** Fields whose change has a named consequence; every other change is still a mutation. */
const WATCHED = {
  character: [
    "sections.identity.life_state",
    "sections.identity.age",
    "sections.identity.name",
    "sections.adult.actor_age",
    "sections.relations",
    "sections.arc",
  ],
  faction: [
    "sections.identity.standing",
    "sections.identity.merged_into",
  ],
  "visual-setting": [
    "sections.characters",
    "sections.places",
    "sections.props",
    "sections.costumes",
    "sections.locks",
  ],
  "tracking-secret": ["sections.revealed_at_chapter", "sections.holders", "sections.hidden_from"],
  "tracking-knowledge": ["sections.state", "sections.holder_id", "sections.fact_id"],
};

const CATEGORY = {
  chapter: "manuscript",
  character: "character_state",
  faction: "faction_state",
  "visual-setting": "prop_state",
  "tracking-secret": "secret_knowledge",
  "tracking-knowledge": "secret_knowledge",
  "tracking-event": "secret_knowledge",
};

function categoryOf(kind) {
  if (CATEGORY[kind] !== undefined) return CATEGORY[kind];
  if (kind.startsWith("tracking")) return "tracking_state";
  return "setting";
}

function readPointer(value, pointer) {
  return pointer.split(".").reduce((node, key) => (
    node !== null && node !== undefined && typeof node === "object" ? node[key] : undefined
  ), value);
}

function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Classify one change object or { changes: [...] }. Pure and deterministic. */
export function classifyChange(input) {
  const changes = Array.isArray(input?.changes) ? input.changes : input ? [input] : [];
  if (changes.length === 0) {
    return { schema: SCHEMA, mutates: false, proposal_required: false, categories: [], reasons: ["no changes"] };
  }
  const categories = new Set();
  const reasons = [];
  for (const change of changes) {
    const target = String(change?.target ?? "");
    const colon = target.indexOf(":");
    const kind = colon < 0 ? target : target.slice(0, colon);
    const op = typeof change?.op === "string" ? change.op : "replace";
    categories.add(categoryOf(kind));
    reasons.push(target + " " + op);
    for (const field of WATCHED[kind] ?? []) {
      if (change?.before === undefined && change?.after === undefined) continue;
      if (!same(readPointer(change.before, field), readPointer(change.after, field))) {
        reasons.push(target + " " + field + " changed");
      }
    }
  }
  return {
    schema: SCHEMA,
    mutates: true,
    proposal_required: true,
    categories: [...categories].sort(),
    reasons,
  };
}

function main(argv) {
  const index = argv.indexOf("--input");
  const file = index >= 0 ? argv[index + 1] : undefined;
  if (!file || file.startsWith("--")) {
    process.stderr.write("用法：node classify-change.mjs --input <change.json>\n");
    return 2;
  }
  let input;
  try {
    input = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    process.stderr.write("讀不到或不是合法 JSON：" + file + "（" + error.message + "）\n");
    return 2;
  }
  process.stdout.write(JSON.stringify(classifyChange(input), null, 2) + "\n");
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
