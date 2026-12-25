import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const SKILL_SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { createQuery } = require(join(SKILL_SCRIPTS, "tracking-query.js"));
const { renderFieldRecord } = require(join(SKILL_SCRIPTS, "field-block.js"));
const { projectFaithProjection } = require(join(SKILL_SCRIPTS, "faith-projection.js"));
const trackingCommit = require(join(SKILL_SCRIPTS, "tracking_commit.js"));
const { loadState } = require(join(SKILL_SCRIPTS, "tracking-state.js"));

const RELIGION_ID = "3333333333333333";
const ACTIVE_CHAR = "1111111111111111";
const INACTIVE_CHAR = "2222222222222222";
const FAITH_A = "aaaaaaaaaaaaaaaa";
const FAITH_B = "1640b20d541f8f02";
const FAITH_ABSENT = "9f99b95166dd82f2";
const CATALOG_SLUGS = ["jinja-honzan", "jodo-shinshu", "shingon-shu", "soto-shu", "antqueen-cult"];
const ENUM_CODES = ["hostile", "astray", "unaware", "evil", "devout", "zealous", "wavering", "observant"];

function json(path, value) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function withBook(stanceOverride = "hostile", run) {
  const book = mkdtempSync(join(tmpdir(), "faith-projection-"));
  try {
    json(join(book, "settings/characters/active-miko.json"), {
      schema_version: 1,
      kind: "character",
      id: ACTIVE_CHAR,
      sections: {
        identity: { name: "白川巫女" },
        faith: {
          faith_id: FAITH_A,
          devotion: "devout",
          virtue: { charity: { weight: 30, scale: 1.5, note: "施粥不問回報。" } },
          sin: { pride: { weight: 25, scale: 1.2, note: "拒不承認外力。" } },
        },
      },
    });
    json(join(book, "settings/characters/inactive-monk.json"), {
      schema_version: 1,
      kind: "character",
      id: INACTIVE_CHAR,
      sections: {
        identity: { name: "缺席禪僧" },
        faith: { faith_id: FAITH_ABSENT },
      },
    });
    json(join(book, "settings/religions/jinja-honzan.json"), {
      schema_version: 1,
      kind: "religion",
      religion_id: RELIGION_ID,
      slug: "jinja-honzan",
      sections: {
        faiths: [
          {
            id: FAITH_A,
            slug: "jinja-honzan",
            name: "神社本山（書級）",
            diction: { high_god: "書級覆寫尊號：天照大神，只以本山禮法稱之。" },
          },
        ],
        diction: { high_god: "書級宗教層尊號：不混用他宗佛號。" },
      },
    });

    trackingCommit.initialize(book, trackingInitDocument({
      active: [ACTIVE_CHAR],
      snapshots: { [ACTIVE_CHAR]: { identity: "白川巫女", location: "神社", goal: "守禮", state: "沉靜" } },
      position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "神社" },
    }));
    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "開場";
    document.delta.result = "信仰立場浮現";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "神社";
    document.religion_snapshots = {
      [RELIGION_ID]: {
        faiths: [FAITH_A, FAITH_B],
        stance: { [`${FAITH_A}:${FAITH_B}`]: stanceOverride },
        offices: { high_priest: ACTIVE_CHAR },
        excommunications: [],
      },
    };
    trackingCommit.applyTransaction(book, document);
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function dumpOf(book) {
  return projectFaithProjection(book, loadState(book));
}

describe("faith projection: writer-facing scene-filtered prose", () => {
  it("projects active-character faiths and stance pairs, and excludes absent characters", () => withBook("hostile", (book) => {
    const record = createQuery(book).context();
    const field = record.fields.find((item) => item.label === "信仰與立場");
    assert.ok(field, "context must carry a faith projection field");
    const dump = renderFieldRecord({ title: record.title, fields: [field] });
    assert.match(dump, /信仰與立場/);
    assert.match(dump, /Character\.Faith\.faith_id：白川巫女/);
    assert.match(dump, /神社本山（書級）/);
    assert.match(dump, /(?:Tracking\.Religion|Religion\.Faith)\.stance：/);
    assert.match(dump, /與對方敵對/);
    assert.match(dump, /Character\.Faith\.virtue：白川巫女/);
    assert.match(dump, /Character\.Faith\.sin：白川巫女/);
    assert.match(dump, /Tracking\.Religion\.offices：白川巫女/);
    assert.match(dump, /Religion\.Document\.diction：/);
    assert.doesNotMatch(dump, /^(?:who_believes|virtues_and_sins|what_is_sacred|observances|standing_conditions|standing_between|sacred_office|communion_status|converted_ground)：/m);
    assert.doesNotMatch(dump, /缺席禪僧/);
    assert.doesNotMatch(dump, /曹洞宗/);
    assert.doesNotMatch(dump, /Zazen/);
    assert.deepEqual(dumpOf(book), field.value);
  }));

  it("prints guide-word prose without x-tag ids, catalog slugs, enum codes or raw weights", () => withBook("hostile", (book) => {
    const dump = renderFieldRecord({ title: "context", fields: [{ label: "信仰與立場", value: dumpOf(book) }] });
    assert.doesNotMatch(dump, /\b[0-9a-f]{16}\b/, "no 16-hex x-tag id");
    for (const slug of CATALOG_SLUGS) assert.ok(!dump.includes(slug), `no catalog slug: ${slug}`);
    for (const code of ENUM_CODES) assert.ok(!dump.includes(code), `no enum code: ${code}`);
    assert.doesNotMatch(dump, /\bweight\b|\bscale\b/);
    for (const raw of ["30", "1.5", "25", "1.2", "45", "30 "]) {
      assert.ok(!new RegExp(`(?:^|[：；，、\\s])${raw.replace(".", "\\.")}(?=[：；，、\\s]|$)`).test(dump), `no raw number ${raw}`);
    }
    assert.match(dump, /動搖/);
    assert.match(dump, /疏離/);
  }));

  it("lets settings/religions/<slug>.json override common catalog diction", () => withBook("hostile", (book) => {
    const dump = renderFieldRecord({ title: "context", fields: [{ label: "信仰與立場", value: dumpOf(book) }] });
    assert.match(dump, /書級覆寫尊號/);
    assert.doesNotMatch(dump, /神社本山所奉的最高神/);
  }));

  it("lets a book reduce observances through a shorter settings/religions tenets array", () => withBook("hostile", (book) => {
    const file = join(book, "settings/religions/jinja-honzan.json");
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.sections.tenets = ["只守一條書級縮減過的禮法。"];
    doc.sections.rites = [];
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    const dump = renderFieldRecord({ title: "context", fields: [{ label: "信仰與立場", value: dumpOf(book) }] });
    assert.match(dump, /Religion\.Document\.tenets：.*只守一條書級縮減過的禮法/);
    assert.doesNotMatch(dump, /Religion\.Document\.rites：/);
    assert.match(dump, /Religion\.Document\.diction：/, "diction survives observances reduction");
  }));

  it("reflects tracking-religion stance overrides and blocks invalid stance keys", () => {
    withBook("hostile", (book) => {
      const dump = renderFieldRecord({ title: "context", fields: [{ label: "信仰與立場", value: dumpOf(book) }] });
      assert.match(dump, /與對方敵對/);
      assert.doesNotMatch(dump, /視對方為歧途/);
    });
    withBook("astray", (book) => {
      const dump = renderFieldRecord({ title: "context", fields: [{ label: "信仰與立場", value: dumpOf(book) }] });
      assert.match(dump, /視對方為歧途/);
      assert.doesNotMatch(dump, /與對方敵對/);
    });
    withBook("hostile", (book) => {
      const { document } = trackingCommit.draftTransaction(book, 2);
      document.chapter_title = "越界";
      document.delta.result = "無效立場";
      document.context.position.story_time = "第二天";
      document.context.position.scene = "神社";
      document.religion_snapshots = {
        [RELIGION_ID]: { faiths: [FAITH_A, FAITH_B], stance: { [`${FAITH_A}:${FAITH_ABSENT}`]: "hostile" } },
      };
      assert.throws(() => trackingCommit.applyTransaction(book, document), /stance/);
    });
  });
});
