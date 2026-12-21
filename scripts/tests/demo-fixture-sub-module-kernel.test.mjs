import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The kernel module on a complete small book: identity, time and reference
 * primitives. Every x-tag id in this fixture is what mintXTag mints for the
 * documented slug or position — including the world law ids, which the base
 * book carried as hand-typed hex and this fixture re-mints with the same rule
 * story-proposal's proposal-accept.js uses. Inline <x-tag> markup resolves
 * inside the fixture only, and every logical reference is grammar-checked
 * against the kernel fragments and resolved against the fixture's own id set.
 * Nothing here binds to a core $def that does not exist: kernel fragments live
 * in oh-story/core/v1, everything else in its own module fragment.
 */
import { assertBaseBook, readJson } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-kernel");
const refs = { ...reqRefs() };
function reqRefs() {
  // the same schema registry the shared helper builds, for kernel fragments
  const helper = require("node:module").createRequire(resolve("scripts/tests/helpers/sub-book.mjs"));
  const jsonSchema = helper(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
  const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
  const out = jsonSchema.loadSchemaDirectory(SHARED);
  out["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
  return { jsonSchema, out };
}
const core = refs.out["oh-story/core/v1"];
const validateIn = (root, definition, value) => refs.jsonSchema.validate(definition, value, root, "$", refs.out);
const kernel = (name) => {
  const def = core.$defs[name];
  assert.ok(def, `core.\$defs.${name} must exist: kernel owns it`);
  return def;
};

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-kernel-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const jsonDocs = (root, sub) =>
  readdirSync(join(root, sub))
    .filter((n) => n.endsWith(".json"))
    .map((n) => [n, readJson(root, sub, n)]);

/** Walk every string in a document: ids, logical refs and inline <x-tag> markup. */
const XTAG = /^[0-9a-f]{16}$/u;
const REFLIKE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*:[^\s"“”、，。)）/\\]+$/u;
const INLINE = /<x-tag id="([0-9a-f]{16})" type="([a-z-]+)"(?: subtype="[a-z_]+")?>/gu;
function scanStrings(value, onString) {
  if (typeof value === "string") return onString(value);
  if (Array.isArray(value)) return value.forEach((v) => scanStrings(v, onString));
  if (value && typeof value === "object") return Object.values(value).forEach((v) => scanStrings(v, onString));
  return undefined;
}

function survey(root) {
  const ids = new Set();
  const refsFound = [];
  const inline = [];
  const files = [];
  for (const sub of ["settings/characters", "settings/factions", "settings/world", "tracking/characters", "tracking/timeline", "tracking/foreshadow", ".story/reviews/faction", ".story/reviews/world"]) {
    for (const [name, doc] of jsonDocs(root, sub)) files.push([`${sub}/${name}`, doc]);
  }
  for (const dir of ["settings/world/chronicle", "outline"]) {
    for (const name of readdirSync(join(root, dir))) if (name.endsWith(".json")) files.push([`${dir}/${name}`, readJson(root, dir, name)]);
  }
  for (const [rel, doc] of files) {
    scanStrings(doc, (value) => {
      if (XTAG.test(value)) ids.add(value);
      if (REFLIKE.test(value)) refsFound.push({ where: rel, value });
      INLINE.lastIndex = 0;
      let m;
      while ((m = INLINE.exec(value))) inline.push({ where: rel, id: m[1], type: m[2] });
    });
  }
  return { ids, refs: refsFound, inline };
}

/** The entity identities a reference may point at: documents, ledger entries, law rows, ledgers. */
function entityIds(root) {
  const entities = new Set();
  const subdirs = ["settings/characters", "settings/factions", "settings/world", "tracking/characters", "tracking/timeline", "tracking/foreshadow", ".story/reviews/faction", ".story/reviews/world"];
  for (const sub of subdirs) {
    for (const [name, doc] of jsonDocs(root, sub)) {
      entities.add(name.replace(/\.json$/, ""));
      entities.add(doc.id);
      for (const law of doc.sections?.laws ?? []) entities.add(law.id);
    }
  }
  return entities;
}

/** Fields whose declared type is a cross-file x-tag reference (kernel XTagId). */
const REF_FIELDS = new Set(["target_id", "enforced_by", "character_id", "item_id", "species_id", "parent_id"]);
function refFields(root) {
  const found = [];
  for (const sub of ["settings/characters", "settings/factions", "settings/world", "tracking/characters"]) {
    for (const [name, doc] of jsonDocs(root, sub)) {
      scanStrings(doc, () => undefined);
      const walk = (value, where) => {
        if (Array.isArray(value)) return value.forEach((v) => walk(v, where));
        if (value && typeof value === "object") {
          for (const [key, inner] of Object.entries(value)) {
            if (REF_FIELDS.has(key) && XTAG.test(inner)) found.push({ where: `${sub}/${name}`, key, value: inner });
            walk(inner, where);
          }
        }
      };
      walk(doc, `${sub}/${name}`);
    }
  }
  return found;
}

describe("kernel fixture: every identity, date and reference is a kernel primitive", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("mints all thirteen settings-document ids from their slug or display name, never by hand", () => {
    const namedBy = {
      "settings/characters": (doc) => doc.sections.identity.name,
      "settings/factions": (doc, name) => name.replace(/\.json$/, ""),
      "settings/world": (doc, name) => name.replace(/\.json$/, ""),
    };
    let seen = 0;
    for (const [sub, seedOf] of Object.entries(namedBy)) {
      for (const [name, doc] of jsonDocs(FIXTURE, sub)) {
        const stem = name.replace(/\.json$/, "");
        const keyPath = { "settings/characters": "characters.id", "settings/factions": "factions.id", "settings/world": "world.id" }[sub];
        if (sub === "settings/characters" && doc.sections.identity?.name === doc.id && doc.sections.identity.slug === undefined) {
          // the one character the sources never name keeps its own x-tag as name
          assert.equal(doc.id, stem, `${sub}/${name}: 無名角色的檔名與名字就是它的 x-tag`);
        } else {
          assert.equal(doc.id, mintXTag(keyPath, seedOf(doc, name)), `${sub}/${name}: id 必須是配發的`);
          assert.equal(mintXTag(keyPath, seedOf(doc, name)), doc.id);
        }
        assert.deepEqual(validateIn(core, kernel("XTagId"), doc.id), [], doc.id);
        seen += 1;
      }
    }
    assert.equal(seen, 13, "七張角色卡、三個派系、三個世界觀條目");
  });

  it("mints all forty ledger-entry ids from the entry slug", () => {
    const byDir = {
      "tracking/timeline": "timeline.id",
      "tracking/foreshadow": "promises.id",
    };
    let entries = 0;
    for (const [sub, keyPath] of Object.entries(byDir)) {
      for (const [name, doc] of jsonDocs(FIXTURE, sub)) {
        assert.equal(doc.id, name.replace(/\.json$/, ""), `${sub}/${name}: 檔名就是 x-tag`);
        assert.equal(doc.id, mintXTag(keyPath, doc.slug), `${doc.slug} 的 id 是配發的`);
        entries += 1;
      }
    }
    const cardsById = new Map(jsonDocs(FIXTURE, "settings/characters").map(([, doc]) => [doc.id, doc]));
    for (const [name, doc] of jsonDocs(FIXTURE, "tracking/characters")) {
      assert.equal(doc.id, name.replace(/\.json$/, ""));
      const card = cardsById.get(doc.id);
      assert.ok(card, `${doc.id}: 每位在册角色都要有設定卡`);
      const slug = card.sections.identity.slug ?? card.id;
      if (card.sections.identity.slug === undefined) {
        assert.equal(card.sections.identity.name, doc.id, `${name}: 無名角色的名字就是它的 x-tag`);
      } else {
        assert.equal(doc.id, mintXTag("characters.id", card.sections.identity.name), `${name}: 角色條目與設定卡同一身分（名字是配發種子）`);
      }
      assert.ok(slug, "有名字的卡都要有可讀 slug");
      entries += 1;
    }
    assert.equal(entries, 40, "7 角色條目＋19 事件＋14 伏筆");
  });

  it("re-mints every world law id with the tool's own positional rule", () => {
    let laws = 0;
    for (const [, doc] of jsonDocs(FIXTURE, "settings/world")) {
      (doc.sections.laws ?? []).forEach((law, index) => {
        assert.equal(
          law.id,
          mintXTag("world.laws.id", `${doc.id}:law-${index + 1}`),
          "law id 必须由 proposal-accept 的同一条规则配发，不是手写 hex"
        );
        laws += 1;
      });
    }
    assert.equal(laws, 8, "三個世界觀條目各有法律列");
  });

  it("keeps every inline x-tag resolvable inside the fixture", () => {
    const { ids, inline } = survey(FIXTURE);
    assert.equal(inline.length, 2, "兩處內嵌身分：新增事件與新增角色");
    for (const item of inline) assert.ok(ids.has(item.id), `${item.where}: ${item.id} 必須在本書的 x-tag 全集裡`);
    // negative control: a well-formed but absent tag is caught by the resolver
    const dir = copyFixture();
    const path = join(dir, "settings/world/都市伝説.json");
    const doc = readJson(dir, "settings/world", "都市伝説.json");
    doc.sections.notes.text += `<x-tag id="0000000000000000" type="event">不存在的識別</x-tag>`;
    writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
    const moved = survey(dir);
    assert.equal(moved.inline.length, 3);
    assert.ok(moved.inline.some((item) => !moved.ids.has(item.id)), "改壞的内嵌 id 会被点名");
  });

  it("grammar-checks and resolves every logical reference", () => {
    const { refs: found, ids } = survey(FIXTURE);
    assert.equal(found.length, 45, "45 條邏輯參照：39 character、2 review、1 faction、1 world、1 plot-event、1 fact");
    const kinds = {};
    for (const { value } of found) {
      const kind = value.split(":")[0];
      kinds[kind] = (kinds[kind] || 0) + 1;
      if (kind === "character") {
        assert.deepEqual(validateIn(core, kernel("CharacterRef"), value), [], value);
      } else {
        assert.deepEqual(validateIn(core, kernel("Ref"), value), [], value);
      }
    }
    assert.deepEqual(kinds, { character: 39, review: 2, faction: 1, world: 1, "plot-event": 1, fact: 1 });
    for (const { value } of found) {
      const [, target] = [value.split(":")[0], value.slice(value.indexOf(":") + 1)];
      if (!XTAG.test(target)) continue; // 名字索引（participants）與卷内 event 槽位另查
      assert.ok(ids.has(target), `${value}: 參照目標必須在本書的 x-tag 全集裡`);
    }
    for (const kind of ["faction", "world"]) {
      for (const [name, doc] of jsonDocs(FIXTURE, `.story/reviews/${kind}`)) {
        assert.equal(name, `${doc.id}.json`, "帳本檔名就是帳本 id");
        const target = doc.subject.slice(doc.subject.indexOf(":") + 1);
        assert.ok(XTAG.test(target) && ids.has(target), `${doc.subject}: 帳本主體必須是本書的設定身分`);
      }
    }
    // x-tag-typed reference fields resolve against the entity set, not against "any hex on disk"
    const entities = entityIds(FIXTURE);
    const hexRefs = refFields(FIXTURE);
    assert.deepEqual(
      [...new Set(hexRefs.map((r) => `${r.where}#${r.key}`))].sort(),
      ["settings/characters/kirisaki-minatsu.json#target_id", "settings/factions/broadcast-club.json#enforced_by"],
      "兩條以 x-tag 指名對方的欄位"
    );
    for (const ref of hexRefs) assert.ok(entities.has(ref.value), `${ref.where}#${ref.key}: ${ref.value} 必須是本書的設定身分`);
    const dir = copyFixture();
    const doc = readJson(dir, "settings/factions", "broadcast-club.json");
    doc.sections.norms[0].enforced_by = "0000000000000000";
    writeFileSync(join(dir, "settings/factions", "broadcast-club.json"), `${JSON.stringify(doc, null, 2)}\n`);
    assert.equal(refFields(dir).filter((r) => !entityIds(dir).has(r.value)).length, 1, "改成本書沒有的 x-tag，會被點名");
  });

  it("accepts the book's story-time shapes and refuses invented precision", () => {
    const sequence = readJson(FIXTURE, "outline", "sequence-001.json");
    assert.equal(sequence.timeline.length, 5);
    for (const row of sequence.timeline) {
      assert.deepEqual(validateIn(core, kernel("TimeSpan"), row.span), [], row.span.qualifier);
      assert.match(row.span.qualifier, /^第(9|10|11|12|13)章$/u);
    }
    for (const bad of ["2029-13", "2029-0", "29-05", "2029/05"]) {
      assert.ok(validateIn(core, kernel("StoryDate"), bad).length > 0, `${bad} 不是合法的 story date`);
    }
    for (const good of ["2029", "2029-05", "2029-05-21", "2029-Q2"]) {
      assert.deepEqual(validateIn(core, kernel("StoryDate"), good), [], good);
    }
    assert.ok(validateIn(core, kernel("ChapterMark"), -1).length > 0, "章節刻度不負");
    assert.ok(validateIn(core, kernel("Slug"), "霧崎千夏").length > 0, "slug 不放顯示名");
  });

  it("binds fragments to the module that owns them", () => {
    assert.equal(core.$defs["Character.Profile"], undefined, "kernel 沒有 Character.Profile，別往 core 找");
    assert.ok(refs.out["oh-story/module/character/v1"].$defs["Character.Profile"], "character 模組片段才有");
    for (const name of ["XTagId", "Ref", "CharacterRef", "Slug", "StoryDate", "TimeSpan", "ChapterMark", "Percent", "Age", "Awareness", "Visibility", "Status"]) {
      assert.ok(core.$defs[name], `kernel 片段 ${name} 必須存在`);
    }
  });

  it("counts the identity surface so a future trim fails", () => {
    const { ids, refs: found, inline } = survey(FIXTURE);
    assert.equal(ids.size, 56, "本書 x-tag 全集");
    assert.equal(found.length, 45);
    assert.equal(inline.length, 2);
    assert.equal(jsonDocs(FIXTURE, "tracking/characters").length, 7);
    assert.equal(jsonDocs(FIXTURE, "tracking/timeline").length, 19);
    assert.equal(jsonDocs(FIXTURE, "tracking/foreshadow").length, 14);
  });
});
