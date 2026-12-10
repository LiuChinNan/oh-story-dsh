import { describe, expect, it } from "vitest";
import { objectRecord } from "../src/value-guards.js";

describe("value guards", () => {
  it("accepts only non-null, non-array objects", () => {
    const record = { a: 1 };
    expect(objectRecord(record)).toBe(record);
    for (const value of [null, undefined, 1, "x", true, [1], () => {}]) {
      expect(objectRecord(value), String(value)).toBeUndefined();
    }
  });
});
