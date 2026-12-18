import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import { readSchemas } from "../audit-schema-naming.mjs";

/**
 * Every `id` property without a $ref carries an explicit identity decision.
 * XTagId and Slug are expressed in the schema itself; the rest are recorded in
 * scripts/schema-id-identities.json with a reason, and this test keeps that
 * ledger exact so a new id site cannot appear undecided.
 */

const IDENTITIES = new Set(["identifier", "nullable-identifier"]);
const ledger = JSON.parse(readFileSync(resolve("scripts/schema-id-identities.json"), "utf8"));

const actual = new Map();
for (const { schema, kind } of readSchemas()) {
  const visit = (node, path) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    for (const [key, value] of Object.entries(node.properties ?? {})) {
      if (key === "id" && value && typeof value === "object" && value.$ref === undefined) {
        actual.set(`${kind}#${path}.id`, JSON.stringify(value).includes('"null"') ? "nullable-identifier" : "identifier");
      }
      visit(value, path + "." + key);
    }
    for (const [key, value] of Object.entries(node)) if (key !== "properties") visit(value, path + "." + key);
  };
  visit(schema, "$");
}

describe("schema id identities", () => {
  it("registers every id without a $ref, and nothing stale", () => {
    assert.deepEqual([...actual.keys()].sort(), Object.keys(ledger.sites).sort());
  });

  it("records a known identity and a reason for each", () => {
    for (const [site, entry] of Object.entries(ledger.sites)) {
      assert.ok(IDENTITIES.has(entry.identity), `${site}: ${entry.identity}`);
      assert.equal(entry.identity, actual.get(site), site);
      assert.ok(entry.reason.length > 0, `${site}: missing reason`);
    }
  });
});
