import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import process from "node:process";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * normalize-punctuation-json.js 是正文標點正規化的 JSON 欄位入口：正規化本體只有一份
 * （normalize-punctuation-core.js），這裡守的是包裝層——對等性（同一段文字走 md CLI 與
 * json CLI，輸出逐字相同）、欄位選取、--check 不寫檔、--book 與向上走的詞彙豁免表、
 * 壞輸入一律拒絕且不動檔案。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve(
  import.meta.dirname,
  "../../packages/knowledge/oh-story/shared/scripts"
);
const MD_CLI = join(SCRIPTS, "normalize-punctuation.js");
const JSON_CLI = join(SCRIPTS, "normalize-punctuation-json.js");
const core = require(join(SCRIPTS, "normalize-punctuation-core.js"));
const jsonTarget = require(join(SCRIPTS, "normalize-punctuation-json.js"));

const RAW_TEXT =
  "她說：「等等——....……」\n他.……..說好了。\n數字區間 10--20 也要收。\n---\n";
const CONVERGENCE_SEEDS = [
  "她遲疑了一下……然後搖頭。\n",
  "她猶豫了……然後開口。\n",
];

function runCli(script, args, cwd) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
}

function makeWorkdir(t) {
  const dir = mkdtempSync(join(tmpdir(), "normalize-punctuation-json-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe("md CLI 與 json CLI 對同一段文字輸出逐字相同", () => {
  it("兩條路徑的歸一化結果逐字一致，寫回保留鍵順序與結尾換行", (t) => {
    const dir = makeWorkdir(t);
    const mdPath = join(dir, "body.md");
    writeFileSync(mdPath, RAW_TEXT);
    const mdRun = runCli(MD_CLI, [mdPath], dir);
    assert.equal(mdRun.status, 0, mdRun.stderr);
    const mdOutput = readFileSync(mdPath, "utf8");

    const jsonPath = join(dir, "chapter.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({ id: "ch-1", body: RAW_TEXT, notes: "她.……..不動" }, null, 2) + "\n"
    );
    const jsonRun = runCli(JSON_CLI, ["--input", "chapter.json"], dir);
    assert.equal(jsonRun.status, 0, jsonRun.stderr);

    const written = readFileSync(jsonPath, "utf8");
    assert.ok(written.endsWith("\n"), "寫回必須保留結尾換行");
    const doc = JSON.parse(written);
    assert.deepEqual(Object.keys(doc), ["id", "body", "notes"], "鍵順序必須保持原樣");
    assert.equal(doc.body, mdOutput, "同一段文字兩條路徑的歸一化結果必須逐字相同");
    // notes 不是被選中的文字欄位，一個元組都不該動。
    assert.equal(doc.notes, "她.……..不動");
  });

  it("重複執行結果不變：規則只有一份且已收斂", (t) => {
    const dir = makeWorkdir(t);
    CONVERGENCE_SEEDS.forEach((seed, index) => {
      const jsonPath = join(dir, `x-${index}.json`);
      writeFileSync(jsonPath, JSON.stringify({ body: seed }, null, 2) + "\n");
      const first = runCli(JSON_CLI, ["--input", jsonPath], dir);
      assert.equal(first.status, 0, first.stderr);
      const once = readFileSync(jsonPath, "utf8");
      const second = runCli(JSON_CLI, ["--input", jsonPath], dir);
      assert.equal(second.status, 0, second.stderr);
      assert.equal(readFileSync(jsonPath, "utf8"), once);
    });
  });
});

describe("--check 只報告不寫檔", () => {
  it("有 findings 時 exit 1、檔案不變；--json 輸出 findings 與 changed", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "chapter.json");
    const original = JSON.stringify({ body: RAW_TEXT }, null, 2) + "\n";
    writeFileSync(jsonPath, original);

    const run = runCli(JSON_CLI, ["--input", "chapter.json", "--check"], dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /chapter\.json:\d+:\d+: ellipsis:/);
    assert.match(run.stdout, /chapter\.json:\d+:\d+: markdown-divider:/);
    assert.match(run.stdout, /chapter\.json:\d+:\d+: em-dash:/);
    assert.equal(readFileSync(jsonPath, "utf8"), original, "--check 不得寫檔");

    const jsonRun = runCli(
      JSON_CLI,
      ["--input", "chapter.json", "--check", "--json"],
      dir
    );
    assert.equal(jsonRun.status, 1);
    const payload = JSON.parse(jsonRun.stdout);
    assert.ok(Array.isArray(payload.findings) && payload.findings.length > 0);
    assert.equal(payload.changed, false);
    assert.equal(readFileSync(jsonPath, "utf8"), original, "--check --json 也不得寫檔");
  });

  it("已正規化的文件 --check exit 0、--json 報零 finding 與 changed false", (t) => {
    const dir = makeWorkdir(t);
    // 先走 md CLI 產生真正的不動點，再餵給 json CLI：兩邊都必須零 finding。
    const mdPath = join(dir, "clean.md");
    writeFileSync(mdPath, RAW_TEXT);
    const seed = runCli(MD_CLI, [mdPath], dir);
    assert.equal(seed.status, 0, seed.stderr);
    const jsonPath = join(dir, "clean.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({ body: readFileSync(mdPath, "utf8") }, null, 2) + "\n"
    );

    const human = runCli(JSON_CLI, ["--input", "clean.json", "--check"], dir);
    assert.equal(human.status, 0, `${human.stdout}\n${human.stderr}`);
    const run = runCli(JSON_CLI, ["--input", "clean.json", "--check", "--json"], dir);
    assert.equal(run.status, 0, run.stderr);
    const payload = JSON.parse(run.stdout);
    assert.deepEqual(payload.findings, []);
    assert.equal(payload.changed, false);
  });

  it("寫入模式只改檔案一次，人讀的進度行照舊", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "chapter.json");
    writeFileSync(jsonPath, JSON.stringify({ body: "他.……..說。\n" }, null, 2) + "\n");
    const run = runCli(JSON_CLI, ["--input", "chapter.json"], dir);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /chapter\.json: normalized \(1 issue\)/);
    assert.match(run.stdout, /Done\. Changed files: 1/);
    assert.equal(JSON.parse(readFileSync(jsonPath, "utf8")).body, "他……說。\n");
  });
});

describe("--field 與 --book 的行為", () => {
  it("--field 指定非預設鍵；沒有可用欄位時拒絕、exit 2、檔案不變", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "draft.json");
    const original =
      JSON.stringify({ id: "d-1", draft: RAW_TEXT, body: { nested: true } }, null, 2) + "\n";
    writeFileSync(jsonPath, original);

    // 預設要挑 body，但 body 不是字串：必須拒絕，而不是誤改別的欄位。
    const refused = runCli(JSON_CLI, ["--input", "draft.json"], dir);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /no text field found/);
    assert.equal(readFileSync(jsonPath, "utf8"), original, "拒絕時不得改動檔案");

    const run = runCli(
      JSON_CLI,
      ["--input", "draft.json", "--field", "draft"],
      dir
    );
    assert.equal(run.status, 0, run.stderr);
    const written = JSON.parse(readFileSync(jsonPath, "utf8"));
    assert.deepEqual(Object.keys(written), ["id", "draft", "body"]);
    assert.ok(written.draft.includes("……"));
    assert.ok(!written.draft.includes("---\n"), "markdown 分隔線同 md CLI 一樣被移除");
  });

  it("預設欄位順序：after 先於 body，未被選中的欄位不動", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "proposal.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({ after: "他.……..說。\n", body: "他.……..說。\n" }, null, 2) + "\n"
    );
    const run = runCli(JSON_CLI, ["--input", "proposal.json"], dir);
    assert.equal(run.status, 0, run.stderr);
    const written = JSON.parse(readFileSync(jsonPath, "utf8"));
    assert.equal(written.after, "他……說。\n");
    assert.equal(written.body, "他.……..說。\n", "未被選中的欄位不得被改動");
  });

  it("--book 提供書目局部詞彙豁免表，字面量原樣保留", (t) => {
    const dir = makeWorkdir(t);
    const bookDir = join(dir, "book");
    mkdirSync(bookDir);
    writeFileSync(join(bookDir, ".deslop-whitelist"), "她。。。說\n");
    const jsonPath = join(dir, "chapter.json");
    const original = JSON.stringify({ body: "她。。。說，等等。\n" }, null, 2) + "\n";
    writeFileSync(jsonPath, original);

    const run = runCli(
      JSON_CLI,
      ["--input", "chapter.json", "--check", "--book", "book"],
      dir
    );
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);

    // 不給 --book、JSON 旁邊也沒有豁免表時，同一句會被改：證明豁免確實來自 --book。
    const without = runCli(JSON_CLI, ["--input", "chapter.json", "--check"], dir);
    assert.equal(without.status, 1);
    assert.equal(readFileSync(jsonPath, "utf8"), original);
  });

  it("JSON 檔案在書目錄內時，從檔案位置往上走也找到豁免表", (t) => {
    const dir = makeWorkdir(t);
    const bookDir = join(dir, "book");
    const nested = join(bookDir, "drafts");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(bookDir, ".deslop-whitelist"), "她。。。說\n");
    const jsonPath = join(nested, "chapter.json");
    writeFileSync(jsonPath, JSON.stringify({ body: "她。。。說。\n" }, null, 2) + "\n");
    const run = runCli(JSON_CLI, ["--input", jsonPath, "--check"], dir);
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  });
});

describe("壞輸入一律拒絕且不動檔案", () => {
  it("畸形 JSON：exit 2、檔案原樣", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "bad.json");
    writeFileSync(jsonPath, '{ "body": "未閉合\n');
    const original = readFileSync(jsonPath, "utf8");
    const run = runCli(JSON_CLI, ["--input", "bad.json"], dir);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /invalid JSON/);
    assert.equal(readFileSync(jsonPath, "utf8"), original);
  });

  it("沒有文字欄位與不存在的 --field：exit 2、檔案原樣", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "plain.json");
    writeFileSync(jsonPath, JSON.stringify({ body: "她……說。\n" }, null, 2) + "\n");
    const original = readFileSync(jsonPath, "utf8");
    const badField = runCli(
      JSON_CLI,
      ["--input", "plain.json", "--field", "nope"],
      dir
    );
    assert.equal(badField.status, 2);
    assert.match(badField.stderr, /field "nope" is not a string/);
    assert.equal(readFileSync(jsonPath, "utf8"), original);

    const noCandidates = runCli(
      JSON_CLI,
      ["--input", "plain.json", "--check", "--field", ""],
      dir
    );
    assert.equal(noCandidates.status, 2);
    assert.match(noCandidates.stderr, /--field requires a field name/);
    assert.equal(readFileSync(jsonPath, "utf8"), original);
  });

  it("非物件 JSON（陣列）與缺 --input：exit 2", (t) => {
    const dir = makeWorkdir(t);
    const jsonPath = join(dir, "array.json");
    writeFileSync(jsonPath, JSON.stringify(["一", "二"]) + "\n");
    const original = readFileSync(jsonPath, "utf8");
    const arrayRun = runCli(JSON_CLI, ["--input", "array.json"], dir);
    assert.equal(arrayRun.status, 2);
    assert.match(arrayRun.stderr, /expected a JSON object/);
    assert.equal(readFileSync(jsonPath, "utf8"), original);

    const missing = runCli(JSON_CLI, [], dir);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /--input is required/);
  });
});

describe("inline require 的匯面", () => {
  it("core 無 require 副作用並匯出共用核心；json 腳本匯出 normalizeJsonTarget", () => {
    assert.equal(typeof core.normalizeDocument, "function");
    assert.equal(typeof core.splitLinesKeepingEndings, "function");
    assert.equal(typeof core.loadStyleWhitelist, "function");
    assert.equal(typeof core.styleSpans, "function");
    assert.equal(typeof jsonTarget.normalizeJsonTarget, "function");

    const doc = { body: "他.……..說。\n" };
    const result = jsonTarget.normalizeJsonTarget(doc, {
      quoteMode: "keep",
      whitelist: [],
    });
    assert.equal(result.changed, true);
    assert.ok(result.findings.length > 0);
    assert.equal(result.document.body, "他……說。\n");

    const untouched = jsonTarget.normalizeJsonTarget({ body: "乾淨的。\n" }, {});
    assert.equal(untouched.changed, false);
    assert.deepEqual(untouched.findings, []);
    assert.equal(untouched.document.body, "乾淨的。\n");

    const refused = jsonTarget.normalizeJsonTarget({ id: "x" }, {});
    assert.equal(refused.changed, false);
    assert.match(refused.error, /no text field found/);
  });
});
