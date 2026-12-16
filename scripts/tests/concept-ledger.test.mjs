import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";
import { tmpdir } from "node:os";

/**
 * 概念檔的三條帳本規則（作者已定）：
 *   1. 生成前要讀 rejected_items，所以否決的歷史必須留得住、查得到。
 *   2. accepted_items 只能追加；只有作者能編輯或撤回。
 * 這個工具只做追加：同一個 phase 不會出現兩次，被拒時檔案一個字都不動。
 */

const CLI = resolve("packages/knowledge/oh-story/skills/story-concept/scripts/concept.js");

const workspaces = [];
function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "concept-ledger-"));
  workspaces.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

function run(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
}

const read = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));

const ID = "707f398ec9d68a78";
/** 一個空的合法概念檔：三個清單都在，全空。 */
const emptyConcept = () => ({
  schema_version: 1,
  kind: "concept",
  id: ID,
  topic: "母權社會",
  name: "不成文法",
  accepted_items: [],
  current_proposal: [],
  rejected_items: [],
});

const phaseAt = (from, text, extra = {}) => ({
  active_from: from,
  active_until: "9999",
  effects: [{ text, awareness: "known", visibility: "secret" }],
  ...extra,
});
const PHASE_A = phaseAt("2029-04-17", "男性不得主持授印之儀。");
const PHASE_B = phaseAt("2029-05", "氏族議會可請求撤換主持者。");
const PHASE_REJECTED = phaseAt("2029-06", "由外部氏族仲裁此爭。", { reason: "與既有的氏族仲裁制重複" });

/** 概念檔加一個 phase 檔，回目錄與兩個檔名。 */
function book(concept = emptyConcept(), phases = {}) {
  const files = { "concept.json": JSON.stringify(concept, null, 2) + "\n" };
  for (const [name, phase] of Object.entries(phases)) files[name] = JSON.stringify(phase, null, 2) + "\n";
  return workspace(files);
}

const appendArgs = (phaseFile, to) => ["append", "--file", "concept.json", "--phase", phaseFile, "--to", to];

after(() => {
  for (const dir of workspaces) rmSync(dir, { recursive: true, force: true });
});

describe("concept ledger: append only", () => {
  it("appends to accepted_items and keeps the text result", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    const result = run(dir, appendArgs("phase-a.json", "accepted"));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^appended accepted \(1 total\)$/m);
    const document = read(dir, "concept.json");
    assert.deepEqual(document.accepted_items, [PHASE_A]);
    assert.deepEqual(document.current_proposal, []);
    assert.deepEqual(document.rejected_items, []);
  });

  it("appends to current_proposal for a candidate", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    const result = run(dir, appendArgs("phase-a.json", "candidate"));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^appended candidate \(1 total\)$/m);
    assert.deepEqual(read(dir, "concept.json").current_proposal, [PHASE_A]);
  });

  it("appends to rejected_items and keeps the reason", () => {
    const dir = book(emptyConcept(), { "phase-r.json": PHASE_REJECTED });
    const result = run(dir, appendArgs("phase-r.json", "rejected"));
    assert.equal(result.status, 0, result.stderr);
    const document = read(dir, "concept.json");
    assert.deepEqual(document.rejected_items, [PHASE_REJECTED]);
    assert.equal(document.rejected_items[0].reason, "與既有的氏族仲裁制重複");
  });

  it("keeps every entry already in the file and only adds one", () => {
    const started = {
      ...emptyConcept(),
      accepted_items: [PHASE_A],
      rejected_items: [PHASE_REJECTED],
    };
    const dir = book(started, { "phase-b.json": PHASE_B });
    const before = read(dir, "concept.json");
    const result = run(dir, appendArgs("phase-b.json", "accepted"));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /accepted \(2 total\)/);
    const after = read(dir, "concept.json");
    // 既有條目逐字不動：只有陣列尾端多了一筆。
    assert.deepEqual(after.accepted_items.slice(0, before.accepted_items.length), before.accepted_items);
    assert.deepEqual(after.accepted_items.at(-1), PHASE_B);
    assert.deepEqual(after.rejected_items, before.rejected_items);
    assert.deepEqual(after.current_proposal, []);
    // 其他欄位也沒被改寫。
    for (const key of ["schema_version", "kind", "id", "topic", "name"]) {
      assert.deepEqual(after[key], before[key], key);
    }
  });

  it("reports the counts of all three lists as JSON when asked", () => {
    const dir = book({ ...emptyConcept(), accepted_items: [PHASE_A] }, { "phase-b.json": PHASE_B });
    const result = run(dir, [...appendArgs("phase-b.json", "candidate"), "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      file: "concept.json",
      to: "candidate",
      list: "current_proposal",
      appended: 1,
      counts: { accepted: 1, candidate: 1, rejected: 0 },
    });
  });
});

describe("concept ledger: one phase, one place", () => {
  it("refuses a phase that is already in the same list and leaves the file alone", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    assert.equal(run(dir, appendArgs("phase-a.json", "accepted")).status, 0);
    const before = readFileSync(join(dir, "concept.json"), "utf8");
    const result = run(dir, appendArgs("phase-a.json", "accepted"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /accepted_items\[0\]/);
    assert.equal(readFileSync(join(dir, "concept.json"), "utf8"), before);
  });

  it("refuses to move an accepted phase into rejected: the author edits, the tool does not", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    assert.equal(run(dir, appendArgs("phase-a.json", "accepted")).status, 0);
    const before = readFileSync(join(dir, "concept.json"), "utf8");
    for (const to of ["rejected", "candidate"]) {
      const result = run(dir, appendArgs("phase-a.json", to));
      assert.equal(result.status, 1, to);
      assert.match(result.stderr, /accepted_items\[0\]/, to + " 要點名它在哪裡");
      assert.equal(readFileSync(join(dir, "concept.json"), "utf8"), before, to + " 被拒後檔案該一個字都不動");
    }
  });

  it("refuses the same phase written with its keys in another order", () => {
    const shuffled = {
      effects: PHASE_A.effects,
      active_until: PHASE_A.active_until,
      active_from: PHASE_A.active_from,
    };
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A, "phase-shuffled.json": shuffled });
    assert.equal(run(dir, appendArgs("phase-a.json", "accepted")).status, 0);
    const result = run(dir, appendArgs("phase-shuffled.json", "candidate"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /accepted_items\[0\]/);
  });

  it("treats a different time window or a different effect as a different phase", () => {
    const dir = book(
      { ...emptyConcept(), accepted_items: [PHASE_A] },
      { "phase-b.json": PHASE_B, "phase-other-effect.json": phaseAt("2029-04-17", "另一條效果。") },
    );
    assert.equal(run(dir, appendArgs("phase-b.json", "candidate")).status, 0);
    assert.equal(run(dir, appendArgs("phase-other-effect.json", "rejected")).status, 0);
    const document = read(dir, "concept.json");
    assert.equal(document.current_proposal.length, 1);
    assert.equal(document.rejected_items.length, 1);
  });
});

describe("concept ledger: what it refuses before writing", () => {
  it("refuses a phase the schema rejects and leaves the file alone", () => {
    // 9999 不能當開始，0000 不能當結束，effects 不能是空清單。
    for (const bad of [
      { active_from: "9999", active_until: "0000", effects: [] },
      { active_from: "2029-04-17", effects: [{ text: "沒有結束日。" }] },
      { active_from: "2029-04-17", active_until: "9999", effects: [] },
      { active_from: "2029/04/17", active_until: "9999", effects: [{ text: "日期寫成斜線。" }] },
    ]) {
      const dir = book(emptyConcept(), { "phase.json": bad });
      const before = readFileSync(join(dir, "concept.json"), "utf8");
      const result = run(dir, appendArgs("phase.json", "accepted"));
      assert.equal(result.status, 1, JSON.stringify(bad));
      assert.match(result.stderr, /phase 檔.*不符合 schema|Effect|effects|active_/s, JSON.stringify(bad));
      assert.equal(readFileSync(join(dir, "concept.json"), "utf8"), before, JSON.stringify(bad) + " 被拒後不該寫檔");
    }
  });

  it("refuses a concept file that is not a concept document", () => {
    const broken = { ...emptyConcept(), kind: "concept-but-wrong" };
    const dir = workspace({ "concept.json": JSON.stringify(broken, null, 2) + "\n", "phase-a.json": JSON.stringify(PHASE_A, null, 2) + "\n" });
    const result = run(dir, appendArgs("phase-a.json", "accepted"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /概念檔/);
  });

  it("refuses a missing concept file with exit 1", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    const result = run(dir, ["append", "--file", "nope.json", "--phase", "phase-a.json", "--to", "accepted"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /讀不到概念檔/);
  });

  it("uses exit 2 for usage errors and writes nothing", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    const before = readFileSync(join(dir, "concept.json"), "utf8");
    const cases = [
      ["unknown --to", appendArgs("phase-a.json", "final")],
      ["missing --file", ["append", "--phase", "phase-a.json", "--to", "accepted"]],
      ["missing --phase", ["append", "--file", "concept.json", "--to", "accepted"]],
      ["missing --to", ["append", "--file", "concept.json", "--phase", "phase-a.json"]],
      ["no subcommand", ["--file", "concept.json", "--phase", "phase-a.json", "--to", "accepted"]],
      ["unknown subcommand", ["remove", "--file", "concept.json", "--phase", "phase-a.json", "--to", "accepted"]],
      ["unknown flag", [...appendArgs("phase-a.json", "accepted"), "--remove-first"]],
    ];
    for (const [label, args] of cases) {
      const result = run(dir, args);
      assert.equal(result.status, 2, label + " 該是參數錯誤：" + result.stderr);
      assert.match(result.stderr, /用法：node concept\.js append/);
    }
    assert.equal(readFileSync(join(dir, "concept.json"), "utf8"), before);
  });
});

describe("concept ledger: the file it writes", () => {
  it("writes a parseable document with two-space indent and a trailing newline", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    assert.equal(run(dir, appendArgs("phase-a.json", "accepted")).status, 0);
    const text = readFileSync(join(dir, "concept.json"), "utf8");
    assert.ok(text.endsWith("\n"), "結尾要有換行");
    assert.ok(!text.endsWith("\n\n"), "結尾只有一個換行");
    assert.ok(text.includes('\n  "accepted_items": [\n    {\n'), "頂層縮排兩格、陣列元素四格");
    const document = JSON.parse(text);
    assert.deepEqual(document, { ...emptyConcept(), accepted_items: [PHASE_A] });
  });

  it("writes atomically: no temporary file is left behind", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    assert.equal(run(dir, appendArgs("phase-a.json", "accepted")).status, 0);
    const leftovers = readdirSync(dir).filter((name) => name !== "concept.json" && name !== "phase-a.json");
    assert.deepEqual(leftovers, []);
    assert.ok(existsSync(join(dir, "concept.json")));
  });

  it("creates the parent directory when the concept file path is nested", () => {
    const dir = book(emptyConcept(), { "phase-a.json": PHASE_A });
    const nested = run(dir, ["append", "--file", join("settings", "world", "concept.json"), "--phase", "phase-a.json", "--to", "accepted"]);
    assert.notEqual(nested.status, 0); // 那個路徑下沒有概念檔，不該憑空造一份。
    assert.equal(nested.status, 1);
  });
});

const VIEW_KEYS = ["subject", "outcome", "reason", "at", "content", "extra"];
const listArgs = (extra = []) => ["list", "--file", "concept.json", ...extra];
const filledConcept = () => ({
  ...emptyConcept(),
  accepted_items: [PHASE_A],
  current_proposal: [PHASE_B],
  rejected_items: [PHASE_REJECTED],
});
const subjectOf = (phase) => "concept:" + ID + "#" + phase.active_from + ".." + phase.active_until;

describe("concept ledger: list 讀成與 review.js 同一種 Decision", () => {
  it("--json 輸出三個清單每一筆的 Decision 視圖", () => {
    const dir = book(filledConcept());
    const bytes = readFileSync(join(dir, "concept.json"), "utf8");
    const result = run(dir, listArgs(["--json"]));
    assert.equal(result.status, 0, result.stderr);
    const views = JSON.parse(result.stdout);
    assert.deepEqual(views.map((view) => view.outcome), ["accepted", "pending", "rejected"]);
    for (const view of views) assert.deepEqual(Object.keys(view), VIEW_KEYS);
    assert.deepEqual(views[0], {
      subject: subjectOf(PHASE_A), outcome: "accepted", reason: null, at: null,
      content: PHASE_A.effects, extra: { active_from: PHASE_A.active_from, active_until: PHASE_A.active_until },
    });
    assert.deepEqual(views[1], {
      subject: subjectOf(PHASE_B), outcome: "pending", reason: null, at: null,
      content: PHASE_B.effects, extra: { active_from: PHASE_B.active_from, active_until: PHASE_B.active_until },
    });
    assert.deepEqual(views[2], {
      subject: subjectOf(PHASE_REJECTED), outcome: "rejected", reason: PHASE_REJECTED.reason, at: null,
      content: PHASE_REJECTED.effects, extra: { active_from: PHASE_REJECTED.active_from, active_until: PHASE_REJECTED.active_until },
    });
    // 概念檔沒有「作者點頭的時刻」這種資料，at 一律是 null，不編一個時間。
    assert.deepEqual(views.map((view) => view.at), [null, null, null]);
    // list 只讀：概念檔一個字都不動。
    assert.equal(readFileSync(join(dir, "concept.json"), "utf8"), bytes);
  });

  it("文字模式一行一筆：outcome subject reason，沒有理由用 - 佔位", () => {
    const result = run(book(filledConcept()), listArgs());
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trimEnd().split("\n"), [
      "accepted " + subjectOf(PHASE_A) + " -",
      "pending " + subjectOf(PHASE_B) + " -",
      "rejected " + subjectOf(PHASE_REJECTED) + " " + PHASE_REJECTED.reason,
    ]);
  });

  it("三個清單都是空的就是空陣列，不是錯誤", () => {
    const json = run(book(emptyConcept()), listArgs(["--json"]));
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), []);
    const text = run(book(emptyConcept()), listArgs());
    assert.equal(text.status, 0, text.stderr);
    assert.equal(text.stdout, "");
  });

  it("壞掉的 phase 點名它在檔案裡的位置", () => {
    const dir = book({ ...emptyConcept(), accepted_items: [{ effects: [{ text: "缺日期" }] }] });
    const result = run(dir, listArgs());
    assert.equal(result.status, 1);
    assert.match(result.stderr, /accepted_items\[0\]/);
    assert.match(result.stderr, /active_from/);
  });

  it("list 不接受 append 的旗標，也不接受未知子命令", () => {
    const dir = book(filledConcept());
    for (const extra of [["--phase", "phase-a.json"], ["--to", "accepted"]]) {
      const result = run(dir, listArgs(extra));
      assert.equal(result.status, 2, extra.join(" "));
      assert.match(result.stderr, /用法：node concept\.js append/);
    }
    assert.equal(run(dir, ["withdraw", "--file", "concept.json"]).status, 2);
  });
});
