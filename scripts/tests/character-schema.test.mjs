import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const DATA = "packages/knowledge/oh-story/shared/references/data";
const PROPOSAL = "packages/knowledge/oh-story/skills/story-proposal/references/data";

const CORE = read(`${DATA}/core.schema.json`);
const CHARACTER = read(`${DATA}/character.module.schema.json`);
const TRACKING = read(`${DATA}/tracking.module.schema.json`);
const TRACKING_CHARACTER = read(`${PROPOSAL}/tracking-character.schema.json`);
const REFS = {
  "oh-story/core/v1": CORE,
  "oh-story/module/character/v1": CHARACTER,
  "oh-story/module/tracking/v1": TRACKING
};

const current = { identity: "林晚", location: "學園", goal: "找出密信", state: "警戒" };
const fullCurrent = {
  ...current,
  abilities_resources: ["劍術"],
  relationships: ["與江晨互相利用"],
  beliefs: ["相信館長已死"],
  open_threads: ["密信下落"]
};

const errorsOf = (schema, value) => jsonSchema.validate(schema, value, schema, "$", REFS);
const currentSchema = { $ref: "#/$defs/Character.Current", $defs: CHARACTER.$defs };
const trackingSchema = { ...TRACKING_CHARACTER };

const trackingDocument = (sections) => ({ schema_version: 1, kind: "tracking-character", id: "0123456789abcdef", slug: "lin-wan", sections });

describe("character/v1 Character.Current", () => {
  it("accepts the narrative state fields", () => {
    assert.deepEqual(errorsOf(currentSchema, fullCurrent), []);
  });

  it("stays closed around its own fields", () => {
    assert.ok(errorsOf(currentSchema, { ...current, header: { through_chapter: 1 } }).length > 0);
  });

  it("shares one open mixin with the tracking view", () => {
    assert.equal(CHARACTER.$defs["Character.CurrentCore"]["x-fragment"], true);
    assert.equal(CHARACTER.$defs["Character.CurrentCore"].additionalProperties, undefined);
    assert.equal(CHARACTER.$defs["Character.CurrentCore"].unevaluatedProperties, undefined);
  });
});

describe("tracking-character is the view of Character.Current", () => {
  it("accepts every Current field plus header and notes", () => {
    assert.deepEqual(errorsOf(trackingSchema, trackingDocument({
      ...fullCurrent,
      header: { title: "林晚", state_revision: 2, through_chapter: 3 },
      notes: { text: "作者備註" }
    })), []);
  });

  it("still rejects a field outside Current, header and notes", () => {
    assert.ok(errorsOf(trackingSchema, trackingDocument({ ...current, health: 90 })).length > 0);
  });

  it("names its role rather than the ledger it projects from", () => {
    assert.equal(TRACKING_CHARACTER.title, "tracking character view");
  });
});
