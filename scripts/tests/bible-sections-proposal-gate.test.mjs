import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { after, describe, it } from "node:test";

/**
 * `bible.js structure --apply` rewrites a canonical settings document, so a write
 * that changes its bytes needs an accepted proposal behind it, the same rule the
 * volume plan (volume-plan-gate.js) and the storyboard projection
 * (project_layers.js) follow. The gate is in bible-sections.js; these tests walk
 * story-proposal's formal proposal CLI, never a second ledger format.
 */

const require = createRequire(import.meta.url);
const BIBLE_SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const BIBLE_CLI = join(BIBLE_SCRIPTS, "bible.js");
const bible = require(join(BIBLE_SCRIPTS, "bible.js"));
const sections = require(join(BIBLE_SCRIPTS, "bible-sections.js"));
const { mintXTag } = require(join(BIBLE_SCRIPTS, "x-tag.js"));
const PROPOSAL_SCRIPT = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

function runScript(script, args, cwd) {
  return spawnSync(execPath, [script, ...args], { cwd, encoding: "utf8" });
}

const roots = [];
after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/**
 * A book with no decisions yet. macOS 的 tmpdir 是符號連結：解析真實路徑，
 * 提案 CLI 才把檔當成工作目錄內的檔案。
 */
function book() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "bible-gate-")));
  roots.push(root);
  return root;
}

function write(root, rel, text) {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

/** The old two-pass output: `md_body` still in the document, so `--apply` would change its bytes. */
function legacyText(name = "林晚") {
  return JSON.stringify({
    schema_version: 1,
    kind: "character",
    id: mintXTag("characters.id", name),
    md_body: "## 內在\n護短，害怕被看穿。\n",
    sections: {},
  }, null, 2) + "\n";
}

function legacyCharacter(root, name = "林晚") {
  return write(root, `settings/characters/${name}.json`, legacyText(name));
}

/** 走 story-proposal 的正式入口表態；不另造第二種帳本格式。 */
function decide(root, items, mode, node = "opening.settings") {
  const input = write(root, "proposal-input.json", JSON.stringify({ node, items }));
  const created = runScript(PROPOSAL_SCRIPT, ["create", "--book", root, "--input", input], root);
  if (created.status !== 0) throw new Error(`proposal create 失敗：${created.stderr}`);
  const id = created.stdout.trim().split("\n").pop();
  const cli = mode === "reject"
    ? ["reject", "--book", root, "--id", id, "--reason", "這版設定不要"]
    : ["accept", "--book", root, "--id", id, "--all"];
  const done = runScript(PROPOSAL_SCRIPT, cli, root);
  if (done.status !== 0) throw new Error(`proposal ${mode} 失敗：${done.stderr}`);
  return id;
}

const psycheItem = (name = "林晚", op = "replace") => ({
  item_id: "i1",
  target: `character:${name}`,
  section: "psyche",
  op,
  after: op === "delete" ? "" : { summary: "護短，害怕被看穿。" },
});

const structureRun = (root, target, extra = ["--apply"]) =>
  runScript(BIBLE_CLI, ["structure", "--book", ".", "--target", target, ...extra], root);

/** The Review ledger a settings document links to, by the one mint rule. */
function ledgerOf(root, kind, name) {
  return join(root, ".story", "reviews", kind, sections.mintLedgerId(kind, mintXTag(`${kind}s.id`, name)) + ".json");
}

describe("settings structure proposal gate", () => {
  it("(a) no accepted proposal: the run is refused and nothing on disk changes", () => {
    const root = book();
    const file = legacyCharacter(root);
    const before = readFileSync(file, "utf8");
    const run = structureRun(root, "character:林晚");
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：character:林晚/u);
    assert.match(run.stderr, /proposal\.js create/u);
    assert.match(run.stderr, /proposal\.js accept/u);
    assert.equal(readFileSync(file, "utf8"), before, "setting file untouched");
    assert.equal(existsSync(join(root, ".story", "reviews")), false, "no Review ledger written");
    assert.throws(
      () => bible.structureSettings(root, { targets: ["character:林晚"], apply: true }),
      (error) => error instanceof bible.BibleError && /重跑原本的 structure --apply/u.test(error.message),
    );
    assert.equal(readFileSync(file, "utf8"), before);
  });

  it("(b) an accepted writing proposal opens the gate and the write lands", () => {
    const root = book();
    const file = legacyCharacter(root);
    decide(root, [psycheItem()]);
    // accept 把文件重寫成投影結果；這裡要驗的是門，所以把仍是兩段式的舊檔放回原位。
    write(root, "settings/characters/林晚.json", legacyText());
    const run = structureRun(root, "character:林晚");
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^structured {2}character:林晚 {2}settings\/characters\/林晚\.json$/mu);
    const document = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(document.md_body, undefined);
    assert.deepEqual(document.sections.psyche, { summary: "護短，害怕被看穿。" });
    assert.match(document.sections.review_id, /^review:[0-9a-f]{16}$/u);
  });

  it("(c) a rejected proposal does not open the gate", () => {
    const root = book();
    const file = legacyCharacter(root);
    const before = readFileSync(file, "utf8");
    decide(root, [psycheItem()], "reject");
    const run = structureRun(root, "character:林晚");
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：character:林晚/u);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(join(root, ".story", "reviews")), false);
  });

  it("(c) an accepted delete op does not open the gate", () => {
    const root = book();
    const file = legacyCharacter(root);
    const before = readFileSync(file, "utf8");
    decide(root, [psycheItem("林晚", "delete")]);
    write(root, "settings/characters/林晚.json", before); // accept 刪掉了目標，放回原樣再問門
    assert.deepEqual(sections.missingProposalTargets(root, ["character:林晚"]), ["character:林晚"]);
    const run = structureRun(root, "character:林晚");
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：character:林晚/u);
    assert.equal(readFileSync(file, "utf8"), before);
  });

  it("(d) a dry run needs no decision and writes nothing", () => {
    const root = book();
    const file = legacyCharacter(root);
    const before = readFileSync(file, "utf8");
    const run = structureRun(root, "character:林晚", []);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^structured {2}character:林晚/mu);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(join(root, ".story", "reviews")), false);
    assert.deepEqual(
      bible.structureSettings(root, { targets: ["character:林晚"] }).map((row) => row.action),
      ["structured"],
    );
  });

  it("one target's decision does not cover another, and a covered run still writes nothing", () => {
    const root = book();
    legacyCharacter(root, "林晚");
    const other = legacyCharacter(root, "江晨");
    const otherBefore = readFileSync(other, "utf8");
    decide(root, [psycheItem("林晚")]);
    write(root, "settings/characters/林晚.json", legacyText("林晚"));
    const run = structureRun(root, "character:江晨");
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：character:江晨/u);
    assert.equal(readFileSync(other, "utf8"), otherBefore);
  });

  it("one uncovered target refuses the whole run, covered files included", () => {
    const root = book();
    const covered = legacyCharacter(root, "林晚");
    const other = legacyCharacter(root, "江晨");
    decide(root, [psycheItem("林晚")]);
    write(root, "settings/characters/林晚.json", legacyText("林晚"));
    const coveredBefore = readFileSync(covered, "utf8");
    const otherBefore = readFileSync(other, "utf8");
    // accept 留下的帳本是那份決定的紀錄，不是這次運用的產物：拒絕時它也不動。
    const ledgerPath = ledgerOf(root, "character", "林晚");
    const ledgerBefore = readFileSync(ledgerPath, "utf8");
    assert.throws(
      () => bible.structureSettings(root, { targets: ["character:林晚", "character:江晨"], apply: true }),
      (error) => /缺少已接受的提案：character:江晨/u.test(error.message),
    );
    assert.equal(readFileSync(covered, "utf8"), coveredBefore);
    assert.equal(readFileSync(other, "utf8"), otherBefore);
    assert.equal(readFileSync(ledgerPath, "utf8"), ledgerBefore);
  });

  it("an identical rewrite needs no decision: the gate only guards byte changes", () => {
    const root = book();
    const file = legacyCharacter(root);
    decide(root, [psycheItem()]);
    write(root, "settings/characters/林晚.json", legacyText());
    assert.equal(structureRun(root, "character:林晚").status, 0);
    const written = readFileSync(file, "utf8");
    rmSync(join(root, ".story"), { recursive: true, force: true }); // no decision left on disk
    const again = structureRun(root, "character:林晚");
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /^unchanged {2}character:林晚/mu);
    assert.equal(readFileSync(file, "utf8"), written);
  });
});

describe("settings proposal gate match rule", () => {
  it("covers the target only when the canonical strings, the status and a writing op agree", () => {
    const root = book();
    legacyCharacter(root);
    assert.deepEqual(sections.missingProposalTargets(root, ["character:林晚"]), ["character:林晚"]);
    decide(root, [psycheItem()]);
    assert.deepEqual(sections.missingProposalTargets(root, ["character:林晚"]), []);
    assert.deepEqual([...sections.acceptedWriteTargets(root)], ["character:林晚"]);
    // 一個決定不擴及別的 target，也不擴及別的 kind。
    assert.deepEqual(sections.missingProposalTargets(root, ["character:江晨", "premise"]), ["character:江晨", "premise"]);
    // 不是邏輯 target 的字串（路徑寫法）永遠算缺少。
    assert.deepEqual(
      sections.missingProposalTargets(root, ["settings/characters/林晚.json"]),
      ["settings/characters/林晚.json"],
    );
  });
});
