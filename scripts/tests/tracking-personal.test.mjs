import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * tracking 的 personal 車道：tracking 是 tracking/personal 的唯一寫入者。
 *
 * 規則是 2026-12-24 的製作人裁定（方案 A）：
 *   - propose 把角色狀態變成該角色 Review 帳本的候選，不寫 tracking。
 *   - apply 只投影 Review 看過且未被否決、未被手改的片段。
 *   - adopt 是一次性遷移：把既有 personal 檔登記進 checkpoint manifest。
 *   - CK3 語意不在這裡驗：tracking 只驗結構與身分。
 */

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/x-tag.js"));
const REVIEW_JS = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");

const CHARACTER_ID = mintXTag("characters.id", "lin-qinghe");

function personState(overrides = {}) {
  return {
    schema_version: 1,
    character_id: CHARACTER_ID,
    character_slug: "lin-qinghe",
    name: "林清禾",
    health: 100,
    stress: 20,
    through_chapter: 1,
    history: [{ chapter: 1, event_slug: "e001", applied_effects: { stress: 5 }, note: "南下" }],
    ...overrides,
  };
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-personal-"));
  try {
    trackingCommit.initialize(book, trackingInitDocument());
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const personalFile = (book) => join(book, "tracking", "personal", `${CHARACTER_ID}.json`);

describe("tracking personal: tracking is the only writer", () => {
  it("propose writes no tracking and apply commits the person file and its manifest row", () => withBook((book) => {
    const before = readFileSync(join(book, "tracking", "_tracking-state.json"), "utf8");

    const proposal = trackingCommit.proposePersonal(book, { states: [personState()] });
    assert.equal(proposal.transaction_id, "p1-r0");
    assert.equal(proposal.fragments.length, 1);
    assert.equal(proposal.fragments[0].part, "personal");
    assert.equal(proposal.fragments[0].name, CHARACTER_ID);
    assert.equal(existsSync(personalFile(book)), false, "propose 不能寫 personal");
    assert.equal(readFileSync(join(book, "tracking", "_tracking-state.json"), "utf8"), before, "propose 不能動 checkpoint");

    trackingCommit.requireProjectablePersonalFragments(book, proposal.fragments);
    const applied = trackingCommit.applyPersonalFragments(book, proposal.fragments);
    assert.deepEqual(applied.committed, [CHARACTER_ID]);
    assert.ok(existsSync(personalFile(book)));
    const state = trackingCommit.loadState(book);
    assert.equal(state.personal[CHARACTER_ID].character_slug, "lin-qinghe");
    assert.equal(state.state_revision, 0, "personal 車道不推動主帳修訂");
    assert.ok(state.manifest.some((row) => row.path === `personal/${CHARACTER_ID}.json`));
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("refuses a second propose of the same transaction id and leaves the ledger unchanged", () => withBook((book) => {
    const first = trackingCommit.proposePersonal(book, { states: [personState()] });
    const ledgerFile = join(book, first.proposed[0].file);
    const before = readFileSync(ledgerFile, "utf8");
    assert.throws(() => trackingCommit.proposePersonal(book, { states: [personState()] }), /已經提過了/u);
    assert.equal(readFileSync(ledgerFile, "utf8"), before);
  }));

  it("apply refuses a rejected fragment and writes nothing", () => withBook((book) => {
    const proposal = trackingCommit.proposePersonal(book, { states: [personState()] });
    const ledgerFile = join(book, proposal.proposed[0].file);
    const run = spawnSync(process.execPath, [
      REVIEW_JS, "settle",
      "--review", ledgerFile,
      "--target", proposal.proposed[0].subject,
      "--decision", "reject",
      "--reason", "狀態不對",
      "--json",
    ], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.throws(() => trackingCommit.requireProjectablePersonalFragments(book, proposal.fragments), /已被否決/u);
    assert.equal(existsSync(personalFile(book)), false);
  }));

  it("apply refuses a hand-edited fragment", () => withBook((book) => {
    const proposal = trackingCommit.proposePersonal(book, { states: [personState()] });
    const edited = JSON.parse(JSON.stringify(proposal.fragments));
    edited[0].snapshot.stress = 99;
    assert.throws(() => trackingCommit.requireProjectablePersonalFragments(book, edited), /與帳本內容不同/u);
    assert.equal(existsSync(personalFile(book)), false);
  }));

  it("apply refuses fragments no ledger has seen", () => withBook((book) => {
    const fragment = { transaction_id: "p1-r0", part: "personal", name: CHARACTER_ID, snapshot: personState() };
    assert.throws(() => trackingCommit.requireProjectablePersonalFragments(book, [fragment]), /沒有 Review 帳本/u);
  }));

  it("adopt registers existing person files once and refuses to paper over drift", () => withBook((book) => {
    const dir = join(book, "tracking", "personal");
    mkdirSync(dir, { recursive: true });
    writeFileSync(personalFile(book), `${JSON.stringify(personState(), null, 2)}\n`, "utf8");
    const adopted = trackingCommit.adoptPersonalFiles(book);
    assert.deepEqual(adopted.adopted, [CHARACTER_ID]);
    assert.equal(trackingCommit.loadState(book).personal[CHARACTER_ID].name, "林清禾");
    trackingCommit.checkProject(book, { strict: true });

    // 第二次是 no-op。
    assert.deepEqual(trackingCommit.adoptPersonalFiles(book).adopted, []);

    // 檔案被改過：adopt 拒絕把它當成新版本。
    writeFileSync(personalFile(book), `${JSON.stringify(personState({ stress: 77 }), null, 2)}\n`, "utf8");
    assert.throws(() => trackingCommit.adoptPersonalFiles(book), /漂移/u);
  }));
});
