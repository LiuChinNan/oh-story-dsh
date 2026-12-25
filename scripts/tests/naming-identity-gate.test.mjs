import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import {
  IDENTITY_FLAGS,
  arrayIdentityEntries,
  classifyIdentity,
  identityEntries,
  identityFlags,
  readSchemas,
  summarizeIdentities,
} from "../audit-schema-naming.mjs";

/**
 * 身分命名的門檻測試。fixture 群組在 scripts/tests/fixtures/schema-naming/：
 * 每個檔案是一個情境群（形狀、旗標、文件、清單），測資與斷言分開，新增情境只加資料。
 *
 * 真實樹的部分是一條政策鎖，不是行為 TDD：後綴不得承諾錯的身分，而且每個裸 id
 * 都必須登記。它不是「審計乾淨」的證明；audit 的 EXEMPT 與聚合仍會漏掉東西。
 */

const fixture = (name) =>
  JSON.parse(readFileSync(resolve("scripts/tests/fixtures/schema-naming", `${name}.json`), "utf8"));

const asRows = (entries) => entries.map((entry) => [entry.name, entry.identity]).sort();

describe("fixture group: identity shapes", () => {
  const schema = fixture("identity-shapes");
  const entries = identityEntries([{ schema, kind: "identity-shapes", file: "identity-shapes.json" }]);

  it("classifies every identity-carrying property and leaves the rest out", () => {
    assert.deepEqual(asRows(entries), [
      ["concept_id", "x-tag"],
      ["holder_id", "ref"],
      ["id", "x-tag"],
      ["note_id", "identifier"],
      ["place_id", "slug"],
      ["pov_slug", "x-tag"],
      ["view_ref", "slug"],
      ["wrapped_slug", "slug"],
    ]);
  });

  it("keeps a list-typed property out of the single-identity rows", () => {
    assert.equal(entries.some((entry) => entry.name === "present_ids"), false);
    const lists = arrayIdentityEntries([{ schema, kind: "identity-shapes", file: "identity-shapes.json" }]);
    assert.deepEqual(asRows(lists), [["present_ids", "ref"]]);
  });
});

describe("fixture group: naming flags", () => {
  const cases = fixture("naming-flags").cases;

  it("covers every flag the module can raise", () => {
    const covered = new Set(cases.flatMap((entry) => entry.flags));
    assert.deepEqual([...covered].sort(), Object.keys(IDENTITY_FLAGS).sort());
  });

  for (const entry of cases) {
    it(entry.case, () => {
      assert.deepEqual(identityFlags(entry.name, entry.identity), entry.flags);
    });
  }
});

describe("fixture group: document shapes", () => {
  const { own_identity: schema, expected } = fixture("document-shapes");

  it("tells a document's own identity from the references it holds", () => {
    for (const [name, identity] of Object.entries(expected)) {
      assert.equal(classifyIdentity(schema.properties[name]), identity, name);
    }
  });
});

describe("fixture group: lists", () => {
  const schema = fixture("lists");

  it("reads the item identity of each list property", () => {
    const rows = arrayIdentityEntries([{ schema, kind: "lists", file: "lists.json" }]);
    assert.deepEqual(asRows(rows), [
      ["place_ids", "slug"],
      ["present_ids", "ref"],
      ["tags", "x-tag"],
    ]);
  });
});

describe("real tree: identity naming policy", () => {
  const entries = identityEntries(readSchemas());
  const report = summarizeIdentities(entries);

  it("never lets a suffix promise the wrong identity", () => {
    const wrong = report.flags.filter((flag) => flag.flag !== "bare_id_reference");
    assert.deepEqual(wrong, [], "後綴與身分不一致：_id 必須是實體、_slug 必須是詞彙、_ref 必須是邏輯引用");
  });

  it("keeps every bare id site registered", () => {
    const sites = [...new Set(
      entries
        .filter((entry) => entry.name === "id" && ["x-tag", "slug", "ref"].includes(entry.identity))
        .map((entry) => `${entry.kind}#${entry.path}`),
    )].sort();
    assert.deepEqual(sites, [...BARE_ID_SITES].sort());
  });
});

/**
 * 裸 id 的完整清單。`_id`／`_slug` 後綴才承諾身分；裸 id 只准用在自己的身分上。
 * 新增一項就是一次決定：是文件自己的 id、型別定義自己的 id，還是引用別人的戳記。
 * 戳記（同一物件還有 revision）是已知債務：分鏡 id 目前是 Slug，等它領 x-tag 後改 storyboard_id。
 */
const BARE_ID_SITES = [
  // 文件根層自己的 id。
  "concept#id",
  "sequence#id",
  "storyboard#id",
  // $defs 型別自己的 id：實體（x-tag）或詞彙（slug）的身分。
  "world.module#$defs.Calendar.Event.id",
  "review.module#$defs.Candidate.Accepted.id",
  "review.module#$defs.Candidate.id",
  "review.module#$defs.Candidate.Rejected.id",
  "review.module#$defs.RawInput.id",
  "review.module#$defs.Review.Decision.id",
  "character.module#$defs.Character.Garment.id",
  "character.module#$defs.Character.HoldingResource.id",
  "character.module#$defs.Character.Outfit.id",
  "character.module#$defs.Character.Profile.id",
  "simulation.module#$defs.Decision.id",
  "simulation.module#$defs.Desire.id",
  "social.module#$defs.Faction.id",
  "intimacy.module#$defs.Intimacy.Axis.id",
  "intimacy.module#$defs.Intimacy.Profile.id",
  "world.module#$defs.Item.id",
  "world.module#$defs.Place.id",
  "review.module#$defs.Review.Document.id",
  "simulation.module#$defs.Scale.id",
  "simulation.module#$defs.Sim.Event.id",
  "simulation.module#$defs.Sim.EventOption.id",
  "simulation.module#$defs.Skill.id",
  "world.module#$defs.Species.id",
  "simulation.module#$defs.Trait.id",
  // 巢狀物件自己的 id。
  "sequence#$defs.Sequence.Scene.id",
  "storyboard#$defs.Storyboard.Scene.id",
  // Scoped collection keys inside one parent document: readable Slugs, not global entities.
  "character.module#$defs.Character.CueEntry.id",
  "character.module#$defs.Character.SenseEntry.id",
  "core#$defs.Question.id",
  "narrative.module#$defs.Trigger.id",
  "social.module#$defs.Norm.id",
  "social.module#$defs.Religion.Faith.id",
  "social.module#$defs.Title.Document.id",
  "social.module#$defs.Title.id",
  // 設定文件的根身分：faction 已是 x-tag 實體。
  "faction#id",
  "tracking-faction#id",
  "tracking-religion#id",
  "tracking-world#id",
  "tracking-character#id",
  "tracking-promise#id",
  "tracking-event#id",
  "world#id",
  "world#$defs.World.AdultInstitution.id",
  "world#$defs.World.AdultPlace.id",
  "world#$defs.World.Law.id",
  "world#$defs.World.Mechanic.id",
];
