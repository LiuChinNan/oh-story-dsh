import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * NPC generation is a seeded pure function of the catalog. These tests cover
 * the extracted module: replay, the adult floor and faction lookup.
 *
 * The second group covers the CLI write lane: an --out inside a book's
 * tracking/personal commits through tracking (personal propose → apply), a
 * mismatched file name is refused, and any other --out stays standalone.
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { generateNpc } = require(`${scripts}/npc-generator.js`);
const { SimError } = require(`${scripts}/story-sim-utils.js`);
const trackingCommit = require(`${scripts}/tracking_commit.js`);
const STORY_SIM = resolve(`${scripts}/story-sim.js`);

const faction = { id: "faction:kendo", slug: "kendo", name: "劍道社" };
const catalog = {
  traits: [
    { id: "brave", name: "勇敢", group: "personality", opposite: null },
    { id: "adult-desire", name: "成人傾向", group: "adult:desire" },
  ],
  skills: [{ id: "sword", name: "劍術", levels: ["basic", "advanced"] }],
  places: [{ id: "place:school" }],
  factions: [faction],
  factionById: new Map([[faction.id, faction]]),
  factionBySlug: new Map([[faction.slug, faction]]),
  desires: [{ id: "belonging", name: "歸屬" }],
  species: [],
};

describe("npc generation", () => {
  it("replays the same person for the same seed", () => {
    assert.deepEqual(generateNpc(catalog, { seed: 5, age: 18 }), generateNpc(catalog, { seed: 5, age: 18 }));
  });

  it("gives every character three measurements regardless of age", () => {
    const minor = generateNpc(catalog, { seed: 5, age: 17 });
    const adult = generateNpc(catalog, { seed: 5, age: 18 });
    assert.equal(typeof minor.body.bust_cm, "number");
    assert.equal(typeof minor.body.waist_cm, "number");
    assert.equal(typeof minor.body.hip_cm, "number");
    assert.equal(typeof adult.body.bust_cm, "number");
  });

  it("never assigns an adult term as a personality trait", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const state = generateNpc(catalog, { seed, age: 18 });
      assert.ok(!state.static_traits.some((entry) => entry.trait_slug === "adult-desire"));
    }
  });

  it("accepts a known faction and refuses an unknown one", () => {
    const state = generateNpc(catalog, { seed: 1, age: 18, faction: "kendo" });
    assert.ok(state.dynamic_traits.some((entry) => entry.kind === "faction-role" && entry.target_id === faction.id));
    assert.throws(() => generateNpc(catalog, { seed: 1, age: 18, faction: "nope" }), SimError);
  });
});

/**
 * npc 的寫入車道（2026-12-24 裁定：tracking 是 tracking/personal 的唯一寫入者）：
 * --out 落在書的 tracking/personal 時一律走 personal propose → apply，
 * 檔名必須等於生成的 character x-tag；書外或 tracking 外的 --out 維持直接寫檔。
 */

function withTempDir(run) {
  // macOS tmpdir is a /var -> /private/var symlink: story-sim compares resolved
  // paths, so the test must work with the real path, not the symlinked one.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "story-sim-npc-")));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A temp book with the structural folders and an initialized tracking checkpoint. */
function withBook(run) {
  return withTempDir((dir) => {
    const book = join(dir, "book");
    for (const name of ["tracking", "settings", "chapters", "outline"]) mkdirSync(join(book, name), { recursive: true });
    trackingCommit.initialize(book, trackingInitDocument());
    return run(book);
  });
}

function runStorySim(args, cwd) {
  return spawnSync(process.execPath, [STORY_SIM, ...args], { cwd, encoding: "utf8" });
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const rows = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) rows.push(...listFiles(file));
    else rows.push(file);
  }
  return rows;
}

describe("npc write lane: tracking owns tracking/personal", () => {
  it("commits --out inside tracking/personal through tracking (manifest row + Review candidate)", () => withBook((book) => {
    // Same seed and name give the same person; read it from stdout first.
    const generated = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18"], book);
    assert.equal(generated.status, 0, generated.stderr);
    const state = JSON.parse(generated.stdout);
    const personalFile = join(book, "tracking", "personal", `${state.character_id}.json`);
    assert.equal(existsSync(personalFile), false);

    const written = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18", "--out", personalFile], book);
    assert.equal(written.status, 0, written.stderr);
    assert.match(written.stdout, /tracking 提案/u);
    assert.ok(existsSync(personalFile));

    // The checkpoint manifest registers the personal entry.
    const checkpoint = JSON.parse(readFileSync(join(book, "tracking", "_tracking-state.json"), "utf8"));
    assert.ok(checkpoint.manifest.some((row) => row.path === `personal/${state.character_id}.json`));

    // A Review candidate exists in a ledger for this character.
    const ledgers = listFiles(join(book, ".story", "reviews")).filter((file) => file.endsWith(".json"));
    assert.ok(ledgers.length >= 1, "personal 提案要留下 Review 帳本");
    const candidate = ledgers.find((file) => readFileSync(file, "utf8").includes(`personal:p`));
    assert.ok(candidate, "Review 帳本要有 personal 候選");
    const ledger = JSON.parse(readFileSync(candidate, "utf8"));
    assert.ok(ledger.candidates.some((entry) => entry.content?.character_id === state.character_id));

    // The projected file equals the generated state plus through_chapter 0.
    const onDisk = JSON.parse(readFileSync(personalFile, "utf8"));
    assert.deepEqual(onDisk, { ...state, through_chapter: 0 });

    // Idempotent: the same person again does not re-propose.
    const again = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18", "--out", personalFile], book);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /既有內容未變/u);
  }));

  it("refuses a --out file name that does not match the generated x-tag", () => withBook((book) => {
    const generated = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18"], book);
    assert.equal(generated.status, 0, generated.stderr);
    const state = JSON.parse(generated.stdout);

    // A valid x-tag that is not this character's id.
    const wrongTag = join(book, "tracking", "personal", "0000000000000000.json");
    const wrong = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18", "--out", wrongTag], book);
    assert.equal(wrong.status, 2, wrong.stdout + wrong.stderr);
    assert.match(wrong.stderr, /檔名必須是角色 x-tag 檔/u);
    assert.equal(existsSync(wrongTag), false);

    // Not an x-tag at all.
    const plain = join(book, "tracking", "personal", "lin-qinghe.json");
    const rejected = runStorySim(["npc", "--seed", "7", "--name", "林清禾", "--age", "18", "--out", plain], book);
    assert.equal(rejected.status, 2, rejected.stdout + rejected.stderr);
    assert.match(rejected.stderr, /檔名必須是角色 x-tag 檔/u);
    assert.equal(existsSync(plain), false);

    assert.equal(existsSync(join(book, ".story", "reviews")), false, "拒絕時不能留帳本");
  }));

  it("keeps --out outside tracking/personal as a standalone write", () => withTempDir((dir) => {
    const target = join(dir, "npc-draft.json");
    const run = runStorySim(["npc", "--seed", "3", "--age", "18", "--out", target], dir);
    assert.equal(run.status, 0, run.stderr);
    const written = JSON.parse(readFileSync(target, "utf8"));
    assert.equal(written.through_chapter, undefined, "書外生成不加 through_chapter");
    assert.equal(existsSync(join(dir, "tracking")), false, "書外 --out 不建立 tracking");
  }));
});
