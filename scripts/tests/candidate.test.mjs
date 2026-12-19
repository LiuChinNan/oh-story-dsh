import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const candidates = require(join(scripts, "candidate.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "candidate-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function candidateFiles(book) {
  const root = join(book, ".story", "candidates");
  if (!existsSync(root)) return [];
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(root);
  return files;
}

const TARGET = "settings/characters/林.md";

describe("candidate storage", () => {
  it("saves a candidate and lists it back", () => withBook((book) => {
    const from = write(book, "draft.md", "新內容\n");
    const record = candidates.saveCandidate(book, { target: TARGET, from, source: "ai" });

    assert.match(record.id, /^c-[a-z0-9]+-[0-9a-f]+$/);
    assert.equal(record.target, TARGET);
    assert.equal(record.source, "ai");
    assert.ok(record.created_at);

    const listed = candidates.listCandidates(book);
    assert.equal(listed.length, 1);
    assert.deepEqual(listed[0], record);
    assert.deepEqual(
      candidates.listCandidates(book, { target: TARGET }).map((item) => item.id),
      [record.id],
    );
    assert.deepEqual(candidates.listCandidates(book, { target: "chapters/ch-001.md" }), []);
    assert.equal(candidates.showCandidate(book, record.id).content, "新內容\n");
  }));

  it("treats two saves of identical content as two candidates", () => withBook((book) => {
    const from = write(book, "draft.md", "同樣的內容\n");
    const first = candidates.saveCandidate(book, { target: TARGET, from });
    const second = candidates.saveCandidate(book, { target: TARGET, from });

    assert.notEqual(first.id, second.id);
    assert.equal(candidates.listCandidates(book).length, 2);
    assert.equal(candidateFiles(book).length, 2);
    for (const record of candidates.listCandidates(book)) {
      assert.equal(record.content, "同樣的內容\n");
    }
  }));

  it("never overwrites an existing candidate", () => withBook((book) => {
    const from = write(book, "draft.md", "內容\n");
    const first = candidates.saveCandidate(book, { target: TARGET, from });
    const file = candidateFiles(book)[0];
    const before = readFileSync(file, "utf8");
    const second = candidates.saveCandidate(book, { target: TARGET, from });

    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(candidates.showCandidate(book, first.id).id, first.id);
    assert.equal(candidates.showCandidate(book, second.id).id, second.id);
  }));

  it("discards a candidate", () => withBook((book) => {
    const from = write(book, "draft.md", "內容\n");
    const record = candidates.saveCandidate(book, { target: TARGET, from });

    candidates.discardCandidate(book, record.id);

    assert.deepEqual(candidates.listCandidates(book), []);
    assert.throws(() => candidates.showCandidate(book, record.id), /找不到候選稿/);
  }));

  it("refuses an unknown id", () => withBook((book) => {
    assert.throws(() => candidates.showCandidate(book, "c-nope-000000"), /找不到候選稿/);
    assert.throws(() => candidates.acceptCandidate(book, "c-nope-000000"), /找不到候選稿/);
    assert.throws(() => candidates.discardCandidate(book, "c-nope-000000"), /找不到候選稿/);
  }));
});

describe("candidate path containment", () => {
  it("refuses traversal and absolute targets", () => withBook((book) => {
    const from = write(book, "draft.md", "內容\n");
    for (const target of ["../escape.md", "a/../../escape.md", "/etc/passwd", "a\\..\\escape.md"]) {
      assert.throws(() => candidates.saveCandidate(book, { target, from }), candidates.CandidateError, target);
    }
    assert.deepEqual(candidates.listCandidates(book), []);
  }));

  it("refuses a traversal target stored in a tampered candidate", () => withBook((book) => {
    const from = write(book, "draft.md", "內容\n");
    const record = candidates.saveCandidate(book, { target: TARGET, from });
    const [file] = candidateFiles(book);
    const tampered = { ...record, target: "../outside.md" };
    writeFileSync(file, JSON.stringify(tampered));

    assert.throws(() => candidates.acceptCandidate(book, record.id), /不可包含|必須在書目錄內/);
    assert.equal(existsSync(join(book, "..", "outside.md")), false);
  }));
});

describe("candidate accept", () => {
  it("backs the target up and applies the candidate", () => withBook((book) => {
    const target = write(book, "chapters/ch-001.md", "舊正文\n");
    const from = write(book, "draft.md", "新正文\n");
    const record = candidates.saveCandidate(book, { target: "chapters/ch-001.md", from });

    const result = candidates.acceptCandidate(book, record.id);

    assert.equal(readFileSync(target, "utf8"), "新正文\n");
    assert.ok(result.backup.includes(join(".story", "work", "candidate-backup")));
    assert.ok(result.backup.endsWith(join("chapters", "ch-001.md")));
    assert.equal(readFileSync(result.backup, "utf8"), "舊正文\n");
    assert.deepEqual(candidates.listCandidates(book), []);
  }));

  it("merges Suggested items into the matching Reviewed section", () => withBook((book) => {
    const before = [
      "# 設定",
      "",
      "#### 角色卡 Reviewed（AI Read-Only）",
      "  - 舊項目",
      "",
      "#### 角色卡 Suggested（AI Read-Write）",
      "",
      "#### 其他",
      "尾巴",
      "",
    ].join("\n");
    const target = write(book, "settings/characters/林.md", before);
    const from = write(book, "draft.md", [
      "# 設定",
      "",
      "#### 角色卡 Reviewed（AI Read-Only）",
      "  - 舊項目",
      "",
      "#### 角色卡 Suggested（AI Read-Write）",
      "  - 新項目 A",
      "  - 新項目 B：有續行",
      "    續行內容",
      "",
    ].join("\n"));
    const record = candidates.saveCandidate(book, { target: "settings/characters/林.md", from });

    candidates.acceptCandidate(book, record.id);

    const expected = [
      "# 設定",
      "",
      "#### 角色卡 Reviewed（AI Read-Only）",
      "  - 舊項目",
      "  - 新項目 A",
      "  - 新項目 B：有續行",
      "    續行內容",
      "",
      "#### 角色卡 Suggested（AI Read-Write）",
      "  - 無",
      "",
      "#### 其他",
      "尾巴",
      "",
    ].join("\n");
    assert.equal(readFileSync(target, "utf8"), expected);
  }));

  it("refuses to merge a Suggested item without a matching Reviewed section", () => withBook((book) => {
    const before = "#### 角色卡 Suggested（AI Read-Write）\n  - 已存在的建議\n";
    const target = write(book, "settings/characters/林.md", before);
    const from = write(book, "draft.md", "#### 角色卡 Suggested（AI Read-Write）\n  - 新項目\n");
    const record = candidates.saveCandidate(book, { target: "settings/characters/林.md", from });

    assert.throws(() => candidates.acceptCandidate(book, record.id), /Suggested 區段還有未處理|沒有 Reviewed/);
    assert.equal(readFileSync(target, "utf8"), before);
    assert.equal(candidates.listCandidates(book).length, 1);
  }));

  it("creates a missing target without a backup", () => withBook((book) => {
    const from = write(book, "draft.md", "第一章\n");
    const record = candidates.saveCandidate(book, { target: "chapters/ch-001.md", from });

    const result = candidates.acceptCandidate(book, record.id);

    assert.equal(result.backup, null);
    assert.equal(readFileSync(join(book, "chapters", "ch-001.md"), "utf8"), "第一章\n");
  }));
});

describe("candidate merge unit", () => {
  it("returns null for a target without the section convention", () => {
    assert.equal(candidates.mergeSuggested("# 普通文件\n", "新內容\n"), null);
  });

  it("keeps CRLF line endings when emptying Suggested", () => {
    const target = [
      "#### 角色卡 Reviewed（AI Read-Only）\r\n",
      "  - 舊項目\r\n",
      "#### 角色卡 Suggested（AI Read-Write）\r\n",
    ].join("");
    const candidate = "#### 角色卡 Suggested（AI Read-Write）\r\n  - 新項目 2\r\n";
    const merged = candidates.mergeSuggested(target, candidate);
    assert.equal(merged, [
      "#### 角色卡 Reviewed（AI Read-Only）\r\n",
      "  - 舊項目\r\n",
      "  - 新項目 2\r\n",
      "#### 角色卡 Suggested（AI Read-Write）\r\n",
      "  - 無\r\n",
    ].join(""));
  });
});

describe("candidate accept ledger guard", () => {
  it("refuses the tracking ledger as a target", () => withBook((book) => {
    const from = write(book, "draft.json", '{"characters":{}}\n');
    const record = candidates.saveCandidate(book, { target: "tracking/_tracking-state.json", from });

    assert.throws(() => candidates.acceptCandidate(book, record.id), /追蹤主帳/);
    assert.equal(existsSync(join(book, "tracking", "_tracking-state.json")), false);

    const ledger = write(book, "tracking/_tracking-state.json", '{"characters":{"a":1}}\n');
    assert.throws(() => candidates.acceptCandidate(book, record.id), /追蹤主帳/);
    assert.equal(readFileSync(ledger, "utf8"), '{"characters":{"a":1}}\n');
    assert.equal(candidates.listCandidates(book).length, 1);
  }));
});

describe("candidate accept for JSON targets", () => {
  it("writes canonical JSON and never merges Reviewed/Suggested sections", () => withBook((book) => {
    const target = "settings/world.json";
    write(book, target, '{"a":1}\n');
    const from = write(book, "draft.json", '{"b":2}');
    const record = candidates.saveCandidate(book, { target, from });

    const result = candidates.acceptCandidate(book, record.id);

    assert.equal(readFileSync(join(book, target), "utf8"), '{\n  "b": 2\n}\n');
    assert.ok(result.backup);
    assert.equal(readFileSync(result.backup, "utf8"), '{"a":1}\n');
  }));

  it("refuses an invalid JSON candidate and leaves the target untouched", () => withBook((book) => {
    const target = "settings/world.json";
    const before = '{"a":1}\n';
    write(book, target, before);
    const from = write(book, "draft.json", "{ not json");
    const record = candidates.saveCandidate(book, { target, from });

    assert.throws(() => candidates.acceptCandidate(book, record.id), /合法 JSON/);
    assert.equal(readFileSync(join(book, target), "utf8"), before);
    assert.equal(candidates.listCandidates(book).length, 1);
  }));
});
