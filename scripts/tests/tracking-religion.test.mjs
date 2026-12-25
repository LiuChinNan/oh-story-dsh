import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const SHARED_DATA = resolve("packages/knowledge/oh-story/shared/references/data");
const CORE = JSON.parse(readFileSync(resolve(SHARED_DATA, "core.schema.json"), "utf8"));
const SOCIAL = JSON.parse(readFileSync(resolve(SHARED_DATA, "social.module.schema.json"), "utf8"));
const CHARACTER = JSON.parse(readFileSync(resolve(SHARED_DATA, "character.module.schema.json"), "utf8"));
const TRACKING_RELIGION = JSON.parse(readFileSync(resolve(DATA, "tracking-religion.schema.json"), "utf8"));
const SETTINGS_RELIGION = JSON.parse(readFileSync(resolve(DATA, "settings-religion.schema.json"), "utf8"));
const REFS = { ...jsonSchema.loadSchemaDirectory(SHARED_DATA), "oh-story/core/v1": CORE };

const check = (schema, document) => jsonSchema.validate(schema, document, schema === CHARACTER ? CHARACTER : SOCIAL, "$", REFS);

const RELIGION_ID = "3333333333333333";
const FAITH_A = "aaaaaaaaaaaaaaaa";
const FAITH_B = "bbbbbbbbbbbbbbbb";
const FAITH_OTHER = "ffffffffffffffff";
const HOLDER = "cccccccccccccccc";
const PLACE = "dddddddddddddddd";
const EXCOMMUNICATED = "eeeeeeeeeeeeeeee";

const SNAPSHOT = {
  faiths: [FAITH_A, FAITH_B],
  stance: { [`${FAITH_A}:${FAITH_B}`]: "hostile" },
  converted_place_ids: [PLACE],
  offices: { high_priest: HOLDER },
  excommunications: [EXCOMMUNICATED],
};

const SETTINGS_DOCUMENT = {
  schema_version: 1,
  kind: "religion",
  religion_id: RELIGION_ID,
  slug: "antqueen-cult",
  sections: {
    faiths: [
      {
        id: FAITH_A,
        slug: "antqueen-orthodoxy",
        name: "蟻后正統",
        stance: { [FAITH_B]: "astray" },
        diction: { high_god: "蟻后：神圣母体，场景以蟻后尊号称之。" },
        tenets: ["蟻后為唯一神聖源頭。"],
        rites: ["夏越大祓：以祝詞確認归属。"],
        conditions: "講存續須有女性氏族擔保人。",
      },
    ],
    diction: { house_of_worship: "蟻巢聖殿：集會與祭儀之地。" },
    tenets: ["不服從者須受試煉。"],
    rites: ["入教禮：以香油記名。"],
    conditions: "不入政治議程，不碰乳汁經濟。",
  },
};

const FAITH_PROFILE = {
  faith_id: FAITH_A,
  devotion: "devout",
  virtue: { charity: { weight: 30, scale: 1.5, note: "施粥不問回報。" } },
  sin: { pride: { weight: 25, scale: 1.2, note: "拒不承認外力。" } },
};

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-religion-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function draft(book) {
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "信仰立場浮現";
  document.context.position.story_time = "第一天";
  document.context.position.scene = "聖殿";
  return document;
}

function checkpointOf(book) {
  return JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
}

describe("tracking religion: first-class tracking part", () => {
  it("commits religion_snapshots through the faction-symmetric path", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const document = draft(book);
    document.religion_snapshots = { [RELIGION_ID]: JSON.parse(JSON.stringify(SNAPSHOT)) };
    trackingCommit.applyTransaction(book, document);

    const checkpoint = checkpointOf(book);
    const row = checkpoint.manifest.find((item) => item.kind === "tracking-religion");
    assert.ok(row, "checkpoint manifest must include tracking-religion");
    assert.equal(row.path, `religions/${RELIGION_ID}.json`);
    assert.equal(row.id, RELIGION_ID);
    const file = join(book, "tracking", row.path);
    assert.ok(existsSync(file));
    const entry = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(entry.kind, "tracking-religion");
    assert.equal(entry.origin, "tracking-commit");
    assert.equal(entry.id, RELIGION_ID);
    assert.equal(checkpoint.religions, undefined);

    assert.deepEqual(trackingCommit.loadState(book).religions[RELIGION_ID], SNAPSHOT);
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("splits and rejoins religion fragments exactly", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const document = draft(book);
    document.religion_snapshots = { [RELIGION_ID]: JSON.parse(JSON.stringify(SNAPSHOT)) };
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);
    const fragments = trackingTransaction.splitTransaction(prepared, { transactionId: "tx-rel" });
    assert.equal(fragments.filter((fragment) => fragment.part === "religion").length, 1);
    assert.deepEqual(trackingTransaction.joinFragments(fragments), prepared);
    const dropped = trackingTransaction.joinFragments(fragments.filter((fragment) => fragment.part !== "religion"));
    assert.deepEqual(dropped.religionSnapshots, {});
    assert.equal(dropped.chapter, prepared.chapter);
  }));

  it("rejects stance keys that do not point to faith ids of the same religion", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const document = draft(book);
    document.religion_snapshots = {
      [RELIGION_ID]: { ...JSON.parse(JSON.stringify(SNAPSHOT)), stance: { [`${FAITH_A}:${FAITH_OTHER}`]: "hostile" } },
    };
    assert.throws(
      () => trackingCommit.applyTransaction(book, document),
      (error) => {
        assert.match(error.message, /stance/);
        return true;
      }
    );
  }));

  it("rejects an unknown stance value and an unknown section key", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const badStance = draft(book);
    badStance.religion_snapshots = {
      [RELIGION_ID]: { ...JSON.parse(JSON.stringify(SNAPSHOT)), stance: { [`${FAITH_A}:${FAITH_B}`]: "vengeful" } },
    };
    assert.throws(() => trackingCommit.applyTransaction(book, badStance), /stance/);

    const badKey = draft(book);
    badKey.religion_snapshots = { [RELIGION_ID]: { tithe: "香油錢" } };
    assert.throws(() => trackingCommit.applyTransaction(book, badKey), /tithe/);
  }));
});

describe("religion schemas", () => {
  it("validates a full tracking-religion document and bounds its stance and identities", () => {
    const document = {
      schema_version: 1,
      kind: "tracking-religion",
      id: RELIGION_ID,
      slug: "antqueen-cult",
      origin: "tracking-commit",
      sections: {
        ...SNAPSHOT,
        header: { title: "蟻后教｜目前狀態", state_revision: 3, through_chapter: 12 },
        notes: { text: "作者備註" },
      },
    };
    assert.deepEqual(check(TRACKING_RELIGION, document), []);

    const badStance = JSON.parse(JSON.stringify(document));
    badStance.sections.stance[`${FAITH_A}:${FAITH_B}`] = "vengeful";
    assert.ok(check(TRACKING_RELIGION, badStance).length > 0);

    const badFaiths = JSON.parse(JSON.stringify(document));
    badFaiths.sections.faiths[0] = "antqueen-orthodoxy";
    assert.ok(check(TRACKING_RELIGION, badFaiths).length > 0);

    const badHolder = JSON.parse(JSON.stringify(document));
    badHolder.sections.offices.high_priest = "宮司";
    assert.ok(check(TRACKING_RELIGION, badHolder).length > 0);
  });

  it("validates a settings/religions single-religion document", () => {
    assert.deepEqual(check(SETTINGS_RELIGION, SETTINGS_DOCUMENT), []);
    const badId = JSON.parse(JSON.stringify(SETTINGS_DOCUMENT));
    badId.religion_id = "antqueen-cult";
    assert.ok(check(SETTINGS_RELIGION, badId).length > 0);
    const badFaith = JSON.parse(JSON.stringify(SETTINGS_DOCUMENT));
    badFaith.sections.faiths[0].id = "antqueen-orthodoxy";
    assert.ok(check(SETTINGS_RELIGION, badFaith).length > 0);
  });

  it("validates Character.Faith weight and scale boundaries and named devotion", () => {
    assert.deepEqual(check(SOCIAL.$defs["Character.Faith"], FAITH_PROFILE), []);

    for (const [label, mutate] of [
      ["weight below 20", (p) => { p.virtue.charity.weight = 19; }],
      ["weight above 40", (p) => { p.sin.pride.weight = 41; }],
      ["scale below 1", (p) => { p.virtue.charity.scale = 0.9; }],
      ["scale above 2", (p) => { p.sin.pride.scale = 2.1; }],
      ["non-integer weight", (p) => { p.virtue.charity.weight = 30.5; }],
      ["numeric devotion", (p) => { p.devotion = 4; }],
      ["non-x-tag faith_id", (p) => { p.faith_id = "antqueen-orthodoxy"; }],
    ]) {
      const profile = JSON.parse(JSON.stringify(FAITH_PROFILE));
      mutate(profile);
      assert.ok(check(SOCIAL.$defs["Character.Faith"], profile).length > 0, label);
    }
    assert.ok(check(CHARACTER.$defs["Character.Profile"].properties.sections.properties.faith, FAITH_PROFILE).length === 0);
  });
});
