import assert from "node:assert/strict";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js");
const BOOK = resolve("scripts/demo-fixtures/story/trick-narrative-demo");

function report(chapter) {
  const result = spawnSync(execPath, [SCRIPT, "--book", BOOK, "--chapter", String(chapter), "--json"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

describe("trick narrative fixture", () => {
  it("shows the reader the false fact at chapter 2 while hiding the true one", () => {
    const value = report(2);
    const lie = value.facts.find((item) => item.fact_id === "F003");
    const truth = value.facts.find((item) => item.fact_id === "F002");
    assert.equal(lie.truth, "false");
    assert.equal(lie.reader_known, true);
    assert.equal(truth.truth, "true");
    assert.equal(truth.reader_known, false);
    const saya = value.beliefs.find((edge) => edge.holder_id === "character:沙耶" && edge.fact_id === "F003");
    assert.deepEqual(saya.reveal, { author: true, character: true, reader: true });
  });

  it("reveals the lie, the truth and the body at chapter 3", () => {
    const value = report(3);
    for (const id of ["F001", "F002", "F003", "F004"]) {
      assert.equal(value.facts.find((item) => item.fact_id === id).reader_known, true, id);
    }
    assert.deepEqual(value.unresolved, []);
    assert.deepEqual(value.conflicts, []);
  });

  it("keeps the second key character-only", () => {
    const value = report(3);
    const key = value.facts.find((item) => item.fact_id === "F005");
    assert.equal(key.reader_known, false);
    assert.deepEqual(key.known_by, ["character:千鶴"]);
  });

  it("plants the fair-play clues before the reveal", () => {
    const value = report(2);
    assert.equal(value.facts.find((item) => item.fact_id === "F007").reader_known, true);
    assert.equal(value.facts.find((item) => item.fact_id === "F008").reader_known, true);
    const saya = value.beliefs.find((edge) => edge.holder_id === "character:沙耶" && edge.fact_id === "F002");
    assert.equal(saya, undefined);
  });

  it("moves the viewpoint character to suspicion after the twist", () => {
    const value = report(3);
    const saya = value.beliefs.find((edge) => edge.holder_id === "character:沙耶" && edge.fact_id === "F002");
    assert.equal(saya.belief_state, "suspects");
    assert.deepEqual(saya.reveal, { author: true, character: true, reader: true });
  });
});
