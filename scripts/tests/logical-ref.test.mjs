import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * 一個 context 只能有一種「邏輯參照」的編碼。
 * core 的 Ref 是完整指名的字串 <kind>:<id>，id 不可省略；
 * {kind, id} 這種 id 可為 null 的目標只服務提案（提案可以指向整份文件），
 * 所以它住在 story-proposal 本地，叫 Proposal.Target，不是 core 的通用型別。
 */

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const core = read("packages/knowledge/oh-story/shared/references/data/core.schema.json");
const proposal = read("packages/knowledge/oh-story/skills/story-proposal/references/data/proposal.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core, "oh-story/proposal/v1": proposal };

const proposalItem = proposal.$defs["Proposal.ProposalItem"];
const baseItem = { id: "09ca4fd2c2dc4b33", slug: "old-letter", name: "舊信", category: "document" };
const item = refs["oh-story/module/world/v1"].$defs.Item;
const errorsOfItem = (document) => jsonSchema.validate(item, document, refs["oh-story/module/world/v1"], "$", refs);

const proposalTarget = proposal.$defs["Proposal.Target"];
const errorsOfTarget = (value) => jsonSchema.validate(proposalTarget, value, proposal, "$", refs);

describe("core Item references use the Ref string", () => {
  it("no longer carries a core Target type", () => {
    assert.equal(core.$defs.Target, undefined);
    assert.equal(item.properties.holder_id.$ref, "oh-story/core/v1#/$defs/PartyRef");
    assert.equal(item.properties.owner_id.$ref, "oh-story/core/v1#/$defs/PartyRef");
    assert.equal(JSON.stringify(core).includes("#/$defs/Target"), false);
  });

  it("accepts a named holder and owner as character: or faction:", () => {
    for (const holder_id of ["character:aya", "faction:kendo", "character:lin-wan"]) {
      assert.deepEqual(errorsOfItem({ ...baseItem, holder_id, owner_id: holder_id }), [], holder_id);
    }
  });

  it("rejects the object form and a name without a kind", () => {
    for (const bad of [
      { kind: "character", id: "aya" },
      "aya",
      "",
      "character:",
      "Character:aya",
      "place:aya",
      null,
    ]) {
      assert.ok(errorsOfItem({ ...baseItem, holder_id: bad }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects the object form for the owner too", () => {
    assert.ok(errorsOfItem({ ...baseItem, owner_id: { kind: "faction", id: "kendo" } }).length > 0);
    assert.ok(errorsOfItem({ ...baseItem, owner_id: "settings/props.json" }).length > 0);
  });
});

describe("Proposal.Target is local to story-proposal", () => {
  it("the proposal item points at the local def", () => {
    assert.equal(proposalItem.properties.target.$ref, "#/$defs/Proposal.Target");
    assert.deepEqual(proposalTarget.required, ["kind"]);
    assert.equal(proposalTarget.additionalProperties, false);
  });

  it("accepts a whole-document target with a null id", () => {
    assert.deepEqual(errorsOfTarget({ kind: "synopsis", id: null }), []);
    assert.deepEqual(errorsOfTarget({ kind: "synopsis" }), []);
  });

  it("accepts a target with a concrete id", () => {
    assert.deepEqual(errorsOfTarget({ kind: "character", id: "aya" }), []);
    assert.deepEqual(errorsOfTarget({ kind: "volume-outline", id: "2" }), []);
  });

  it("rejects the bare Ref string, a missing kind and unknown keys", () => {
    for (const bad of ["character:aya", "synopsis", 7, null, { id: "aya" }, { kind: "" }, { kind: "character", id: 5 }, { kind: "character", file: "a.json" }]) {
      assert.ok(errorsOfTarget(bad).length > 0, JSON.stringify(bad));
    }
  });

  it("keeps the shape proposal.js writes for a target", () => {
    // proposal.js 把 "character:林晚" 解析成 {kind,id}，把 "synopsis" 解析成 id 為 null。
    const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));
    for (const written of ["character:林晚", "synopsis", "volume-outline:2"]) {
      assert.deepEqual(errorsOfTarget(proposals.parseTarget(written)), [], written);
    }
  });
});
