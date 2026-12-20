import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const pool = require(`${scripts}/proposal-pool.js`);

describe("proposal pool", () => {
  it("renders a retry brief with no rejected entry", () => {
    assert.equal(
      pool.formatRetryBrief({ node: "opening.core", attempt: 0, direction: "換方向", accepted: [], rejected: [] }),
      "## 重試：opening.core（第 1 次）\n新方向：換方向\n\n## 上次已接受（已定案，不要重提）\n（無）\n\n## 上次被否決（不要重提）\n（無）\n",
    );
  });

  it("renders each rejected entry with its target and section", () => {
    const text = pool.formatRetryBrief({
      node: "opening.core",
      attempt: 2,
      direction: "再想",
      accepted: [{ target: "synopsis", section: "notes", excerpt: "已定的梗概" }],
      rejected: [{ target: "character:林晚", section: "psyche", reason: "動機斷裂", excerpt: "原句" }],
    });
    assert.match(text, /第 3 次/u);
    assert.match(text, /- \[synopsis#notes\] 已定的梗概/u);
    assert.match(text, /- \[character:林晚#psyche\] 動機斷裂：原句/u);
  });

  it("exports the pool and decision path", () => {
    for (const name of ["poolFor", "nodeDecisions", "retryBrief"]) {
      assert.equal(typeof pool[name], "function", name);
    }
  });
});
