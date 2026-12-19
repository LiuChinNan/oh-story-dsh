import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * 段落 span 契約：每段恰好一個最外層 span，包覆整段，帶 x-beat 與 x-pov。
 * beat 是兩層樹（parent_id），切點只指派 root beat；x-beat 指 leaf，驗證器用
 * ancestry 解析。跨章引用要 x-flashback 指回主章 cut_slug。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const CLI = join(SCRIPTS, "span_contract.js");
const contract = require(CLI);

const span = (attrs, body = "正文") => `<span ${attrs}>${body}</span>`;
const proseOf = (...paragraphs) => paragraphs.join("\n\n");
const POV = "character:aya";

const beats = [
  { id: "beat-01" },
  { id: "beat-02", parent_id: "beat-01" },
  { id: "beat-03", parent_id: "beat-02" },
  { id: "beat-04" },
];
const cuts = [
  { cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"] },
  { cut_slug: "cut-002", chapter: 2, beat_ids: ["beat-04"] },
];
const validate = (prose, over = {}) => contract.validateSpans({ prose, beats, cuts, cast: [POV], chapter: 1, ...over });

const roots = [];
after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("parseSpans", () => {
  it("reads x-beat, x-pov and x-flashback and keeps the inner prose", () => {
    const parsed = contract.parseSpans(proseOf(
      span('x-beat="beat-03" x-pov="character:aya"', "她推開門。"),
      span('x-beat="beat-01" x-pov="character:aya" x-flashback="cut-002"', "雨停。"),
    ));
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed[0].span, { beat: "beat-03", pov: "character:aya", flashback: null });
    assert.equal(parsed[0].text, "她推開門。");
    assert.equal(parsed[0].error, null);
    assert.deepEqual(parsed[1].span, { beat: "beat-01", pov: "character:aya", flashback: "cut-002" });
    assert.equal(parsed[1].index, 2);
  });

  it("reports a paragraph with no span wrapper", () => {
    const parsed = contract.parseSpans("沒有標記的一段。");
    assert.equal(parsed[0].span, null);
    assert.match(parsed[0].error, /沒有 span/u);
  });

  it("skips a Markdown heading instead of demanding a span", () => {
    const parsed = contract.parseSpans(`# 第001章 起點\n\n${span('x-beat="beat-01" x-pov="character:aya"')}`);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].span.beat, "beat-01");
    assert.equal(parsed[0].error, null);
  });

  it("rejects a nested or second span in the same paragraph", () => {
    const nested = contract.parseSpans(span('x-beat="beat-01" x-pov="character:aya"', `外${span('x-beat="beat-02" x-pov="character:aya"', "內")}`));
    assert.equal(nested[0].span, null);
    assert.match(nested[0].error, /不得巢狀/u);
  });
});

describe("validateSpans", () => {
  it("accepts a leaf whose ancestry root is in the current cut", () => {
    const result = validate(proseOf(span('x-beat="beat-03" x-pov="character:aya"')));
    assert.equal(result.ok, true, result.errors.join("\n"));
    assert.deepEqual(result.cited, ["beat-03"]);
    assert.deepEqual(result.missing, []);
  });

  it("requires x-beat and x-pov on every paragraph", () => {
    const noBeat = validate(proseOf(span('x-pov="character:aya"')));
    assert.match(noBeat.errors.join("\n"), /第 1 段：x-beat 必填/u);
    const noPov = validate(proseOf(span('x-beat="beat-01"')));
    assert.match(noPov.errors.join("\n"), /第 1 段：x-pov 必填/u);
  });

  it("reports an unknown beat", () => {
    const result = validate(proseOf(span('x-beat="beat-99" x-pov="character:aya"')));
    assert.match(result.errors.join("\n"), /beat-99.*不存在/u);
  });

  it("requires x-flashback when the root belongs to another chapter", () => {
    const missing = validate(proseOf(span('x-beat="beat-04" x-pov="character:aya"')));
    assert.match(missing.errors.join("\n"), /屬於別章，需要 x-flashback/u);
    const wrong = validate(proseOf(span('x-beat="beat-04" x-pov="character:aya" x-flashback="cut-001"')));
    assert.match(wrong.errors.join("\n"), /x-flashback「cut-001」與主章「cut-002」不符/u);
    const right = validate(proseOf(span('x-beat="beat-04" x-pov="character:aya" x-flashback="cut-002"')));
    assert.equal(right.ok, true, right.errors.join("\n"));
  });

  it("rejects a pov outside the chapter cast", () => {
    const result = validate(proseOf(span('x-beat="beat-01" x-pov="character:zhou"')));
    assert.match(result.errors.join("\n"), /x-pov「character:zhou」不在本章 cast/u);
  });

  it("counts a repeated beat once", () => {
    const result = validate(proseOf(
      span('x-beat="beat-01" x-pov="character:aya"', "第一次。"),
      span('x-beat="beat-01" x-pov="character:aya"', "倒敘再提。"),
    ));
    assert.deepEqual(result.cited, ["beat-01"]);
    assert.equal(result.ok, true, result.errors.join("\n"));
  });

  it("warns about an uncited cut beat, and errors when completeness is required", () => {
    const warning = validate();
    assert.match(warning.warnings.join("\n"), /beat「beat-01」沒有在正文出現/u);
    assert.equal(warning.ok, true);
    const strict = validate("", { requireComplete: true });
    assert.match(strict.errors.join("\n"), /beat「beat-01」沒有在正文出現/u);
    assert.equal(strict.ok, false);
  });

  it("reports a chapter with no cut", () => {
    const result = validate(proseOf(span('x-beat="beat-01" x-pov="character:aya"')), { chapter: 9 });
    assert.match(result.errors.join("\n"), /找不到第 9 章對應的切點/u);
  });

  it("reports a parent_id cycle instead of looping", () => {
    const cyclic = [{ id: "a", parent_id: "b" }, { id: "b", parent_id: "a" }];
    const result = contract.validateSpans({
      prose: proseOf(span('x-beat="a" x-pov="character:aya"')),
      beats: cyclic,
      cuts: [{ cut_slug: "cut-001", chapter: 1, beat_ids: ["a"] }],
      cast: [POV],
      chapter: 1,
    });
    assert.match(result.errors.join("\n"), /成環/u);
  });
});

describe("span_contract CLI", () => {
  function inputFile(value) {
    const root = mkdtempSync(join(tmpdir(), "span-contract-"));
    roots.push(root);
    const file = join(root, "input.json");
    writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
    return file;
  }
  const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  const base = { prose: proseOf(span('x-beat="beat-01" x-pov="character:aya"')), beats, cuts, cast: [POV], chapter: 1 };

  it("exits 0 on a valid input and prints PASS", () => {
    const cli = run(["--input", inputFile(base)]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^PASS/um);
  });

  it("exits 1 on a blocking error and prints the paragraph", () => {
    const cli = run(["--input", inputFile({ ...base, prose: proseOf(span('x-pov="character:aya"')) })]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /阻断.*x-beat 必填/u);
  });

  it("exits 2 on usage errors and bad JSON", () => {
    assert.equal(run([]).status, 2);
    const root = mkdtempSync(join(tmpdir(), "span-contract-"));
    roots.push(root);
    const bad = join(root, "bad.json");
    writeFileSync(bad, "{ not json");
    assert.equal(run(["--input", bad]).status, 2);
    assert.equal(run(["--input", join(root, "missing.json")]).status, 2);
  });

  it("prints the full result with --json", () => {
    const cli = run(["--input", inputFile(base), "--json"]);
    const report = JSON.parse(cli.stdout);
    assert.deepEqual(Object.keys(report).sort(), ["cited", "errors", "missing", "ok", "warnings"]);
    assert.equal(report.ok, true);
  });
});
