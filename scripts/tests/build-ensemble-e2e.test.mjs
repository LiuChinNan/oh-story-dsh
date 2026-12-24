import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const BUNDLE = "packages/knowledge/oh-story";
const shared = require(resolve(BUNDLE + "/shared/scripts/json-schema.js"));
const xtag = require(resolve(BUNDLE + "/shared/scripts/x-tag.js"));
const { validate, loadSchemaDirectory } = shared;
const { mintUniqueXTag } = xtag;

const BOOK = fixtureDir("antqueen-build-sample");

describe("build-ensemble proposal shape", () => {
  const refs = loadSchemaDirectory(resolve(BUNDLE + "/shared/references/data"));

  it("a household ensemble assembles as one multi-item proposal input", () => {
    const used = new Set();
    const members = ["書記", "書記夫人", "長女", "次女", "祖父"].map((name, index) => {
      const xtag = mintUniqueXTag("ensemble.書記一家." + name, "cast-" + (index + 1), used);
      used.add(xtag);
      return { name, xtag };
    });
    assert.equal(new Set(members.map((m) => m.xtag)).size, 5, "重名不重 tag");

    const input = {
      node: "settings.character",
      items: [
        ...members.map((member, index) => ({
          item_id: "cast-" + (index + 1),
          target: "character:" + member.xtag,
          op: "create",
          after: { schema_version: 1, kind: "character", id: member.xtag, sections: {} },
        })),
        { item_id: "house", target: "faction:house-shujii", op: "create", after: { note: "家戶權力單位，producer 部門深填" } },
        { item_id: "kin-1", target: "relation:rel-0001", op: "create", after: { note: "書記 ↔ 長女" } },
      ],
    };

    const proposalInput = JSON.parse(readFileSync(BUNDLE + "/skills/story-proposal/references/data/proposal-input.schema.json", "utf8"));
    const errors = validate(proposalInput, input, proposalInput, "$", refs);
    assert.deepEqual(errors, [], "卡司計畫必須通過 proposal-input 契約");
    for (const item of input.items) {
      assert.match(item.target, /^[a-z][a-z0-9-]*:[^:\s]+$/, "target 是邏輯身分 kind:id");
      assert.ok(["character", "faction", "relation"].includes(item.target.split(":")[0]));
    }
  });

  it("the same candidate validates against the candidate contract", () => {
    const candidate = {
      schema_version: 1,
      kind: "candidate",
      id: "c-buildensemble-" + "a3f9c1d2",
      target: "character:" + mintUniqueXTag("ensemble.樣本", "cast-1", new Set()),
      created_at: "2026-12-25",
      source: "build-ensemble",
      text: "書記一家：四名成員與一個家戶的卡司計畫。",
    };
    const candidateSchema = JSON.parse(readFileSync(BUNDLE + "/skills/story-proposal/references/data/candidate.schema.json", "utf8"));
    assert.deepEqual(validate(candidateSchema, candidate, candidateSchema, "$", refs), []);
  });

  it("the fixture sample book stays readable for module tests", () => {
    assert.ok(readFileSync(join(BOOK, "settings", "文風.json"), "utf8").length > 0);
  });
});
