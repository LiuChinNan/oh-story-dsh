import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

/**
 * The plan layer and the record layer are two different shapes that used to be
 * one container: `Intimacy.Plan` is the plan a beat writes, `Intimacy.Record`
 * is what the chapter actually did. `Intimacy.PlanCore` is the shared field
 * fragment under both `Intimacy.Plan` and `Beat.Intimacy`, and a fragment must
 * stay open while each container closes itself: when the fragment declared
 * `additionalProperties: true`, every container's `unevaluatedProperties:
 * false` became a no-op and record-layer fields validated inside the plan
 * layer. These assertions are behavioural on purpose, so any closure mechanism
 * (a fragment, per-property refs, a name whitelist) is free to change while the
 * guarantee must hold.
 */

const require = createRequire(import.meta.url);
const jsonSchema = require("../../packages/knowledge/oh-story/shared/scripts/json-schema.js");

const DATA = "packages/knowledge/oh-story/shared/references/data";
const intimacy = JSON.parse(readFileSync(`${DATA}/intimacy.module.schema.json`, "utf8"));
const narrative = JSON.parse(readFileSync(`${DATA}/narrative.module.schema.json`, "utf8"));
const refs = {
  "oh-story/module/intimacy/v1": intimacy,
  "oh-story/module/narrative/v1": narrative
};

const planKeys = Object.keys(intimacy.$defs["Intimacy.PlanCore"].properties);
const recordKeys = Object.keys(intimacy.$defs["Intimacy.Record"].properties);

/** One sample value per field, so a rejection is about the key, not a bad value. */
function sampleFor(key) {
  const property = intimacy.$defs["Intimacy.Record"].properties[key];
  const value = property?.$ref === undefined ? property : null;
  if (value?.type === "string") return "s";
  if (value?.type === "array") return [];
  if (value?.type === "object") return {};
  return 1;
}

const accepts = (def, document, root) =>
  jsonSchema.validate(def, document, root, "$", { $defs: root.$defs, ...refs }).length === 0;

describe("the plan layer is closed to the record layer", () => {
  it("declares two disjoint layers", () => {
    const overlap = planKeys.filter((key) => recordKeys.includes(key));
    assert.deepEqual(overlap, [], "a field may belong to only one layer");
  });

  it("accepts every plan field in Intimacy.Plan and in Beat.Intimacy", () => {
    const plan = Object.fromEntries(planKeys.map((key) => [key, key === "tags" ? ["first_time"] : "x"]));
    assert.ok(accepts(intimacy.$defs["Intimacy.Plan"], plan, intimacy), JSON.stringify(plan));
    assert.ok(
      accepts(narrative.$defs["Beat.Intimacy"], { ...plan, term_id: "first_time" }, narrative),
      "a beat carries the plan fields plus its term"
    );
  });

  it("rejects every record field in Intimacy.Plan and in Beat.Intimacy", () => {
    for (const key of recordKeys) {
      const value = { [key]: sampleFor(key) };
      assert.ok(
        !accepts(intimacy.$defs["Intimacy.Plan"], value, intimacy),
        `Intimacy.Plan accepted the record field ${key}`
      );
      assert.ok(
        !accepts(narrative.$defs["Beat.Intimacy"], value, narrative),
        `Beat.Intimacy accepted the record field ${key}`
      );
    }
  });

  it("rejects a key neither layer declares", () => {
    for (const def of [intimacy.$defs["Intimacy.Plan"], narrative.$defs["Beat.Intimacy"]]) {
      assert.ok(
        !accepts(def, { not_a_field: "x" }, def === intimacy.$defs["Intimacy.Plan"] ? intimacy : narrative),
        "an undeclared key is not a plan field"
      );
    }
  });
});
