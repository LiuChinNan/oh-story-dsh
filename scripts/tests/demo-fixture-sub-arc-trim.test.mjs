import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The arc-trim subfeature on a complete small book: chapters 9-13 of 蟻后的前夜
 * with every layer present and sound. What this guards is the trim itself (the
 * three outline layers keep naming the same chapters), the soundness of the whole
 * book under the repo's own checkers, and the documented entropy counts.
 */
import { ADDED_EVENTS, ADDED_PROMISES, assertBaseBook, refs, RANGE, readJson, validateIn, schemas } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-arc-trim");
const require = createRequire(import.meta.url);
const BOOK_LINT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js");
const projectionChecker = require(resolve(
  "packages/knowledge/oh-story/skills/story-long-write/scripts/check-storyboard-projection.js"
));
const layoutLib = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/layout.js"));

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-arc-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function lintReport(book) {
  const run = spawnSync(process.execPath, [BOOK_LINT, "--project", resolve(book), "--strict", "--json"], { encoding: "utf8" });
  assert.equal(run.status, 0, `book_lint 不該以非零結束：${run.stderr}`);
  return JSON.parse(run.stdout);
}

describe("arc trim fixture: a complete small book over chapters 9-13", () => {
  it("is a sound base book: prose, outline, settings, review ledgers and the ledger", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("keeps the 正本 valid against the narrative module's Beat, without re-minting ids", () => {
    const sequence = readJson(FIXTURE, "outline/sequence-001.json");
    assert.equal(sequence.id, "seq-001", "截取不重鑄 id");
    assert.equal(sequence.plot_event_ref, "plot-event:E001");
    const beatDef = refs["oh-story/module/narrative/v1"].$defs.Beat;
    sequence.beats.forEach((beat, index) => {
      assert.deepEqual(validateIn(refs["oh-story/module/narrative/v1"], beatDef, beat), [], `beats[${index}]`);
    });
    const parents = sequence.beats.filter((beat) => !beat.parent_id);
    parents.forEach((beat, index) => {
      assert.equal(beat.serial_id, `beat-${String(RANGE[index]).padStart(2, "0")}`);
    });
    const children = sequence.beats.filter((beat) => beat.parent_id);
    assert.equal(children.length, parents.length * 9, "每章一母九子，五章共五十個 beat");
    for (const child of children) {
      assert.ok(parents.some((parent) => parent.serial_id === child.parent_id), `${child.serial_id} 的母 beat 必須存在`);
    }
    const cutDef = schemas.chapterCuts.$defs.ChapterCut;
    readJson(FIXTURE, "outline/chapter-cuts.json").cuts.forEach((row, index) => {
      assert.deepEqual(validateIn(schemas.chapterCuts, cutDef, row), [], `cuts[${index}]`);
      assert.equal(row.cut_slug, `cut-${String(RANGE[index]).padStart(3, "0")}`);
    });
  });

  it("lints as a book whose only gaps are the chapters the trim removed", () => {
    const report = lintReport(FIXTURE);
    assert.equal(report.summary.errors, 0);
    const n008 = report.findings.find((row) => row.rule === "N008");
    assert.ok(n008, "斷號提醒必須存在");
    assert.deepEqual(
      n008.evidence.missing,
      Array.from({ length: 8 }, (_, index) => index + 1),
      "斷號清單要正好等於弧外被裁掉的章號：9→13 沒有斷點"
    );
    assert.equal(report.findings.filter((row) => row.rule === "X003").length, 13 - RANGE.length, "第 1-8 章有記錄無正文，這是超集的代價");
    const dir = copyFixture();
    rmSync(join(dir, "chapters/第011章_站前便利商店.md"));
    const hole = lintReport(dir).findings.find((row) => row.rule === "N008");
    assert.ok(hole.evidence.missing.includes(11), "弧內再挖一個洞必須被回報");
  });

  it("keeps the projection checker silent for the range, and strict once a scene stamps a missing 分鏡", () => {
    const layout = layoutLib.resolveBookLayout(FIXTURE);
    for (const chapter of RANGE) {
      const report = projectionChecker.check(layout, chapter);
      assert.equal(report.ok, true, `第${chapter}章`);
      assert.equal(report.stamp, null);
    }
    const dir = copyFixture();
    const sequence = readJson(dir, "outline/sequence-001.json");
    sequence.scenes[2].storyboard = { storyboard_slug: "ch11-board", revision: 1 };
    writeFileSync(join(dir, "outline/sequence-001.json"), `${JSON.stringify(sequence, null, 2)}\n`);
    const report = projectionChecker.check(layoutLib.resolveBookLayout(dir), 11);
    assert.equal(report.ok, false, "切點表沒有帶著同一個分鏡印章時必須報錯");
    assert.ok(report.errors.length > 0);
  });

  it("carries the added entropy arc in the ledger, and the settings for its entities", () => {
    // the entropy expansion is asserted exactly in the base guard; here it must
    // also survive being read back through the outline-adjacent layers.
    assertBaseBook(FIXTURE, BOOK);
    assert.ok(ADDED_EVENTS.E023 && ADDED_PROMISES.F019);
    const world = readJson(FIXTURE, "settings/world/都市伝説.json");
    assert.ok(world.sections.laws.length >= 1);
    const card = readJson(FIXTURE, "settings/characters/kirisaki-minatsu.json");
    assert.equal(card.sections.identity.age >= 18, true);
  });
});
