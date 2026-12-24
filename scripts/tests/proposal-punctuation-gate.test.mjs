import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * 正文候選的標點守門：形成時正規化、apply 前唯讀擋下手改。
 *
 * 規則是 2026-12-24 的製作人裁定：薄克隆共用核心，候選等於最終正文，
 * Review 仍是唯一權威；apply 不改寫候選，只拒絕未正規化的候選。
 */

const require = createRequire(import.meta.url);
const proposal = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));
const ledger = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal-ledger.js"));
const core = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/normalize-punctuation-core.js"));

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "proposal-punctuation-"));
  const fs = require("node:fs");
  fs.mkdirSync(join(book, "chapters"), { recursive: true });
  writeFileSync(join(book, "chapters", "第001章_開場.md"), "本來就乾淨的正文。\n", "utf8");
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function createChapterProposal(book, after) {
  return proposal.createProposal(book, {
    node: "volume.chapter.write",
    items: [{ item_id: "i1", target: "chapter:1", op: "create", after }],
  });
}

describe("正文候選的標點守門", () => {
  it("形成時正規化：候選 after 等於正規化後的正文", () => withBook((book) => {
    const raw = "他愣了一下……然後走開，話說到一半---就停了。\n";
    const result = core.normalizeDocument(raw, "keep", []);
    assert.ok(result.findings.length > 0, "輸入要有待正規化的標點");
    const record = createChapterProposal(book, raw);
    assert.equal(record.items[0].after, result.output);
  }));

  it("apply 前唯讀擋下手改過的未正規化候選，不寫任何檔", () => withBook((book) => {
    const record = createChapterProposal(book, "乾淨的正文。\n");
    const file = join(book, ".story", "proposals", "pending", `${record.id}.json`);
    const stored = JSON.parse(readFileSync(file, "utf8"));
    stored.items[0].after = "手改的……不對---正文。\n";
    writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`, "utf8");

    assert.throws(() => proposal.acceptProposal(book, record.id, { all: true }), /正文候選未正規化/u);
    assert.equal(ledger.listProposalFiles(book, "accepted").length, 0);
    assert.equal(readFileSync(join(book, "chapters", "第001章_開場.md"), "utf8"), "本來就乾淨的正文。\n");
  }));
});
