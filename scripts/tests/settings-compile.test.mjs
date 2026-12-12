import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// settings-compile.js is a CommonJS skill script: ids are stable, merges are additive,
// the timeline covers all four categories sorted and deduplicated, and every path stays
// inside the book.

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, "..", "..", "packages", "knowledge", "oh-story", "skills", "story-long-write", "scripts", "settings-compile.js");
const require = createRequire(import.meta.url);
const compile = require(SCRIPT);

const ID = /^sc-[0-9a-f]{16}$/u;

function makeBook() {
  return mkdtempSync(join(tmpdir(), "settings-compile-"));
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function writeJson(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
  return file;
}

function readJson(book, rel) {
  return JSON.parse(readFileSync(join(book, rel), "utf8"));
}

function record(book, overrides = {}) {
  return compile.record(book, {
    category: "world",
    domain: "world",
    date: "2030-03-01",
    why: "主上裁定校服禁令第二階段",
    effect: "校服改為半透明，內衣褲廢止",
    source: "細綱_第021章.md",
    ...overrides
  });
}

function cli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

describe("settings-compile record", () => {
  it("round-trips one entry through the log", () => {
    withBook((book) => {
      const result = record(book);
      assert.match(result.entry.id, ID);
      assert.equal(result.count, 1);
      const log = readJson(book, ".story/settings-log/world/world.json");
      assert.deepEqual(log.entries, [
        {
          id: result.entry.id,
          date: "2030-03-01",
          why: "主上裁定校服禁令第二階段",
          effect: "校服改為半透明，內衣褲廢止",
          source: "細綱_第021章.md"
        }
      ]);
      // The id is the content id, so the same input always maps to the same entry.
      assert.equal(
        compile.entryId("world", "world", {
          date: "2030-03-01",
          why: "主上裁定校服禁令第二階段",
          effect: "校服改為半透明，內衣褲廢止",
          source: "細綱_第021章.md"
        }),
        result.entry.id
      );
    });
  });

  it("keeps entries in order and never overwrites one", () => {
    withBook((book) => {
      const first = record(book);
      const second = record(book, { date: "2030-03-02", why: "另一條", effect: "另一個效果" });
      assert.notEqual(first.entry.id, second.entry.id);
      const log = readJson(book, ".story/settings-log/world/world.json");
      assert.deepEqual(log.entries.map((entry) => entry.id), [first.entry.id, second.entry.id]);
    });
  });

  it("cannot create a duplicate id", () => {
    withBook((book) => {
      record(book);
      assert.throws(() => record(book), /不覆寫|已存在/u);
      assert.equal(readJson(book, ".story/settings-log/world/world.json").entries.length, 1);
    });
  });

  it("refuses an impossible date", () => {
    withBook((book) => {
      assert.throws(() => record(book, { date: "2030-02-30" }), /有效日期/u);
      assert.throws(() => record(book, { date: "2030-3-1" }), /YYYY-MM-DD/u);
    });
  });
});

describe("settings-compile four categories", () => {
  it("records, merges and timelines world, character, fiction and asset", () => {
    withBook((book) => {
      const dates = { world: "2030-01-04", character: "2030-01-03", fiction: "2030-01-02", asset: "2030-01-01" };
      for (const category of compile.CATEGORIES) {
        record(book, {
          category,
          domain: `d-${category}`,
          date: dates[category],
          why: `${category} 的變更`,
          effect: `${category} 的效果`
        });
        compile.merge(book, { category, domain: `d-${category}` });
        assert.equal(readJson(book, `.story/settings-log/${category}/d-${category}.json`).entries.length, 1);
        const merged = readJson(book, `settings/${category}/d-${category}.json`);
        const [id] = Object.keys(merged);
        assert.equal(merged[id].date, dates[category]);
      }
      const result = compile.timeline(book);
      assert.deepEqual(result.items.map((item) => item.category), ["asset", "fiction", "character", "world"]);
      assert.deepEqual(result.items.map((item) => item.date), ["2030-01-01", "2030-01-02", "2030-01-03", "2030-01-04"]);
      for (const item of result.items) {
        assert.equal(item.refs.length, 1);
        assert.match(item.refs[0], new RegExp(`^${item.category}/${item.domain}#sc-[0-9a-f]{16}$`, "u"));
      }
      const report = compile.check(book);
      assert.deepEqual(report.errors, []);
      assert.equal(report.counts.domainEntries, 4);
      assert.equal(report.counts.refs, 4);
    });
  });

  it("defaults merge to the target of its category", () => {
    withBook((book) => {
      record(book, { category: "character", domain: "江戸冴子" });
      compile.merge(book, { category: "character", domain: "江戸冴子" });
      assert.equal(Object.keys(readJson(book, "settings/character/江戸冴子.json")).length, 1);
    });
  });

  it("refuses an unknown category", () => {
    withBook((book) => {
      assert.throws(() => record(book, { category: "../evil" }), /category 必須是/u);
      assert.throws(() => record(book, { category: "outline" }), /category 必須是/u);
    });
  });
});

describe("settings-compile merge", () => {
  it("keeps existing keys and adds entries keyed by id", () => {
    withBook((book) => {
      writeJson(book, "settings/world/world.json", { 世界觀: { 主角: "江戸冴子" }, 既有: "保留" });
      const { entry } = record(book);
      const result = compile.merge(book, { domain: "world" });
      assert.deepEqual(result.added, [entry.id]);
      const target = readJson(book, "settings/world/world.json");
      assert.deepEqual(target.世界觀, { 主角: "江戸冴子" });
      assert.equal(target.既有, "保留");
      assert.deepEqual(target[entry.id], {
        date: entry.date,
        why: entry.why,
        effect: entry.effect,
        source: entry.source
      });
    });
  });

  it("refuses a conflicting value without --force and leaves the file untouched", () => {
    withBook((book) => {
      const { entry } = record(book);
      const file = writeJson(book, "settings/world/world.json", {
        [entry.id]: { date: "1999-01-01", why: "舊值", effect: "舊效果", source: null }
      });
      const before = readFileSync(file, "utf8");
      assert.throws(() => compile.merge(book, { domain: "world" }), /衝突/u);
      assert.equal(readFileSync(file, "utf8"), before);
      const forced = compile.merge(book, { domain: "world", force: true });
      assert.deepEqual(forced.forced, [entry.id]);
      assert.equal(readJson(book, "settings/world/world.json")[entry.id].date, entry.date);
    });
  });

  it("merges idempotently", () => {
    withBook((book) => {
      record(book);
      compile.merge(book, { domain: "world" });
      const first = readFileSync(join(book, "settings/world/world.json"), "utf8");
      const second = compile.merge(book, { domain: "world" });
      assert.equal(second.added.length, 0);
      assert.equal(second.kept.length, 1);
      assert.equal(readFileSync(join(book, "settings/world/world.json"), "utf8"), first);
    });
  });
});

describe("settings-compile timeline", () => {
  it("sorts by date, domain, id and merges duplicate ids", () => {
    withBook((book) => {
      const late = record(book, { domain: "alpha", date: "2030-01-02", why: "晚", effect: "晚效果" });
      const early = record(book, { domain: "beta", date: "2030-01-01", why: "早", effect: "早效果" });
      compile.merge(book, { domain: "alpha" });
      compile.merge(book, { domain: "beta" });
      // The same id copied into a second subdomain: one timeline item with both refs.
      const betaTarget = readJson(book, "settings/world/beta.json");
      betaTarget[late.entry.id] = {
        date: late.entry.date,
        why: late.entry.why,
        effect: late.entry.effect,
        source: late.entry.source
      };
      writeJson(book, "settings/world/beta.json", betaTarget);

      const result = compile.timeline(book);
      assert.equal(result.duplicates, 1);
      assert.deepEqual(result.items.map((item) => item.date), ["2030-01-01", "2030-01-02"]);
      assert.deepEqual(result.items.map((item) => item.domain), ["beta", "alpha"]);
      assert.deepEqual(result.items[1].refs, [`world/alpha#${late.entry.id}`, `world/beta#${late.entry.id}`]);
      assert.deepEqual(result.items[0].refs, [`world/beta#${early.entry.id}`]);
      assert.deepEqual(result.items[0], {
        date: "2030-01-01",
        category: "world",
        domain: "beta",
        event: "早",
        effect: "早效果",
        refs: [`world/beta#${early.entry.id}`]
      });
    });
  });

  it("reports conflicting dates for one id and writes nothing", () => {
    withBook((book) => {
      const { entry } = record(book, { domain: "alpha", date: "2030-01-01" });
      compile.merge(book, { domain: "alpha" });
      writeJson(book, "settings/world/beta.json", {
        [entry.id]: { date: "2031-01-01", why: entry.why, effect: entry.effect, source: entry.source }
      });
      assert.throws(() => compile.timeline(book), /日期衝突/u);
      assert.equal(readJson(book, "settings/world/alpha.json")[entry.id].date, "2030-01-01");
    });
  });

  it("is idempotent on a second run", () => {
    withBook((book) => {
      record(book);
      compile.merge(book, { domain: "world" });
      const first = compile.timeline(book);
      const firstBytes = readFileSync(first.out, "utf8");
      const second = compile.timeline(book);
      assert.equal(readFileSync(second.out, "utf8"), firstBytes);
      assert.deepEqual(second.items, first.items);
    });
  });
});

describe("settings-compile check", () => {
  it("passes a consistent book", () => {
    withBook((book) => {
      record(book);
      compile.merge(book, { domain: "world" });
      compile.timeline(book);
      const report = compile.check(book);
      assert.deepEqual(report.errors, []);
      assert.equal(report.ok, true);
      assert.equal(report.counts.domainEntries, 1);
      assert.equal(report.counts.refs, 1);
    });
  });

  it("reports an orphan entry and a dangling ref", () => {
    withBook((book) => {
      record(book);
      compile.merge(book, { domain: "world" });
      compile.timeline(book);
      // A second entry merged after the timeline ran is an orphan.
      const later = record(book, { date: "2030-04-01", why: "後補", effect: "後補效果" });
      compile.merge(book, { domain: "world" });
      // A hand-written ref to a missing id.
      const items = readJson(book, "settings/world/年月日.json");
      items.push({ date: "2030-05-01", category: "world", domain: "world", event: "無來源", effect: "無來源", refs: ["world/world#sc-0000000000000000"] });
      writeJson(book, "settings/world/年月日.json", items);
      const report = compile.check(book);
      assert.equal(report.ok, false);
      assert.ok(report.errors.some((error) => error.includes("孤兒") && error.includes(later.entry.id)));
      assert.ok(report.errors.some((error) => error.includes("不存在") && error.includes("sc-0000000000000000")));
    });
  });

  it("reports a duplicate id across subdomains and a date mismatch", () => {
    withBook((book) => {
      const { entry } = record(book, { domain: "alpha", date: "2030-01-01" });
      compile.merge(book, { domain: "alpha" });
      writeJson(book, "settings/world/beta.json", {
        [entry.id]: { date: "2030-01-01", why: entry.why, effect: entry.effect, source: entry.source }
      });
      compile.timeline(book);
      const report = compile.check(book);
      assert.equal(report.ok, false);
      assert.ok(report.errors.some((error) => error.includes("重複 id") && error.includes(entry.id)));
    });
  });

  it("reports a ref whose category or domain does not match the entry", () => {
    withBook((book) => {
      const { entry } = record(book);
      compile.merge(book, { domain: "world" });
      writeJson(book, "settings/world/年月日.json", [
        { date: entry.date, category: "character", domain: "world", event: entry.why, effect: entry.effect, refs: [`character/world#${entry.id}`] }
      ]);
      const report = compile.check(book);
      assert.equal(report.ok, false);
      assert.ok(report.errors.some((error) => error.includes("領域不符")));
    });
  });

  it("refuses invalid dates in stored data", () => {
    withBook((book) => {
      writeJson(book, "settings/world/bad.json", {
        "sc-1111111111111111": { date: "2030-02-30", why: "壞", effect: "壞", source: null }
      });
      const report = compile.check(book);
      assert.equal(report.ok, false);
      assert.ok(report.errors.some((error) => error.includes("有效日期")));
    });
  });

  it("emits a machine-readable report with --json", () => {
    withBook((book) => {
      const result = cli(["check", "--book", book, "--json"]);
      assert.equal(result.status, 0);
      const report = JSON.parse(result.stdout);
      assert.equal(report.ok, true);
      assert.deepEqual(report.errors, []);
    });
  });
});

describe("settings-compile path safety", () => {
  it("refuses a domain that escapes the log directory", () => {
    withBook((book) => {
      assert.throws(() => record(book, { domain: "../evil" }), /安全檔名/u);
      assert.throws(() => record(book, { domain: "a/b" }), /安全檔名/u);
      assert.throws(() => record(book, { domain: "a\\b" }), /安全檔名/u);
    });
  });

  it("refuses a merge target outside the book", () => {
    withBook((book) => {
      record(book);
      assert.throws(() => compile.merge(book, { domain: "world", target: "../../evil.json" }), /\.\./u);
      assert.throws(() => compile.merge(book, { domain: "world", target: "/tmp/evil.json" }), /相對路徑/u);
    });
  });

  it("refuses a timeline output outside the book", () => {
    withBook((book) => {
      assert.throws(() => compile.timeline(book, { out: "../evil.json" }), /\.\./u);
      assert.throws(() => compile.timeline(book, { out: "/tmp/evil.json" }), /相對路徑/u);
    });
  });
});

describe("settings-compile CLI", () => {
  it("exits 2 on a missing required option", () => {
    withBook((book) => {
      const result = cli(["record", "--book", book]);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /缺少 --domain/u);
    });
  });

  it("exits 0 on success and 1 on a duplicate", () => {
    withBook((book) => {
      const args = ["record", "--book", book, "--category", "character", "--domain", "江戸冴子", "--date", "2030-01-01", "--why", "原因", "--effect", "效果"];
      assert.equal(cli(args).status, 0);
      assert.ok(readJson(book, ".story/settings-log/character/江戸冴子.json").entries[0]);
      const duplicate = cli(args);
      assert.equal(duplicate.status, 1);
      assert.match(duplicate.stderr, /不覆寫/u);
    });
  });

  it("exits 1 on a traversal attempt", () => {
    withBook((book) => {
      const result = cli(["record", "--book", book, "--domain", "../evil", "--date", "2030-01-01", "--why", "原因", "--effect", "效果"]);
      assert.equal(result.status, 1);
    });
  });

  it("exits 2 on an unknown command", () => {
    const result = cli(["nope", "--book", "."]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /未知指令/u);
  });
});
