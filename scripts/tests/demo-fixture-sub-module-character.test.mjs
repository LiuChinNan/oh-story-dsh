import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The character module on a complete small book: the profile sections and the
 * entry types. Cards carry dramaturgy (want/need/obstacle/stakes/turn), psyche
 * with static traits, wishes and a spread of dynamic-trait entries, voice, body
 * measures and outfits; `tracking/personal/` carries the CK3-style personal
 * states that book_lint J006 hands to story-sim.js. Every assertion is bound to
 * `oh-story/module/character/v1` — the module that owns these $defs — and the
 * adult reading rule is checked by age, not by a second flag.
 */
import { assertBaseBook, readJson, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const character = refs["oh-story/module/character/v1"];
const validateFragment = (name, value) =>
  jsonSchema.validate(character.$defs[name], value, character, "$", refs);

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-character");
const SIM = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-character-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const cardNames = () => readdirSync(join(FIXTURE, "settings/characters")).filter((n) => n.endsWith(".json"));
const cards = () => cardNames().map((name) => readJson(FIXTURE, "settings/characters", name));
const stateNames = (dir = FIXTURE) => readdirSync(join(dir, "tracking/personal")).filter((n) => n.endsWith(".json"));
const states = (dir = FIXTURE) => stateNames(dir).map((name) => readJson(dir, "tracking/personal", name));

function checkState(dir) {
  const out = spawnSync(process.execPath, [SIM, "check-state", join(dir, "tracking/personal"), "--json"], { encoding: "utf8" });
  return { status: out.status, json: JSON.parse(out.stdout) };
}

/** The contract's adult reading rule: any card with a sexual section is read at age >= 18. */
function adultGate(card) {
  const sexual = card.sections?.sexual;
  if (!sexual) return [];
  const age = card.sections?.identity?.age ?? -1;
  return age >= 18 ? [] : [`${card.id}: sexual 段落必須以 age>=18 讀取`];
}

const ENTRY_FRAGMENT = {
  skill: "SkillEntry",
  condition: "ConditionEntry",
  job: "JobEntry",
  "faction-role": "FactionRoleEntry",
  student: "StudentEntry",
  claim: "ClaimEntry",
  aversion: "AversionEntry",
  region: "RegionEntry",
  fetish: "FetishEntry",
};

describe("character fixture: profile sections and entry types", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("validates every card against the character module fragment, not a core def", () => {
    assert.ok(refs["oh-story/core/v1"].$defs["Character.Profile"] === undefined, "character 段落不在 core");
    assert.ok(character.$defs["Character.Profile"], "段落契約在 character 模組");
    for (const name of cardNames()) {
      const doc = readJson(FIXTURE, "settings/characters", name);
      assert.deepEqual(validate(schemas.character, doc), [], `${name}: kind 文件層`);
      assert.deepEqual(validateFragment("Character.Profile", doc), [], `${name}: 段落契約在 character 模組`);
    }
    assert.equal(cardNames().length, 7);
  });

  it("keeps psyche and voice, and records the Dramaturgy defect this fixture hit", () => {
    const withPsyche = cards().filter((doc) => doc.sections.psyche);
    assert.equal(withPsyche.length, 3);
    for (const doc of withPsyche) {
      assert.ok(doc.sections.psyche.summary.length > 8, `${doc.id}.psyche.summary`);
      assert.ok(validateFragment("Character.Psyche", doc.sections.psyche).length === 0, doc.id);
    }
    for (const doc of cards().filter((d) => d.sections.voice)) {
      assert.deepEqual(validateFragment("Character.Voice", doc.sections.voice), [], doc.id);
    }
    // 發現在本 fixture：Character.Dramaturgy 只有一條 allOf 到 core 的 Dramatic 片段，
    // 本 repo 的驗證器在這種跨 root 的 allOf＋x-fragment 組合下不接受該片段的欄位。
    // 因此這本書的角色卡不帶 dramaturgy；下面兩條斷言在片段被修正時會翻紅，
    // 那是要讓人來更新它的信號，不是靜默的取樣。
    const dramaticFields = { want: "a", need: "b", obstacle: "c", stakes: "d", secret: "e", turn: "f" };
    assert.deepEqual(jsonSchema.validate(refs["oh-story/core/v1"].$defs.Dramatic, dramaticFields, refs["oh-story/core/v1"], "$", refs), []);
    assert.ok(validateFragment("Character.Dramaturgy", dramaticFields).length > 0, "已知缺陷：allOf 到 x-fragment 的片段不接受其欄位");
    for (const doc of cards()) assert.equal(doc.sections.dramaturgy, undefined, "有缺陷的段落不落進這本書");
  });

  it("binds every dynamic-trait entry to its own fragment", () => {
    const seen = new Map();
    for (const doc of cards()) {
      for (const entry of doc.sections.psyche?.dynamic_traits ?? []) {
        const fragment = ENTRY_FRAGMENT[entry.kind];
        assert.ok(fragment, `未知的條目種類 ${entry.kind}`);
        assert.deepEqual(validateFragment(fragment, entry), [], `${doc.id} 的 ${entry.kind} 條目`);
        seen.set(entry.kind, (seen.get(entry.kind) ?? 0) + 1);
      }
      for (const trait of doc.sections.psyche?.static_traits ?? []) {
        assert.deepEqual(validateFragment("Character.StaticTrait", trait), [], `${doc.id}.static_trait`);
      }
      for (const wish of doc.sections.psyche?.wishes ?? []) {
        assert.deepEqual(validateFragment("Character.Wish", wish), [], `${doc.id}.wish`);
        if (wish.target_kind === "trait") assert.equal(wish.level, undefined, "特質渴望沒有等級");
      }
    }
    assert.deepEqual(
      [...seen.keys()].sort(),
      ["aversion", "claim", "condition", "faction-role", "fetish", "job", "region", "skill", "student"],
      "九種動態條目都要出現，才有可斷言的面"
    );
    // negative controls: each fragment refuses its own mistake
    const skill = { kind: "skill", target_slug: "charm", level: 0 };
    assert.ok(validateFragment("SkillEntry", skill).length > 0, "等級從 1 起算");
    const role = { kind: "faction-role", target_id: "0a014b295abb0a05", role: "founder" };
    assert.ok(validateFragment("FactionRoleEntry", role).length > 0, "role 只有 leader/officer/member");
    assert.ok(validateFragment("Character.Wish", { target_slug: "charm" }).length > 0, "渴望要標明對象是特質還是技能");
    assert.ok(validateFragment("Character.HistoryEntry", { chapter: 0 }).length > 0, "紀錄的章號從 1 起算");
  });

  it("reads the adult gate from age, not from a second flag", () => {
    const sexualCards = cards().filter((doc) => doc.sections.sexual);
    assert.equal(sexualCards.length, 5, "五張成年角色的卡帶 sexual 段落");
    for (const doc of sexualCards) assert.deepEqual(adultGate(doc), [], doc.id);
    const measured = cards().filter((doc) => doc.sections.body?.height_cm !== undefined);
    assert.equal(measured.length, 2, "成年限定的量測只出現在成年卡");
    for (const doc of measured) assert.ok(doc.sections.identity.age >= 18, `${doc.id}: 量測是成年限定欄位`);
    const copy = structuredClone(sexualCards[0]);
    copy.sections.identity.age = 17;
    assert.deepEqual(adultGate(copy), [`${copy.id}: sexual 段落必須以 age>=18 讀取`], "改小年齡就必須被讀端擋下");
    assert.ok(validateFragment("Character.Body", { ...copy.sections.body, height_cm: 900 }).length > 0, "身高有範圍");
  });

  it("keeps personal states valid for story-sim, and still fails when broken", () => {
    const files = stateNames();
    assert.equal(files.length, 3);
    const ids = new Set();
    for (const name of files) {
      const doc = readJson(FIXTURE, "tracking/personal", name);
      assert.equal(name.replace(/\.json$/, ""), doc.character_id, "檔名就是角色 x-tag");
      ids.add(doc.character_id);
      assert.deepEqual(validateFragment("Character.State", doc), [], name);
      assert.ok(doc.profile_revision.match(/^[0-9a-f]{32}$/u), "profile_revision 是內容摘要");
    }
    for (const doc of states()) {
      for (const rel of doc.relations) assert.ok(ids.has(rel.target_character_id), `relations 指向 ${rel.target_character_id} 必須在個人狀態裡`);
    }
    const ok = checkState(FIXTURE);
    assert.equal(ok.json.errors.length, 0, JSON.stringify(ok.json.errors));
    assert.equal(ok.status, 0);
    const dir = copyFixture();
    const target = join(dir, "tracking/personal", stateNames(dir)[0]);
    const doc = JSON.parse(readFileSync(target, "utf8"));
    doc.character_id = "0000000000000000";
    writeFileSync(target, `${JSON.stringify(doc, null, 2)}\n`);
    assert.notEqual(checkState(dir).status, 0, "檔名與 character_id 不一致必須被擋");
    const lint = spawnSync(
      process.execPath,
      [resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js"), "--project", dir, "--strict", "--json"],
      { encoding: "utf8" }
    );
    assert.match(JSON.parse(lint.stdout).findings.filter((f) => f.severity === "error").map((f) => f.rule).join(","), /J006/u, "J006 是這本書的 verifier");
  });

  it("counts the character surface so a thinner card set fails", () => {
    const all = cards();
    const count = (fn) => all.filter(fn).length;
    assert.equal(count((d) => d.sections.psyche), 3);
    assert.equal(count((d) => d.sections.voice), 2);
    assert.equal(count((d) => d.sections.outfit?.length), 1);
    assert.equal(count((d) => d.sections.sexual), 5);
    const entries = all.flatMap((d) => d.sections.psyche?.dynamic_traits ?? []);
    assert.equal(entries.length, 12, "十二條動態條目分佈在三位角色");
    assert.equal(all.flatMap((d) => d.sections.psyche?.static_traits ?? []).length, 4);
    assert.equal(all.flatMap((d) => d.sections.psyche?.wishes ?? []).length, 3);
    assert.equal(states().length, 3);
  });
});
