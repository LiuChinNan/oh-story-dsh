import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const report = require(`${scripts}/book-lint-report.js`);

describe("book lint report", () => {
  it("collects findings in order", () => {
    const findings = report.createFindings();
    findings.add("N001", "error", "a.md", "訊息");
    assert.deepEqual(findings.list, [{ rule: "N001", severity: "error", path: "a.md", message: "訊息" }]);
  });

  it("promotes only the strict rules", () => {
    assert.equal(report.severityOf("N002", true), "error");
    assert.equal(report.severityOf("N002", false), "warning");
    assert.equal(report.severityOf("X001", true), "warning");
    assert.equal(report.severityOf("N001", false), "error");
  });

  it("summarizes by severity and allowance", () => {
    assert.deepEqual(
      report.summarize([
        { rule: "A", severity: "error" },
        { rule: "B", severity: "warning" },
        { rule: "C", severity: "error", allowed: true },
      ]),
      { errors: 1, warnings: 1, allowed: 1, by_rule: { A: 1, B: 1, C: 1 } },
    );
  });

  it("sorts by rule, path and message and formats a line", () => {
    const sorted = report.sortFindings([
      { rule: "B", path: "a", message: "m" },
      { rule: "A", path: "b", message: "n" },
    ]);
    assert.deepEqual(sorted.map((item) => item.rule), ["A", "B"]);
    const text = report.formatText({
      project: "p",
      summary: { errors: 1, warnings: 0, allowed: 0 },
      findings: [{ severity: "error", rule: "N001", path: "a", message: "m" }],
    });
    assert.match(text, /ERROR N001 a m/u);
  });
});
