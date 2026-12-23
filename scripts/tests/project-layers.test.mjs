import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * 分層投影：storyboard 場 → Sequence.Scene（present_ids、戳記）→ ChapterCut（cast、戳記）。
 * 每層只搬來源已有的事實；章級 cast 是各場 present_ids 的聯集，戳記不一致要報錯而不是猜。
 * --write 走提案門：沒有已接受、且會寫該 target 的提案，就只試算不落盤。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const PROJECT = require(resolve(SCRIPTS, "project_layers.js"));
const PROPOSAL = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const sharedDir = resolve("packages/knowledge/oh-story/shared/references/data");
const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const load = (dir, name) => JSON.parse(readFileSync(resolve(dir, name), "utf8"));

const sequenceSchema = load(dataDir, "sequence.schema.json");
const cutsSchema = load(sharedDir, "chapter-cuts.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(sharedDir), "oh-story/sequence/v1": sequenceSchema };

const A = "character:aya";
const B = "character:yuma";
const C = "character:misaki";

const board = (over = {}) => ({
  schema_version: 1,
  kind: "storyboard",
  id: "ch1-board",
  chapter: 1,
  title: "雨夜",
  volume_segment: "L1-01 第一段劇情",
  goal: "兩個人在走廊相遇",
  word_target: 2000,
  revision: 2,
  scenes: [
    { id: "s1", name: "走廊", place_slug: "school-corridor", present_ids: [A, B], viewpoint_id: A, purpose: "距離靠近", shots: [{ order: 1 }] },
    { id: "s2", name: "儲藏室", place_slug: "storage", present_ids: [B, C], viewpoint_id: B, purpose: "藏起東西", shots: [{ order: 1 }] },
  ],
  edit: { scene_links: "單場到底", ends_at: "她關上門" },
  ...over,
});

const sequence = (scenes) => ({
  schema_version: 1,
  kind: "sequence",
  id: "seq-001",
  plot_event_ref: "plot-event:E001",
  parts: [{ label: "走廊", summary: "相遇" }],
  scenes,
  chapter_budget: 1,
  word_budget: 2000,
});
const scene = (over = {}) => ({ id: "v1-s1", chapter: 1, order: 1, summary: "相遇", scene_id: "s1", ...over });
const cuts = (rows) => ({ schema_version: 1, kind: "chapter-cuts", revision: 0, cuts: rows });
const cut = (over = {}) => ({ cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "draft", ...over });

describe("projectSequence", () => {
  it("copies present_ids and the stamp from the matching storyboard scene", () => {
    const result = PROJECT.projectSequence(sequence([scene(), scene({ id: "v1-s2", order: 2, scene_id: "s2" })]), board());
    assert.deepEqual(result.sequence.scenes[0].present_ids, [A, B]);
    assert.deepEqual(result.sequence.scenes[1].present_ids, [B, C]);
    assert.deepEqual(result.sequence.scenes[0].storyboard, { storyboard_slug: "ch1-board", revision: 2 });
    assert.deepEqual(result.missing, []);
  });

  it("leaves a scene without a storyboard source untouched and reports it", () => {
    const result = PROJECT.projectSequence(sequence([scene({ scene_id: "s9" })]), board());
    assert.deepEqual(result.missing, ["s9"]);
    assert.equal(result.sequence.scenes[0].present_ids, undefined);
    assert.equal(result.sequence.scenes[0].storyboard, undefined);
  });
});

describe("projectCuts", () => {
  const projected = () => PROJECT.projectSequence(sequence([
    scene(),
    scene({ id: "v1-s2", order: 2, scene_id: "s2" }),
    scene({ id: "v2-s1", chapter: 2, order: 1, scene_id: "s1" }),
  ]), board()).sequence;

  it("unions present_ids in scene order and de-duplicates", () => {
    const result = PROJECT.projectCuts(cuts([cut(), cut({ cut_slug: "cut-002", chapter: 2 })]), projected());
    assert.deepEqual(result.cuts.cuts[0].cast, [A, B, C]);
    assert.deepEqual(result.cuts.cuts[1].cast, [A, B]);
    assert.deepEqual(result.cuts.cuts[0].storyboard, { storyboard_slug: "ch1-board", revision: 2 });
    assert.deepEqual(result.errors, []);
  });

  it("refuses to write a stamp when the chapter's scenes disagree", () => {
    const source = projected();
    source.scenes[1].storyboard = { storyboard_slug: "ch1-board", revision: 3 };
    const result = PROJECT.projectCuts(cuts([cut()]), source);
    assert.equal(result.cuts.cuts[0].storyboard, undefined);
    assert.match(result.errors.join("\n"), /戳記不一致/u);
  });

  it("reports a cut whose chapter has no Sequence scene", () => {
    const result = PROJECT.projectCuts(cuts([cut({ chapter: 9 })]), projected());
    assert.match(result.errors.join("\n"), /第 9 章沒有 Sequence\.Scene/u);
    assert.equal(result.cuts.cuts[0].cast, undefined);
  });
});

describe("projectLayers", () => {
  const input = () => ({
    board: board(),
    sequence: sequence([scene(), scene({ id: "v1-s2", order: 2, scene_id: "s2" })]),
    cuts: cuts([cut()]),
  });

  it("projects both layers and validates against both schemas", () => {
    const result = PROJECT.projectLayers(input());
    assert.deepEqual(result.errors, []);
    assert.deepEqual(jsonSchema.validate(sequenceSchema, result.sequence, sequenceSchema, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(cutsSchema, result.cuts, cutsSchema, "$", refs), []);
    assert.deepEqual(result.cuts.cuts[0].cast, [A, B, C]);
  });

  it("is idempotent: projecting the result again changes nothing", () => {
    const once = PROJECT.projectLayers(input());
    const twice = PROJECT.projectLayers({ board: board(), sequence: once.sequence, cuts: once.cuts });
    assert.deepEqual(twice.sequence, once.sequence);
    assert.deepEqual(twice.cuts, once.cuts);
    assert.deepEqual(twice.errors, []);
  });

  it("carries a missing storyboard scene into errors without clearing the roster", () => {
    const result = PROJECT.projectLayers({
      board: board(),
      sequence: sequence([scene({ scene_id: "s9", present_ids: [A] })]),
      cuts: cuts([cut()]),
    });
    assert.match(result.errors.join("\n"), /s9/u);
    assert.deepEqual(result.sequence.scenes[0].present_ids, [A]);
  });
});

describe("proposal gate for --write", () => {
  const input = () => ({
    board: board(),
    sequence: sequence([scene(), scene({ id: "v1-s2", order: 2, scene_id: "s2" })]),
    cuts: cuts([cut()]),
  });

  const roots = [];
  after(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function book() {
    const root = mkdtempSync(join(tmpdir(), "project-layers-gate-"));
    roots.push(root);
    mkdirSync(join(root, "outline"), { recursive: true });
    return root;
  }

  const writeInput = (root, over = {}) => {
    const file = join(root, "input.json");
    writeFileSync(file, JSON.stringify({
      ...input(),
      sequence_path: join(root, "outline", "sequence-001.json"),
      cuts_path: join(root, "outline", "chapter-cuts.json"),
      book: root,
      ...over,
    }));
    return file;
  };

  const runCli = (file, args = ["--input", file, "--write"]) =>
    spawnSync(process.execPath, [resolve(SCRIPTS, "project_layers.js"), ...args], { encoding: "utf8" });

  const seed = (root) => {
    const projected = PROJECT.projectLayers(input());
    writeFileSync(join(root, "outline", "sequence-001.json"), JSON.stringify(projected.sequence, null, 2) + "\n");
    writeFileSync(join(root, "outline", "chapter-cuts.json"), JSON.stringify(projected.cuts, null, 2) + "\n");
  };

  /** 走 story-proposal 的正式入口建立提案；不另造第二種帳本格式。 */
  const decide = (root, items, mode) => {
    const file = join(root, "proposal-input.json");
    writeFileSync(file, JSON.stringify({ node: "volume.chapter-outlines", items }));
    const created = spawnSync(process.execPath, [PROPOSAL, "create", "--book", root, "--input", file], { encoding: "utf8" });
    if (created.status !== 0) throw new Error(`proposal create 失敗：${created.stderr}`);
    const id = created.stdout.trim().split("\n").pop();
    const cli = mode === "reject"
      ? [PROPOSAL, "reject", "--book", root, "--id", id, "--reason", "先不落盤"]
      : [PROPOSAL, "accept", "--book", root, "--id", id, "--all"];
    const done = spawnSync(process.execPath, cli, { encoding: "utf8" });
    if (done.status !== 0) throw new Error(`proposal ${mode} 失敗：${done.stderr}`);
    return id;
  };
  const replaceItems = (targets) => targets.map((target, index) => ({
    item_id: `i${index + 1}`, target, op: "replace", after: { note: "投影落盤" },
  }));

  it("maps output files to their logical targets, ids normalised like targets.js", () => {
    assert.deepEqual(PROJECT.targetOfOutputFile("outline/sequence-007.json"), { kind: "sequence", id: "7" });
    assert.deepEqual(PROJECT.targetOfOutputFile("outline/chapter-cuts.json"), { kind: "chapter-cuts", id: null });
    assert.equal(PROJECT.targetOfOutputFile("outline/seq-custom.json"), null);
  });

  it("(a) --write without an accepted proposal: exit 1, dry-run printed, files byte-identical", () => {
    const root = book();
    seed(root);
    const before = ["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8"));
    const run = runCli(writeInput(root));
    assert.equal(run.status, 1);
    const printed = JSON.parse(run.stdout); // 試算結果照樣輸出
    assert.deepEqual(printed.cuts.cuts[0].cast, [A, B, C]);
    assert.match(run.stderr, /缺少已接受的提案：sequence:1、chapter-cuts/u);
    assert.match(run.stderr, /proposal\.js accept/u);
    assert.match(run.stderr, /重跑 --write/u);
    assert.deepEqual(["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8")), before);
  });

  it("(b) --write with accepted proposals for both targets writes", () => {
    const root = book();
    seed(root);
    // 提案用 sequence:001 的寫法；帳本會正規化成 sequence:1，門也照樣認得。
    decide(root, replaceItems(["sequence:001", "chapter-cuts"]), "accept");
    const run = runCli(writeInput(root));
    assert.equal(run.status, 0, run.stderr);
    const written = JSON.parse(readFileSync(join(root, "outline", "sequence-001.json"), "utf8"));
    assert.deepEqual(written.scenes[0].present_ids, [A, B]);
    assert.deepEqual(JSON.parse(readFileSync(join(root, "outline", "chapter-cuts.json"), "utf8")).cuts[0].cast, [A, B, C]);
  });

  it("a rejected proposal or a non-writing op does not open the gate", () => {
    const rejected = book();
    seed(rejected);
    decide(rejected, replaceItems(["sequence:1", "chapter-cuts"]), "reject");
    assert.deepEqual(PROJECT.missingProposalTargets(rejected, [
      join(rejected, "outline", "sequence-001.json"),
      join(rejected, "outline", "chapter-cuts.json"),
    ]), ["sequence:1", "chapter-cuts"]);

    const deleted = book();
    seed(deleted);
    decide(deleted, [{ item_id: "i1", target: "sequence:1", op: "delete", after: "" },
      { item_id: "i2", target: "chapter-cuts", op: "delete", after: "" }], "accept");
    assert.deepEqual(PROJECT.missingProposalTargets(deleted, [
      join(deleted, "outline", "sequence-001.json"),
      join(deleted, "outline", "chapter-cuts.json"),
    ]), ["sequence:1", "chapter-cuts"]);
  });

  it("--write without a book root is a usage error, not a silent write", () => {
    const root = book();
    seed(root);
    const file = join(root, "input.json");
    writeFileSync(file, JSON.stringify({
      ...input(),
      sequence_path: join(root, "outline", "sequence-001.json"),
      cuts_path: join(root, "outline", "chapter-cuts.json"),
    }));
    const run = runCli(file);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /book/u);
  });
});
