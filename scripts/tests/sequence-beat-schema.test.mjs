import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * Batch 3：Beat 是 narrative 的共用片段，Sequence 是它的容器。
 * 欄位名不變（純搬移），只新增 parent_id 與 timeline；舊文件仍然合法。
 */

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const sharedDir = resolve("packages/knowledge/oh-story/shared/references/data");
const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const load = (dir, name) => JSON.parse(readFileSync(resolve(dir, name), "utf8"));

const sequence = load(dataDir, "sequence.schema.json");
const core = load(sharedDir, "core.schema.json");
const narrative = load(sharedDir, "narrative.module.schema.json");
const refs = {
  ...jsonSchema.loadSchemaDirectory(sharedDir),
  "oh-story/core/v1": core,
  "oh-story/sequence/v1": sequence,
};

const beatSchema = narrative.$defs.Beat;
const groupSchema = sequence.$defs["Sequence.TimelineGroup"];
const errorsOfBeat = (document) => jsonSchema.validate(beatSchema, document, narrative, "$", refs);
const errorsOfGroup = (document) => jsonSchema.validate(groupSchema, document, sequence, "$", refs);

describe("Sequence beats", () => {
  it("composes the shared narrative Beat instead of defining its own", () => {
    assert.equal(sequence.properties.beats.type, "array");
    assert.equal(sequence.properties.beats.items.$ref, "oh-story/module/narrative/v1#/$defs/Beat");
  });

  it("keeps the existing beat fields and adds parent_id", () => {
    const properties = beatSchema.properties;
    for (const name of ["beat", "serial_id", "perspective", "intimacy", "dramaturgy", "triggers_after"]) {
      assert.ok(properties[name], name);
    }
    assert.equal(properties.dramaturgy.$ref, "#/$defs/Beat.Dramaturgy");
    assert.equal(narrative.$defs["Beat.Dramaturgy"].properties.is_turn.type, "boolean");
    assert.ok(!properties.is_turn, "is_turn 只在 dramaturgy 裡");
    assert.deepEqual(errorsOfBeat({ beat: "她推開門", dramaturgy: { is_turn: true } }), []);
    assert.ok(errorsOfBeat({ beat: "她推開門", is_turn: true }).length > 0, "舊路徑不再合法");
    assert.equal(properties.parent_id.type, "string");
    assert.ok(!beatSchema.required.includes("parent_id"));
    assert.deepEqual(beatSchema.required, ["beat"]);
  });

  it("accepts a main beat and a child beat, but not an empty parent id", () => {
    assert.deepEqual(errorsOfBeat({ beat: "她推開門" }), []);
    assert.deepEqual(errorsOfBeat({ beat: "她推開門", parent_id: "beat-01" }), []);
    assert.ok(errorsOfBeat({ beat: "她推開門", parent_id: "" }).length > 0);
    assert.ok(errorsOfBeat({}).length > 0);
  });

  it("carries declared intents and forbidden facts", () => {
    assert.equal(beatSchema.properties.declared.items.$ref, "#/$defs/Beat.Intent");
    assert.deepEqual(errorsOfBeat({
      beat: "她推開門",
      declared: [{ id: "i1", kind: "state-set", path: "characters.aya" }],
      forbidden: ["死亡"],
    }), []);
    assert.ok(errorsOfBeat({ beat: "x", declared: [{ id: "i1", kind: "nope", path: "p" }] }).length > 0);
    assert.ok(errorsOfBeat({ beat: "x", declared: [{ id: "i1", kind: "state-set", path: "" }] }).length > 0);
    assert.ok(errorsOfBeat({ beat: "x", forbidden: [""] }).length > 0);
  });

  it("moves term_id into the intimacy profile", () => {
    const intimacy = narrative.$defs["Beat.Intimacy"];
    assert.equal(beatSchema.properties.intimacy.$ref, "#/$defs/Beat.Intimacy");
    assert.equal(beatSchema.properties.term_id, undefined, "term_id 不再掛在 Beat 上");
    assert.equal(beatSchema.dependentRequired, undefined, "舊的 intimacy -> term_id 守衛已搬進 profile");
    assert.equal(intimacy.allOf[0].$ref, "oh-story/module/intimacy/v1#/$defs/Intimacy.PlanCore");
    assert.equal(intimacy.properties.term_id.type, "string");
    assert.equal(intimacy.properties.term_id.minLength, 1);
    assert.deepEqual(intimacy.dependentRequired, { sensation: ["term_id"] });
    assert.deepEqual(errorsOfBeat({ beat: "她靠近", intimacy: { term_id: "kiss", sensation: "唇、齒、呼吸" } }), []);
    assert.ok(errorsOfBeat({ beat: "她靠近", intimacy: { sensation: "呼吸" } }).length > 0, "sensation 需要 term_id");
    assert.ok(errorsOfBeat({ beat: "她靠近", term_id: "kiss" }).length > 0, "舊路徑不再合法");
    assert.ok(errorsOfBeat({ beat: "她靠近", intimacy: { term_id: "" } }).length > 0, "term_id 不得為空字串");
  });

  it("resolves every $ref it inherited, including reveal", () => {
    const revealed = { beat: "她發現信", perspective: { reveal: { fact_id: "fact:F001", audience: "reader", at_chapter: 1 } } };
    assert.deepEqual(errorsOfBeat(revealed), []);
    assert.ok(errorsOfBeat({ ...revealed, perspective: { reveal: { event_id: "fact:F001" } } }).length > 0);
    assert.ok(errorsOfBeat({ beat: "她發現信", reveal: { fact_id: "fact:F001", audience: "reader", at_chapter: 1 } }).length > 0);
    assert.deepEqual(errorsOfBeat({ beat: "她發現信", perspective: { viewpoint_id: "character:aya" } }), []);
  });
});

describe("Sequence timeline", () => {
  it("is an optional array of story-time groups", () => {
    assert.equal(sequence.properties.timeline.type, "array");
    assert.equal(sequence.properties.timeline.items.$ref, "#/$defs/Sequence.TimelineGroup");
    assert.ok(!sequence.required.includes("timeline"));
    assert.ok(!sequence.required.includes("beats"));
  });

  it("groups beat ids under a TimeSpan", () => {
    assert.deepEqual(groupSchema.required.sort(), ["beat_ids", "span"]);
    assert.equal(groupSchema.properties.span.$ref, "oh-story/core/v1#/$defs/TimeSpan");
    assert.equal(groupSchema.properties.beat_ids.minItems, 1);
    assert.deepEqual(errorsOfGroup({ span: { from: "2026-01-01" }, beat_ids: ["beat-01"] }), []);
    assert.deepEqual(errorsOfGroup({ span: { from: "2026-01-01", to: "2026-02-01" }, beat_ids: ["beat-01", "beat-02"] }), []);
  });

  it("rejects a group without a span or with no beats", () => {
    assert.ok(errorsOfGroup({ beat_ids: ["beat-01"] }).length > 0);
    assert.ok(errorsOfGroup({ span: { from: "2026-01-01" }, beat_ids: [] }).length > 0);
    assert.ok(errorsOfGroup({ span: {}, beat_ids: ["beat-01"] }).length > 0);
    assert.ok(errorsOfGroup({ span: { from: "2026-01-01" }, beat_ids: ["beat-01"], extra: true }).length > 0);
  });
});
