import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";
import { tmpdir } from "node:os";

const CLI = resolve("packages/knowledge/oh-story/skills/story-bible/scripts/build-world.js");

// 真實 ledger 風格的行：一行一事件，概念用 x-tag 帶身分。
const LEDGER_OK = [
  "# 年月日",
  "- 2029-04-17深夜｜生效：<x-tag id=\"09ca4fd2c2dc4b33\" type=\"event\">火流星</x-tag>群過東京上空，他在生日夜隨口<x-tag id=\"d2b53a3693779d40\" type=\"event\">許願</x-tag>。效果：願望進入時間差與認知差，他不自知。依據：背景與年表.md 二之三節。",
  "- 2029-04下旬｜生效：學校<x-tag id=\"2222222222222222\" type=\"event\">零公告</x-tag>；學生自發替代遮掩。效果：遮掩成本由個人承擔。依據：制度.md。",
  "",
].join("\n");
const LEDGER_NO_BAR = "- 2029-04-17 生效：這一行沒有全形分隔符。\n";
const LEDGER_NO_TAG = "- 2029-04-17深夜｜生效：他身上第一條貼身織物化開。效果：計時開始。依據：病毒與改造.md。\n";

const workspaces = [];
function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "build-world-cli-"));
  workspaces.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name).replace(/[/\\][^/\\]+$/, ""), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

function run(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
}

after(() => {
  for (const dir of workspaces) rmSync(dir, { recursive: true, force: true });
});

describe("build-world CLI", () => {
  it("writes a chronicle file from a valid ledger", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const out = join(dir, "chronicle", "$世界.json");
    const result = run(dir, ["--ledger", "ledger.md", "--topic", "世界", "--out", out]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^wrote .*\$世界\.json \(2 entries\)$/m);
    assert.ok(existsSync(out));
    const document = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(document.schema_version, 1);
    assert.equal(document.kind, "chronicle");
    assert.deepEqual(document.entries.map((entry) => entry.concept_id), ["2222222222222222", "09ca4fd2c2dc4b33"]);
    assert.deepEqual(document.entries.map((entry) => entry.active_from), ["2029-04", "2029-04-17"]);
    assert.deepEqual(document.entries.map((entry) => entry.topic), ["世界", "世界"]);
    assert.deepEqual(document.entries.map((entry) => entry.category), ["world", "world"]);
    assert.ok(readFileSync(out, "utf8").endsWith("\n"));
  });

  it("keeps the category the author chose", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const out = join(dir, "chronicle.json");
    const result = run(dir, ["--ledger", "ledger.md", "--topic", "角色", "--out", out, "--category", "character"]);
    assert.equal(result.status, 0, result.stderr);
    for (const entry of JSON.parse(readFileSync(out, "utf8")).entries) {
      assert.equal(entry.category, "character");
    }
  });

  it("prints the document with --json and writes no file", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const out = join(dir, "chronicle.json");
    const result = run(dir, ["--ledger", "ledger.md", "--topic", "世界", "--out", out, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const document = JSON.parse(result.stdout);
    assert.equal(document.kind, "chronicle");
    assert.equal(document.entries.length, 2);
    assert.equal(existsSync(out), false, "--json 不該寫檔");
    // 目錄裡只有原本的 ledger：沒有輸出檔，也沒有殘留的暫存檔。
    assert.deepEqual(readdirSync(dir).sort(), ["ledger.md"]);
  });

  it("refuses a missing required flag with exit 2", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const missingLedger = run(dir, ["--topic", "世界", "--out", join(dir, "out.json")]);
    assert.equal(missingLedger.status, 2);
    assert.match(missingLedger.stderr, /必填參數缺失：--ledger/);
    assert.match(missingLedger.stderr, /用法：node build-world\.js/);

    const missingTopic = run(dir, ["--ledger", "ledger.md", "--out", join(dir, "out.json")]);
    assert.equal(missingTopic.status, 2);
    assert.match(missingTopic.stderr, /必填參數缺失：--topic/);

    const missingOut = run(dir, ["--ledger", "ledger.md", "--topic", "世界"]);
    assert.equal(missingOut.status, 2);
    assert.match(missingOut.stderr, /沒有 --json 時 --out 是必填/);

    const missingValue = run(dir, ["--ledger", "--topic", "世界", "--out", join(dir, "out.json")]);
    assert.equal(missingValue.status, 2);
    assert.match(missingValue.stderr, /旗標缺少值：--ledger/);
    assert.equal(existsSync(join(dir, "out.json")), false);
  });

  it("refuses an unknown flag with exit 2", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const unknown = run(dir, ["--ledger", "ledger.md", "--topic", "世界", "--out", join(dir, "out.json"), "--dry-run"]);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /不認識的旗標：--dry-run/);
    assert.equal(existsSync(join(dir, "out.json")), false);

    const positional = run(dir, ["ledger.md", "--topic", "世界", "--out", join(dir, "out.json")]);
    assert.equal(positional.status, 2);
    assert.match(positional.stderr, /不認識的參數：ledger\.md/);
  });

  it("refuses a bad --category with exit 2", () => {
    const dir = workspace({ "ledger.md": LEDGER_OK });
    const result = run(dir, ["--ledger", "ledger.md", "--topic", "世界", "--out", join(dir, "out.json"), "--category", "mythology"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--category 必須是 world\/character\/fiction\/asset/);
  });

  it("exits 1 and writes nothing when the ledger is unreadable or malformed", () => {
    const missing = workspace();
    const absent = run(missing, ["--ledger", "nope.md", "--topic", "世界", "--out", join(missing, "out.json")]);
    assert.equal(absent.status, 1);
    assert.match(absent.stderr, /nope\.md/);
    assert.equal(existsSync(join(missing, "out.json")), false);

    for (const [name, ledger] of [["no-bar.md", LEDGER_NO_BAR], ["no-tag.md", LEDGER_NO_TAG]]) {
      const dir = workspace({ [name]: ledger });
      const result = run(dir, ["--ledger", name, "--topic", "世界", "--out", join(dir, "out.json")]);
      assert.equal(result.status, 1, name);
      assert.ok(result.stderr.length > 0, name);
      assert.equal(existsSync(join(dir, "out.json")), false, name + " 不該留下輸出檔");
    }
  });

  it("leaves an existing output file untouched when the build fails", () => {
    const dir = workspace({ "bad.md": LEDGER_NO_TAG });
    const out = join(dir, "chronicle.json");
    writeFileSync(out, "SENTINEL 不可被覆蓋\n");
    const result = run(dir, ["--ledger", "bad.md", "--topic", "世界", "--out", out]);
    assert.equal(result.status, 1);
    assert.equal(readFileSync(out, "utf8"), "SENTINEL 不可被覆蓋\n");
  });

  it("prints the usage with --help and exits 0", () => {
    const dir = workspace();
    const result = run(dir, ["--help"]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /用法：node build-world\.js --ledger <path>/);
  });
});
