import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WORKBENCH_LAYOUT_ATTRIBUTES } from "../src/client/workbench-layout.js";

const stylesheet = readFileSync(resolve(import.meta.dirname, "../src/client/plugin.css"), "utf8");

function stylesheetAttributes(): { readonly attribute: string; readonly value: string | undefined }[] {
  return [...stylesheet.matchAll(/\[(data-oh-[a-z-]+)(?:="([^"]*)")?\]/gu)].map((match) => ({
    attribute: match[1] ?? "",
    value: match[2]
  }));
}

describe("workbench layout attribute contract", () => {
  it("never selects an attribute value the workbench does not produce", () => {
    const produced = new Map<string, Set<string>>(Object.values(WORKBENCH_LAYOUT_ATTRIBUTES).map(({ attribute, values }) => [attribute, new Set<string>(values)]));
    const selected = stylesheetAttributes();
    expect(selected.length).toBeGreaterThan(0);
    for (const { attribute, value } of selected) {
      const values = produced.get(attribute);
      expect(values, `${attribute} is not a produced layout attribute`).toBeDefined();
      if (value !== undefined) expect(values?.has(value), `${attribute}="${value}" is not produced`).toBe(true);
    }
  });

  it("selects every declared attribute somewhere in the stylesheet", () => {
    const selected = new Set(stylesheetAttributes().map(({ attribute }) => attribute));
    for (const { attribute } of Object.values(WORKBENCH_LAYOUT_ATTRIBUTES)) {
      expect(selected.has(attribute), `${attribute} is never selected by plugin.css`).toBe(true);
    }
  });
});
