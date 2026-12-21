import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

import { fixtureDir } from "./helpers/fixture-overlay.mjs";

/**
 * Language purity for the fixture prose.
 *
 * Rewrites have actually shipped Latin words, Vietnamese diacritics and
 * Simplified characters into these chapters, and the structural tests cannot
 * see any of it. Latin and Vietnamese are checked exhaustively. Simplified
 * forms are checked against the exact set that leaked before: a full
 * Simplified/Traditional classification has too many shared code points
 * (后、台、唇、床、筑 are valid Traditional) to assert without false alarms.
 */
const LATIN = /[A-Za-z]{2,}/;
const VIETNAMESE = /[ăâêôơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu;
const SIMPLIFIED_REGRESSIONS = new Set([..."这们时说话场动赛号规则伤摊谜颗铁纽灯绕开挡缘现纸张样飞过习础让认识词汇写读听见长门问间关无爱体质边变处备带单双对发难应该谁岁数"]);

const STORY = join(import.meta.dirname, "..", "demo-fixtures", "story");
const names = () =>
  readdirSync(STORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("antqueen-sub-"))
    .map((entry) => entry.name)
    .sort();

describe("fixture language", () => {
  it("writes chapters as Chinese prose with no Latin words and no Vietnamese diacritics", () => {
    const findings = [];
    for (const name of names()) {
      const chapters = join(fixtureDir(name), "chapters");
      for (const file of readdirSync(chapters)) {
        if (!file.endsWith(".md")) continue;
        readFileSync(join(chapters, file), "utf8").split("\n").forEach((line, index) => {
          const latin = line.match(LATIN);
          if (latin) findings.push(`${name}/${file}:${index + 1} 拉丁 ${latin[0]}`);
          const vietnamese = line.match(VIETNAMESE);
          if (vietnamese) findings.push(`${name}/${file}:${index + 1} 越南 ${vietnamese[0]}`);
        });
      }
    }
    assert.deepEqual(findings, []);
  });

  it("never reintroduces a Simplified character that already leaked once", () => {
    const findings = [];
    for (const name of names()) {
      const root = fixtureDir(name);
      for (const file of readdirSync(join(root, "chapters"))) {
        if (!file.endsWith(".md")) continue;
        readFileSync(join(root, "chapters", file), "utf8").split("\n").forEach((line, index) => {
          const simplified = [...new Set([...line].filter((ch) => SIMPLIFIED_REGRESSIONS.has(ch)))];
          if (simplified.length) findings.push(`${name}/chapters/${file}:${index + 1} 簡體 ${simplified.join("")}`);
        });
      }
    }
    assert.deepEqual(findings, []);
  });
});
