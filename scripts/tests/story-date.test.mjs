import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { compareStoryDates, parseStoryDate, toSortKey } = require(
  resolve("packages/knowledge/oh-story/skills/story-bible/scripts/story-date.js")
);

describe("story date", () => {
  it("keeps each precision instead of padding it away", () => {
    assert.deepEqual(parseStoryDate("2029"), { year: 2029, month: null, day: null, quarter: null, precision: "year" });
    assert.deepEqual(parseStoryDate("2029-Q2"), { year: 2029, month: null, day: null, quarter: 2, precision: "quarter" });
    assert.deepEqual(parseStoryDate("2029-04"), { year: 2029, month: 4, day: null, quarter: null, precision: "month" });
    assert.deepEqual(parseStoryDate("2029-04-17"), { year: 2029, month: 4, day: 17, quarter: null, precision: "day" });
  });

  it("accepts a real leap day and rejects it in a common year", () => {
    assert.equal(parseStoryDate("2032-02-29").precision, "day");
    assert.throws(() => parseStoryDate("2030-02-29"), TypeError);
  });

  it("rejects malformed text and impossible days", () => {
    for (const bad of ["", "2029-13", "2029-Q5", "2029-4", "29-04", "2029-04-31", "2029-04-17x", 2029]) {
      assert.throws(() => parseStoryDate(bad), TypeError, String(bad));
    }
  });

  it("sorts by the first day a date can mean", () => {
    const keys = ["2029", "2029-Q2", "2029-04", "2029-04-17", "2029-05", "2030"].map((text) => toSortKey(parseStoryDate(text)));
    assert.deepEqual(keys, ["2029-01-01", "2029-04-01", "2029-04-01", "2029-04-17", "2029-05-01", "2030-01-01"]);
  });

  it("treats two precisions with the same start as equal in ordering", () => {
    assert.equal(compareStoryDates(parseStoryDate("2029-Q2"), parseStoryDate("2029-04")), 0);
    assert.equal(compareStoryDates(parseStoryDate("2029-04"), parseStoryDate("2029-04-17")), -1);
    assert.equal(compareStoryDates(parseStoryDate("2030"), parseStoryDate("2029-12-31")), 1);
  });
});
