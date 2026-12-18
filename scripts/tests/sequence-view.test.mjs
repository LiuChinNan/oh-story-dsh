import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sequence_view.js");
const DEMO = resolve("scripts/demo-fixtures/story/trick-narrative-demo");

function run(book, chapter) {
  const result = spawnSync(execPath, [SCRIPT, "--book", book, "--chapter", String(chapter), "--json"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function write(root, relative, value) {
  const file = join(root, relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", "utf8");
}

function fact(id, reader) {
  return { schema_version: 1, kind: "tracking-fact", id, sections: { fact_id: id, statement: `${id} statement`, truth: "true", reader } };
}

function belief(id, holder, factId, beliefState) {
  return {
    schema_version: 1, kind: "tracking-knowledge", id,
    sections: { holder_id: holder, fact_id: factId, belief_state: beliefState, learned_at: { chapter: 1 } },
  };
}

describe("sequence view", () => {
  it("projects the trick demo scenes onto viewpoint knowledge", () => {
    const view = run(DEMO, 3);
    assert.equal(view.schema, "sequence-view/v1");
    assert.deepEqual(view.unresolved, []);
    const [first, second, third] = view.scenes;
    assert.deepEqual(first.shows.map((item) => item.fact_id), ["F007", "F008"]);
    assert.deepEqual(first.withholds.map((item) => item.fact_id), ["F005"]);
    assert.deepEqual(first.gaps, []);
    assert.deepEqual(second.gaps.map((gap) => `${gap.kind}:${gap.fact_id}`), [
      "shown_but_viewpoint_unaware:F001",
      "shown_but_viewpoint_unaware:F004",
    ]);
    assert.equal(third.viewpoint_id, "character:冬吾");
    assert.deepEqual(third.gaps, []);
  });

  it("marks the viewpoint as misled when a shown fact is false", () => {
    const first = run(DEMO, 1);
    assert.deepEqual(first.scenes[0].gaps.map((gap) => `${gap.kind}:${gap.fact_id}`), ["viewpoint_misled:F006"]);
    const second = run(DEMO, 2);
    assert.deepEqual(second.scenes[0].gaps.map((gap) => `${gap.kind}:${gap.fact_id}`), ["viewpoint_misled:F003"]);
    assert.deepEqual(second.review_items.map((item) => item.item_id), ["seq-scene-002-1:viewpoint_misled:F003"]);
    assert.equal(second.review_items[0].severity, "info");
  });

  it("reports plan and tracking disagreements without guessing", () => {
    const book = mkdtempSync(join(tmpdir(), "sequence-view-"));
    try {
      write(book, "tracking/_tracking-state.json", {
        schema_version: 4, book_title: "投影測試", last_committed_chapter: 3,
        imported_through_chapter: 0, state_revision: 0, wordcount_records: {}, manifest: [],
      });
      write(book, "tracking/facts/F010.json", fact("F010", { reveal_state: "hidden", reveal_chapter: null }));
      write(book, "tracking/facts/F011.json", fact("F011", { reveal_state: "revealed", reveal_chapter: 2 }));
      write(book, "tracking/knowledge/B100.json", belief("B100", "character:主角", "F010", "believes_false"));
      write(book, "outline/sequence-001.json", {
        schema_version: 1, kind: "sequence", id: "seq-001", plot_event_ref: "plot-event:E1",
        parts: [{ label: "p", summary: "s", chapter_ids: [3] }],
        scenes: [
          { id: "s1", chapter: 3, order: 1, summary: "x", viewpoint_id: "character:主角", shows_fact_ids: ["fact:F010"], withholds_fact_ids: ["fact:F011"] },
          { id: "s2", chapter: 2, order: 1, summary: "y", viewpoint_id: "character:主角", shows_fact_ids: ["fact:F010"] },
          { id: "s3", chapter: 3, order: 2, summary: "z", viewpoint_id: "character:主角", shows_fact_ids: ["fact:F999"] },
        ],
        chapter_budget: 1, word_budget: 800,
      });

      const view = run(book, 3);
      assert.deepEqual(view.scenes.map((scene) => scene.scene_id), ["s1", "s3"]);
      const gaps = view.scenes[0].gaps.map((gap) => gap.kind);
      assert.ok(gaps.includes("planned_but_not_revealed"));
      assert.ok(gaps.includes("viewpoint_denies_truth"));
      assert.ok(gaps.includes("withheld_but_already_revealed"));
      assert.ok(view.review_items.some((item) => item.kind === "planned_but_not_revealed" && item.severity === "warning"));
      assert.ok(view.review_items.some((item) => item.kind === "withheld_but_already_revealed" && item.severity === "error"));
      assert.ok(view.unresolved.some((item) => item.reason.includes("F999")));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
