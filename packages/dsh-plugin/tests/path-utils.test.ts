import { describe, expect, it } from "vitest";
import { isStrictlyInside } from "../src/path-utils.js";

describe("strict path containment", () => {
  it("accepts descendants and rejects the root itself, parents, siblings, and prefix tricks", () => {
    expect(isStrictlyInside("/a/b", "/a/b/c.md")).toBe(true);
    expect(isStrictlyInside("/a/b", "/a/b/c/d.md")).toBe(true);
    expect(isStrictlyInside("/a/b", "/a/b")).toBe(false);
    expect(isStrictlyInside("/a/b", "/a/b/../c.md")).toBe(false);
    expect(isStrictlyInside("/a/b", "/a/c.md")).toBe(false);
    expect(isStrictlyInside("/a/b", "/a/bc.md")).toBe(false);
  });
});
