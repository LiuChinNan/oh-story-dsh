import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const calendar = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/calendar.js"));
const { academicYear, projectOccurrences } = calendar;

// 2029 學年：2029-04-01 .. 2030-03-31。
const YEAR = academicYear(2029);
const occasion = (extra) => ({ id: "cal-test", name: "測試事件", ...extra });
const project = (extra, year = YEAR) => projectOccurrences(occasion(extra), year);

describe("academicYear", () => {
  it("runs April 1 to the following March 31", () => {
    assert.deepEqual(YEAR, { startYear: 2029, start: "2029-04-01", end: "2030-03-31" });
    assert.deepEqual(academicYear(2030), { startYear: 2030, start: "2030-04-01", end: "2031-03-31" });
  });

  it("rejects a startYear that is not a positive integer", () => {
    for (const bad of [0, -1, 2029.5, "2029", null, undefined, NaN]) {
      assert.throws(() => academicYear(bad), /academicYear\.startYear/, String(bad));
    }
  });
});

describe("projectOccurrences fixed", () => {
  it("places a month after April in the starting calendar year", () => {
    assert.deepEqual(project({ kind: "fixed", month: 6, day: 15 }), [
      { occasion_id: "cal-test", name: "測試事件", from: "2029-06-15", to: "2029-06-15" },
    ]);
  });

  it("places a month before April in the next calendar year", () => {
    assert.deepEqual(project({ kind: "fixed", month: 1, day: 10 }), [
      { occasion_id: "cal-test", name: "測試事件", from: "2030-01-10", to: "2030-01-10" },
    ]);
  });

  it("keeps both academic-year boundaries inside the year", () => {
    assert.equal(project({ kind: "fixed", month: 4, day: 1 })[0].from, "2029-04-01");
    assert.equal(project({ kind: "fixed", month: 3, day: 31 })[0].to, "2030-03-31");
  });

  it("returns from equal to to for a fixed occasion", () => {
    const [only] = project({ kind: "fixed", month: 10, day: 15 });
    assert.equal(only.from, only.to);
    assert.deepEqual(Object.keys(only).sort(), ["from", "name", "occasion_id", "to"]);
  });

  it("accepts February 29 in a leap year and throws a TypeError in a non-leap year", () => {
    // 2027 學年的二月落在 2028（閏年）；2028 學年的二月落在 2029（非閏年）。
    assert.deepEqual(
      project({ kind: "fixed", month: 2, day: 29 }, academicYear(2027)),
      [{ occasion_id: "cal-test", name: "測試事件", from: "2028-02-29", to: "2028-02-29" }],
    );
    assert.throws(() => project({ kind: "fixed", month: 2, day: 29 }, academicYear(2028)), /occasion\.day/);
  });

  it("names the offending field for a bad month or day", () => {
    for (const bad of [13, 0, "6", 6.5, undefined]) {
      assert.throws(() => project({ kind: "fixed", month: bad, day: 10 }), /occasion\.month/, String(bad));
    }
    for (const bad of [0, 32, -1, "10", undefined, 2.5]) {
      assert.throws(() => project({ kind: "fixed", month: 6, day: bad }), /occasion\.day/, String(bad));
    }
    assert.throws(() => project({ kind: "fixed", month: 2, day: 30 }), /occasion\.day/);
    assert.throws(() => project({ kind: "fixed", month: 4, day: 31 }), /occasion\.day/);
  });
});

describe("projectOccurrences flexible", () => {
  it("projects a July window to that whole month", () => {
    // window 只有月份粒度，所以七月視窗就是 07-01 到 07-31。
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 7, month_end: 7 } }), [
      { occasion_id: "cal-test", name: "測試事件", from: "2029-07-01", to: "2029-07-31" },
    ]);
  });

  it("clips a window that crosses the March to April boundary at March 31", () => {
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 3, month_end: 4 } }), [
      { occasion_id: "cal-test", name: "測試事件", from: "2030-03-01", to: "2030-03-31" },
    ]);
  });

  it("keeps a November to February window inside the year and ends on the real last day", () => {
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 11, month_end: 2 } }), [
      { occasion_id: "cal-test", name: "測試事件", from: "2029-11-01", to: "2030-02-28" },
    ]);
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 11, month_end: 2 } }, academicYear(2027)), [
      { occasion_id: "cal-test", name: "測試事件", from: "2027-11-01", to: "2028-02-29" },
    ]);
  });

  it("returns an empty array when the window falls completely outside the year", () => {
    // 月曆視窗一律落在 Apr 1..Mar 31 內，所以這裡用縮短的年界來驗證交集守衛。
    const narrow = { startYear: 2029, start: "2029-05-01", end: "2029-05-20" };
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 9, month_end: 9 } }, narrow), []);
    assert.deepEqual(project({ kind: "flexible", window: { month_start: 4, month_end: 4 } }, narrow), []);
  });

  it("names the offending field for a bad window", () => {
    assert.throws(() => project({ kind: "flexible" }), /occasion\.window/);
    assert.throws(() => project({ kind: "flexible", window: null }), /occasion\.window/);
    assert.throws(() => project({ kind: "flexible", window: { month_end: 6 } }), /window\.month_start/);
    assert.throws(() => project({ kind: "flexible", window: { month_start: 5 } }), /window\.month_end/);
    assert.throws(() => project({ kind: "flexible", window: { month_start: 0, month_end: 6 } }), /window\.month_start/);
    assert.throws(() => project({ kind: "flexible", window: { month_start: 5, month_end: 13 } }), /window\.month_end/);
  });
});

describe("projectOccurrences input guard", () => {
  it("names the offending field for a bad kind, id, name or year", () => {
    assert.throws(() => project({ kind: "movable", month: 6, day: 1 }), /occasion\.kind/);
    assert.throws(() => projectOccurrences({ name: "x", kind: "fixed", month: 6, day: 1 }, YEAR), /occasion\.id/);
    assert.throws(() => projectOccurrences({ id: "x", kind: "fixed", month: 6, day: 1 }, YEAR), /occasion\.name/);
    assert.throws(() => project({ kind: "fixed", month: 6, day: 1 }, null), /projectOccurrences\.year/);
    assert.throws(() => project({ kind: "fixed", month: 6, day: 1 }, { startYear: 0, start: "a", end: "b" }), /year\.startYear/);
    assert.throws(() => project({ kind: "fixed", month: 6, day: 1 }, { startYear: 2029, start: "2030-01-01", end: "2029-01-01" }), /year\.start/);
    assert.throws(() => projectOccurrences(null, YEAR), /projectOccurrences\.occasion/);
  });

  it("does not read the machine timezone: every date is UTC-built", () => {
    const [only] = project({ kind: "fixed", month: 4, day: 1 });
    assert.match(only.from, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(Date.parse(only.from), Date.UTC(2029, 3, 1));
  });
});
