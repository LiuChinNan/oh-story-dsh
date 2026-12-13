import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyChange } from "../../packages/knowledge/oh-story/shared/scripts/classify-change.mjs";

describe("classify change", () => {
  it("requires a proposal for every book mutation", () => {
    const cases = [
      [{ target: "chapter:12", op: "replace" }, "manuscript"],
      [{
        target: "character:lin_wan",
        op: "replace",
        before: { sections: { identity: { life_state: "active" } } },
        after: { sections: { identity: { life_state: "dead" } } },
      }, "character_state"],
      [{ target: "faction:house_baenre", op: "replace" }, "faction_state"],
      [{ target: "visual-setting", op: "replace" }, "prop_state"],
      [{
        target: "tracking-secret:S1",
        op: "replace",
        before: { sections: { revealed_at_chapter: null } },
        after: { sections: { revealed_at_chapter: 12 } },
      }, "secret_knowledge"],
    ];
    for (const [change, category] of cases) {
      const result = classifyChange(change);
      assert.equal(result.mutates, true);
      assert.equal(result.proposal_required, true);
      assert.ok(result.categories.includes(category), category);
    }
  });

  it("names the watched field that changed", () => {
    const result = classifyChange({
      target: "character:lin_wan",
      op: "replace",
      before: { sections: { identity: { life_state: "active" } } },
      after: { sections: { identity: { life_state: "dead" } } },
    });
    assert.ok(result.reasons.some((line) => line.includes("life_state changed")));
  });

  it("does not require a proposal when nothing changed", () => {
    assert.deepEqual(classifyChange({ changes: [] }), {
      schema: "story-proposal-classify/v1",
      mutates: false,
      proposal_required: false,
      categories: [],
      reasons: ["no changes"],
    });
  });
});
