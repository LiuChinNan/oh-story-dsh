import { describe, expect, it } from "vitest";
import { FRONTMATTER } from "../src/frontmatter.js";

describe("bundled Markdown frontmatter", () => {
  it("matches LF and CRLF frontmatter and returns the content offset", () => {
    const lf = "---\nname: x\ndescription: y\n---\nbody\n";
    const lfMatch = FRONTMATTER.exec(lf);
    expect(lfMatch?.[1]).toBe("name: x\ndescription: y");
    expect(lf.slice(lfMatch?.[0].length ?? 0)).toBe("body\n");

    const crlf = "---\r\nname: x\r\n---\r\nbody";
    expect(FRONTMATTER.exec(crlf)?.[1]).toBe("name: x");
  });

  it("does not match frontmatter that is not at the start", () => {
    expect(FRONTMATTER.exec("body\n---\nname: x\n---\n")).toBeNull();
  });
});
