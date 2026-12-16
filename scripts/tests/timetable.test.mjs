import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { projectWeek, validateTimetable } = require(
  resolve("packages/knowledge/oh-story/skills/story-bible/scripts/timetable.js")
);

const slot = (weekday, period, activity = "國文", place_id = "classroom-3a") => ({ weekday, period, place_id, activity });
const base = {
  character_slug: "aya",
  rotation: "odd-even",
  weeks: {
    all: [slot(1, 1)],
    odd: [slot(3, 5, "社團", "kendo-dojo")],
    even: [slot(3, 5, "打工", "cafe")],
  },
};

describe("timetable", () => {
  it("merges the all-week slots with the odd or even rotation", () => {
    assert.deepEqual(projectWeek(base, 1), [slot(1, 1), slot(3, 5, "社團", "kendo-dojo")]);
    assert.deepEqual(projectWeek(base, 2), [slot(1, 1), slot(3, 5, "打工", "cafe")]);
  });

  it("lets an exception replace the whole week", () => {
    const timetable = { ...base, exceptions: [{ week: 3, slots: [slot(6, 2, "文化祭", "gym")] }] };
    assert.deepEqual(projectWeek(timetable, 3), [slot(6, 2, "文化祭", "gym")]);
    assert.deepEqual(projectWeek(timetable, 4), [slot(1, 1), slot(3, 5, "打工", "cafe")]);
  });

  it("sorts by weekday then period", () => {
    const timetable = { character_slug: "aya", rotation: "none", weeks: { all: [slot(5, 2), slot(1, 4), slot(1, 1)] } };
    assert.deepEqual(projectWeek(timetable, 1).map((entry) => `${entry.weekday}:${entry.period}`), ["1:1", "1:4", "5:2"]);
  });

  it("rejects a week with two slots at the same time", () => {
    assert.throws(() => validateTimetable({ character_slug: "aya", rotation: "none", weeks: { all: [slot(1, 1), slot(1, 1)] } }), TypeError);
  });

  it("rejects malformed slots and rotations", () => {
    for (const bad of [
      { character_slug: "aya", rotation: "none", weeks: { all: [slot(0, 1)] } },
      { character_slug: "aya", rotation: "none", weeks: { all: [slot(1, 0)] } },
      { character_slug: "aya", rotation: "none", weeks: { all: [slot(1, 1, "")] } },
      { character_slug: "aya", rotation: "none", weeks: { all: [{ ...slot(1, 1), place_id: "3A" }] } },
      { character_slug: "aya", rotation: "weekly", weeks: { all: [] } },
      { character_slug: "aya", rotation: "none", weeks: { odd: [] } },
      { character_slug: "aya", rotation: "none", weeks: { all: [] }, exceptions: [{ week: 0, slots: [] }] },
      { character_slug: "aya", rotation: "none", weeks: { all: [] }, exceptions: [{ week: 1, slots: [] }, { week: 1, slots: [] }] },
    ]) {
      assert.throws(() => validateTimetable(bad), TypeError, JSON.stringify(bad));
    }
  });

  it("rejects a bad week number", () => {
    for (const bad of [0, -1, 1.5, "1", null]) {
      assert.throws(() => projectWeek(base, bad), TypeError, String(bad));
    }
  });
});
