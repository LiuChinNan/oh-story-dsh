import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const SCRIPT = join(scripts, "artifact_migrate.js");

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "artifact-migrate-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

describe("artifact migrate orchestration", () => {
  it("runs selected steps in order in dry-run mode", () => withBook((book) => {
    const migrate = require(SCRIPT);
    const calls = [];
    const result = migrate.run({
      book,
      only: ["tracking", "layout"],
      runner: (step) => {
        calls.push(step.id);
        return { status: 0, stdout: "", stderr: "" };
      },
      audit: false,
    });
    assert.deepEqual(calls, ["layout", "tracking"]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.steps.map((step) => step.status), ["ok", "ok"]);
  }));

  it("keeps every step in the plan when a dry-run step fails", () => withBook((book) => {
    const migrate = require(SCRIPT);
    const calls = [];
    const result = migrate.run({
      book,
      runner: (step) => {
        calls.push(step.id);
        return step.id === "settings" ? { status: 1, stdout: "", stderr: "bad" } : { status: 0, stdout: "", stderr: "" };
      },
      audit: false,
    });
    assert.deepEqual(calls, ["layout", "settings", "outline", "tracking"]);
    assert.equal(result.ok, false);
    assert.equal(result.steps.find((step) => step.id === "settings").status, "failed");
    assert.equal(result.steps.find((step) => step.id === "tracking").status, "ok");
  }));

  it("stops after a failed step in apply mode and marks the rest skipped", () => withBook((book) => {
    const migrate = require(SCRIPT);
    const calls = [];
    const result = migrate.run({
      book,
      apply: true,
      runner: (step) => {
        calls.push(step.id);
        return step.id === "outline" ? { status: 1, stdout: "", stderr: "conflict" } : { status: 0, stdout: "", stderr: "" };
      },
      audit: false,
    });
    assert.deepEqual(calls, ["layout", "settings", "outline"]);
    assert.equal(result.ok, false);
    const tracking = result.steps.find((step) => step.id === "tracking");
    assert.equal(tracking.status, "skipped");
  }));

  it("counts planned rows and conflicts from step JSON", () => withBook((book) => {
    const migrate = require(SCRIPT);
    const result = migrate.run({
      book,
      only: ["tracking"],
      runner: () => ({
        status: 0,
        stdout: JSON.stringify({
          schema: "story-tracking-migrate/v1",
          rows: [
            { kind: "tracking-character", id: "a", action: "create" },
            { kind: "tracking-character", id: "b", action: "unchanged" },
            { kind: "tracking-character", id: "c", action: "conflict" },
          ],
        }),
        stderr: "",
      }),
      audit: false,
    });
    assert.equal(result.steps[0].planned, 1);
    assert.equal(result.steps[0].conflicts, 1);
    // A dry-run reports conflicts but changes nothing, so it is still a successful run.
    assert.equal(result.ok, true);
    assert.equal(result.exitCode, 0);
  }));

  it("fails an apply that leaves conflicts", () => withBook((book) => {
    const migrate = require(SCRIPT);
    const result = migrate.run({
      book,
      apply: true,
      only: ["tracking"],
      runner: () => ({
        status: 0,
        stdout: JSON.stringify({
          schema: "story-tracking-migrate/v1",
          rows: [{ kind: "tracking-character", id: "c", action: "conflict" }],
        }),
        stderr: "",
      }),
      audit: false,
    });
    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 1);
  }));

  it("runs the real outline migration once and then reports no planned rows", () => withBook((book) => {
    write(book, "outline/chapter-001.md", "# 细纲（第 1 章）\n\n### 第1章：開場\n- 核心事件：主角出場\n");
    const first = spawnSync(execPath, [SCRIPT, "--book", book, "--only", "outline", "--skip-audit", "--json"], { encoding: "utf8" });
    assert.equal(first.status, 0, first.stderr);
    assert.equal(JSON.parse(first.stdout).steps[0].planned, 1);
    assert.equal(JSON.parse(first.stdout).steps[0].conflicts, 0);

    const apply = spawnSync(execPath, [SCRIPT, "--book", book, "--only", "outline", "--apply", "--skip-audit", "--json"], { encoding: "utf8" });
    assert.equal(apply.status, 0, apply.stderr);
    const written = readFileSync(join(book, "outline/chapter-001.json"), "utf8");
    const rerun = spawnSync(execPath, [SCRIPT, "--book", book, "--only", "outline", "--apply", "--skip-audit", "--json"], { encoding: "utf8" });
    assert.equal(rerun.status, 0, rerun.stderr);
    assert.equal(JSON.parse(rerun.stdout).steps[0].planned, 0);
    assert.equal(JSON.parse(rerun.stdout).steps[0].conflicts, 0);
    assert.equal(readFileSync(join(book, "outline/chapter-001.json"), "utf8"), written);
  }));

  it("rejects an unknown step and a missing book", () => withBook((book) => {
    assert.equal(spawnSync(execPath, [SCRIPT, "--book", book, "--only", "nope"], { encoding: "utf8" }).status, 2);
    assert.equal(spawnSync(execPath, [SCRIPT], { encoding: "utf8" }).status, 2);
  }));
});
