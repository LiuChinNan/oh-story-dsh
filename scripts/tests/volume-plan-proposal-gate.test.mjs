import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { after, describe, it } from "node:test";

/**
 * The volume plan (卷綱的 12 格事件表) is a canonical outline artifact, so a
 * write that changes its bytes needs an accepted proposal behind it. The gate
 * reuses story-proposal's own ledger (see volume-plan-gate.js); these tests walk
 * the formal proposal CLI, never a second ledger format.
 */

const require = createRequire(import.meta.url);
const LONG_WRITE = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const GATE = require(join(LONG_WRITE, "volume-plan-gate.js"));
const SIM_SCRIPT = join(LONG_WRITE, "story-sim.js");
const PROPOSAL_SCRIPT = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");
const GATE_SCRIPT = join(LONG_WRITE, "volume-plan-gate.js");

function runScript(script, args, cwd) {
  return spawnSync(execPath, [script, ...args], { cwd, encoding: "utf8" });
}

const roots = [];
after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/**
 * A book whose outline folder exists, so the plan file belongs to a book.
 * macOS 的 tmpdir 是符號連結：解析真實路徑，plan 檔才落在 CLI 認可的工作目錄內。
 */
function book() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "volume-plan-gate-")));
  roots.push(root);
  mkdirSync(join(root, "outline"), { recursive: true });
  return root;
}

const planFile = (root, name = "volume-01.events.json") => join(root, "outline", name);

/** Write a plan through an ungated scratch name, then hand it to the book as its volume plan. */
function seedPlan(root, name) {
  const scratch = join(root, "scratch-plan.json");
  const init = runScript(SIM_SCRIPT, ["plan", "init", "--out", scratch, "--seed", "5"], root);
  assert.equal(init.status, 0, init.stderr);
  cpSync(scratch, planFile(root, name));
  rmSync(scratch);
  return readFileSync(planFile(root, name), "utf8");
}

/** 走 story-proposal 的正式入口建立提案；不另造第二種帳本格式。 */
function decide(root, items, mode, node = "volume.next") {
  const file = join(root, "proposal-input.json");
  writeFileSync(file, JSON.stringify({ node, items }));
  const created = runScript(PROPOSAL_SCRIPT, ["create", "--book", root, "--input", file], root);
  if (created.status !== 0) throw new Error(`proposal create 失敗：${created.stderr}`);
  const id = created.stdout.trim().split("\n").pop();
  const cli = mode === "reject"
    ? ["reject", "--book", root, "--id", id, "--reason", "這版排法不要"]
    : ["accept", "--book", root, "--id", id, "--all"];
  const done = runScript(PROPOSAL_SCRIPT, cli, root);
  if (done.status !== 0) throw new Error(`proposal ${mode} 失敗：${done.stderr}`);
  return id;
}

const itemsFor = (targets, op = "replace") => targets.map((target, index) => ({
  item_id: `i${index + 1}`, target, op, after: { note: "按提案排定這一格" },
}));

// The edit that only the gate can stop: slot 1 gets a fixed calendar event.
const editArgs = (file) => ["plan", "edit", "--file", file, "--slot", "1", "--event", "cal-school-festival"];

describe("volume plan target identity", () => {
  it("normalises the recommended name to volume-plan:{N}, digits and all", () => {
    assert.deepEqual(GATE.targetOfPlanFile("outline/volume-01.events.json"), { kind: "volume-plan", id: "1" });
    assert.deepEqual(GATE.targetOfPlanFile("/book/outline/volume-001.events.json"), { kind: "volume-plan", id: "1" });
    assert.deepEqual(GATE.targetOfPlanFile("outline/volume-12.events.json"), { kind: "volume-plan", id: "12" });
  });

  it("leaves an author-named working plan ungated", () => {
    assert.equal(GATE.targetOfPlanFile("outline/plan.json"), null);
    assert.equal(GATE.targetOfPlanFile("outline/volume-01.json"), null);
    assert.equal(GATE.targetOfPlanFile("outline/volume-0.events.json"), null);
  });
});

describe("volume plan proposal gate", () => {
  it("(a) no accepted proposal: exit non-zero, the plan file stays byte-identical", () => {
    const root = book();
    const before = seedPlan(root);
    const run = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：volume-plan:1/u);
    assert.match(run.stderr, /proposal\.js create/u);
    assert.match(run.stderr, /proposal\.js accept/u);
    assert.equal(readFileSync(planFile(root), "utf8"), before);
  });

  it("(a) a new canonical plan file is refused and never created", () => {
    const root = book();
    const run = runScript(SIM_SCRIPT, ["plan", "init", "--out", "outline/volume-02.events.json", "--seed", "5"], root);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：volume-plan:2/u);
    assert.equal(existsSync(planFile(root, "volume-02.events.json")), false);
  });

  it("(b) an accepted proposal opens the gate and the write lands", () => {
    const root = book();
    seedPlan(root);
    decide(root, itemsFor(["volume-plan:01"]), "accept"); // id normalises like targets.js
    const run = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.equal(run.status, 0, run.stderr);
    const plan = JSON.parse(readFileSync(planFile(root), "utf8"));
    assert.equal(plan.slots[0].event_slug, "cal-school-festival");
  });

  it("a decision for one volume does not open the gate for another", () => {
    const root = book();
    seedPlan(root, "volume-01.events.json");
    seedPlan(root, "volume-02.events.json");
    decide(root, itemsFor(["volume-plan:1"]), "accept");
    const run = runScript(SIM_SCRIPT, editArgs("outline/volume-02.events.json"), root);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /volume-plan:2/u);
  });

  it("(c) a rejected proposal does not open the gate", () => {
    const root = book();
    const before = seedPlan(root);
    decide(root, itemsFor(["volume-plan:1"]), "reject");
    const run = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：volume-plan:1/u);
    assert.equal(readFileSync(planFile(root), "utf8"), before);
  });

  it("(c) an accepted delete op does not open the gate", () => {
    const root = book();
    const before = seedPlan(root);
    decide(root, itemsFor(["volume-plan:1"], "delete"), "accept");
    const run = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.notEqual(run.status, 0);
    assert.equal(readFileSync(planFile(root), "utf8"), before);
    assert.equal(GATE.hasAcceptedProposal(root, { kind: "volume-plan", id: "1" }), false);
  });

  it("an identical rewrite is not gated and writes nothing", () => {
    const root = book();
    seedPlan(root);
    decide(root, itemsFor(["volume-plan:1"]), "accept");
    const first = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.equal(first.status, 0, first.stderr);
    const written = readFileSync(planFile(root), "utf8");
    rmSync(join(root, ".story"), { recursive: true, force: true }); // no decision left on disk
    const again = runScript(SIM_SCRIPT, editArgs("outline/volume-01.events.json"), root);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(planFile(root), "utf8"), written);
  });

  it("a plan the author named is not a canonical artifact and stays writable", () => {
    const root = book();
    const file = join(root, "outline", "my-workflow-plan.json");
    const init = runScript(SIM_SCRIPT, ["plan", "init", "--out", "outline/my-workflow-plan.json", "--seed", "5"], root);
    assert.equal(init.status, 0, init.stderr);
    assert.ok(existsSync(file));
    const run = runScript(SIM_SCRIPT, ["plan", "edit", "--file", "outline/my-workflow-plan.json", "--slot", "1", "--event", "cal-school-festival"], root);
    assert.equal(run.status, 0, run.stderr);
  });

  it("plan apply stops before it touches people or trigger logs", () => {
    const root = book();
    const before = seedPlan(root);
    const run = runScript(SIM_SCRIPT, ["plan", "apply", "--file", "outline/volume-01.events.json", "--states", "tracking/personal"], root);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /缺少已接受的提案：volume-plan:1/u);
    assert.equal(readFileSync(planFile(root), "utf8"), before);
    assert.equal(existsSync(join(root, "tracking")), false);
  });
});

describe("volume plan gate CLI", () => {
  it("reports the refusal and the accepted state", () => {
    const root = book();
    seedPlan(root);
    const closed = runScript(GATE_SCRIPT, ["--file", "outline/volume-01.events.json"], root);
    assert.equal(closed.status, 1);
    assert.match(closed.stderr, /proposal\.js accept/u);
    decide(root, itemsFor(["volume-plan:1"]), "accept");
    assert.equal(runScript(GATE_SCRIPT, ["--file", "outline/volume-01.events.json"], root).status, 0);
  });
});
