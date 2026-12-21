import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The adult-template subfeature on a complete small book: the book-level premise
 * carries the ONLY adult gate (`adult_profile.adult_only`), the character cards
 * carry the authored `sexual` sections no tool produces, the world document
 * carries legality and norms, and no second gate, warning or age check appears
 * anywhere else. All depicted actors are adults.
 */
import { assertBaseBook, readJson, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-adult-template");
const MINORS = /1[0-7]\s*歲|未成年|國中生|小學生/u;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

describe("adult-template fixture: one book-level gate on a small complete book", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("declares exactly one adult gate, in the premise", () => {
    const premise = readJson(FIXTURE, "settings/premise.json");
    assert.deepEqual(validate(schemas.premise, premise), [], "premise 必須通過自己的 schema");
    assert.equal(premise.sections.adult_profile.adult_only, true);
    assert.equal(premise.sections.adult_profile.content_rating, "r18");
    assert.equal(premise.sections.adult_profile.limits.length, 1, "不插入是唯一硬限制");
    assert.ok(premise.sections.adult_profile.consent_model);
    // no aliases, no compatibility layers: the contract field appears nowhere else.
    // README 是說明文字，不是契約欄位，不列入掃描。
    const hits = walk(FIXTURE).filter((file) => file.endsWith(".json") && readFileSync(file, "utf8").includes("adult_only"));
    assert.deepEqual(hits.map((f) => f.slice(FIXTURE.length + 1)), ["settings/premise.json"],
      "adult_only 只能出現在書籍級 premise 一次");
    for (const file of walk(FIXTURE)) {
      if (file.endsWith("settings/premise.json")) continue;
      const doc = (() => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } })();
      if (!doc) continue;
      assert.equal(doc.sections?.adult_profile, undefined, file);
    }
  });

  it("authors the sexual section on the five adult characters, and only on adults", () => {
    const cards = readdirSync(join(FIXTURE, "settings/characters")).filter((n) => n.endsWith(".json"));
    let withSexual = 0;
    for (const name of cards) {
      const card = readJson(FIXTURE, "settings/characters", name);
      assert.deepEqual(validate(schemas.character, card), [], name);
      assert.ok(card.sections.identity.age >= 18, `${name} 的動作者必須成年`);
      if (!card.sections.sexual) continue;
      withSexual += 1;
      assert.ok(card.sections.sexual.sensitivity.length >= 1, name);
      assert.ok(card.sections.sexual.cues.length >= 1, name);
      for (const item of card.sections.sexual.sensitivity) {
        assert.ok(["known", "subconscious", "denied"].includes(item.awareness), `${name} awareness 是推導值但必須在契約值集內`);
      }
    }
    assert.equal(withSexual, 5, "五張成年角色卡帶作者撰寫的 sexual 段落（工具不產出這層）");
  });

  it("authors world legality and norms without inventing a second gate", () => {
    const world = readJson(FIXTURE, "settings/world/校園場域.json");
    assert.deepEqual(validate(schemas.world, world), []);
    assert.equal(world.sections.legality.public_sex, "banned");
    assert.equal(world.sections.norms.length, 1);
    assert.equal(world.sections.norms[0].enforced_by, "0a014b295abb0a05", "常規的执行者是書內已有派系，不新鑄 id");
    // 場景層沒有第二個年齡檢查
    for (const chapter of readdirSync(join(FIXTURE, "chapters"))) {
      assert.ok(!MINORS.test(readFileSync(join(FIXTURE, "chapters", chapter), "utf8")), chapter);
    }
    for (const name of readdirSync(join(FIXTURE, "outline"))) {
      assert.ok(!MINORS.test(readFileSync(join(FIXTURE, "outline", name), "utf8")), name);
    }
  });

  it("keeps all four repo checkers green on the adult book", () => {
    const run = (cmd, args) => spawnSync(process.execPath, [resolve(cmd), ...args], { encoding: "utf8" });
    const lint = run("packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js", ["--project", FIXTURE, "--strict", "--json"]);
    assert.equal(lint.status, 0, lint.stderr);
    assert.equal(JSON.parse(lint.stdout).summary.errors, 0);
    const sc = run("packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js", ["check", "--book", FIXTURE]);
    assert.equal(sc.status, 0, sc.stdout + sc.stderr);
    const tc = run("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js", ["check", "--project", FIXTURE, "--strict"]);
    assert.equal(tc.status, 0, tc.stdout + tc.stderr);
    for (const kind of ["faction", "world"]) {
      for (const name of readdirSync(join(FIXTURE, ".story/reviews", kind))) {
        const rv = run("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js", ["check", "--review", join(FIXTURE, ".story/reviews", kind, name)]);
        assert.equal(rv.status, 0, rv.stdout + rv.stderr);
      }
    }
  });
});
