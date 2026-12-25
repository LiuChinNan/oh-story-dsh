import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const SKILL_SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { createQuery } = require(join(SKILL_SCRIPTS, "tracking-query.js"));
const { renderFieldRecord } = require(join(SKILL_SCRIPTS, "field-block.js"));
const { loadState } = require(join(SKILL_SCRIPTS, "tracking-state.js"));
const trackingCommit = require(join(SKILL_SCRIPTS, "tracking_commit.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));

const speechPath = join(SKILL_SCRIPTS, "speech-projection.js");
const speech = existsSync(speechPath) ? require(speechPath) : {};
const projectSpeechRegister = speech.projectSpeechRegister;

const T = (slug) => mintXTag("titles.id", slug);
const MATRIARCH = T("matriarch");
const FAVORED = T("favored-heir");
const MEMBER = T("club-member");
const HIDDEN = T("hidden-rank");
const SAEKO = "25a02572d2f8f224";
const YUMA = "d14a0345d6a41c15";
const MINATSU = "111526bb4fc393fa";
const KIRISAKI = "61c21acd7dd22d3d";
const ABSENT = "2222222222222222";
const CULTURE_ID = mintXTag("cultures.id", "japanese-court");
const RELIGION_ID = "3333333333333333";
const SLUGS = ["matriarch", "favored-heir", "club-member", "hidden-rank", "japanese-court", "court-keigo"];
const ENUMS = ["keigo", "plain", "rank_order", "mixed_register", "bloc_address", "global", "faction"];

function json(path, value) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function titleDoc(slug, body) {
  const id = body.id ?? T(slug);
  const title = { id, slug, name: body.name, domain: "occupation", tier: body.tier,
    default_register: body.default_register, ...body };
  return { schema_version: 1, kind: "title", id, slug, sections: { title } };
}

function characterDoc(id, slug, name, title_ids) {
  return {
    schema_version: 1,
    kind: "character",
    id,
    slug,
    sections: {
      identity: { name, culture: `culture:${CULTURE_ID}` },
      title_ids,
      position: { scene: "議會廳" },
    },
  };
}

function baseEdges() {
  return [
    {
      id: "rel-0001", from: `character:${SAEKO}`, to: `character:${YUMA}`, kind: "mentor",
      intimacy: { level: 40 }, politics: { attitude: -60 },
      speech: { turn: { at_chapter: 2, how: "在議會廳外，悠真第一次改了口氣。" } },
    },
    {
      id: "rel-0002", from: `character:${MINATSU}`, to: `character:${SAEKO}`, kind: "family",
      intimacy: { level: 40 }, politics: { attitude: 10 },
    },
    {
      id: "rel-0003", from: `character:${YUMA}`, to: `character:${MINATSU}`, kind: "alliance",
      intimacy: { level: 40 }, politics: { attitude: 5 },
    },
    {
      id: "rel-0004", from: `character:${SAEKO}`, to: `character:${ABSENT}`, kind: "rivalry",
      speech_exempt: "兩人未同場，不設語體。",
    },
  ];
}

function withBook(run, { active = [SAEKO, YUMA, MINATSU], scene = "議會廳", edges = baseEdges(), commit2 } = {}) {
  const book = mkdtempSync(join(tmpdir(), "speech-projection-"));
  try {
    json(join(book, "settings/titles/matriarch.json"), titleDoc("matriarch", {
      id: MATRIARCH, name: "氏族主母", tier: 9, default_register: "keigo",
      permits_endearment: false,
      address: "以最慎重的敬格呼喚氏族主母，不得直呼名諱。",
      sample_line: "主母容稟，此事由您裁決。",
      intimacy_relief: "即便親密，仍守敬格，寫想叫卻不能叫的格差張力。",
    }));
    json(join(book, "settings/titles/favored-heir.json"), titleDoc("favored-heir", {
      id: FAVORED, name: "指定繼承人", tier: 9, default_register: "keigo",
      permits_endearment: true,
      address: "以敬格稱呼指定繼承人，待其明示後可改愛稱。",
      intimacy_relief: "親密逾愛稱門檻時可改喚愛稱。",
    }));
    json(join(book, "settings/titles/club-member.json"), titleDoc("club-member", {
      id: MEMBER, name: "部員", tier: 1, default_register: "plain",
      address: "以平格稱呼部員，直呼其名即可。",
    }));
    json(join(book, "settings/titles/hidden-rank.json"), titleDoc("hidden-rank", {
      id: HIDDEN, name: "隱秘爵位", tier: 12, default_register: "keigo",
      address: "缺席者專用的敬格稱呼。",
    }));
    json(join(book, "settings/characters/edo-saeko.json"), characterDoc(SAEKO, "edo-saeko", "江戸冴子", [MATRIARCH]));
    json(join(book, "settings/characters/asakura-yuma.json"), characterDoc(YUMA, "asakura-yuma", "淺倉悠真", [MEMBER]));
    json(join(book, "settings/characters/kirisaki-minatsu.json"), characterDoc(MINATSU, "kirisaki-minatsu", "霧崎千夏", [FAVORED]));
    json(join(book, "settings/characters/tsukuba-homeroom-teacher.json"), characterDoc(KIRISAKI, "tsukuba-homeroom-teacher", "筑波班導", [MEMBER]));
    json(join(book, "settings/characters/absent.json"), characterDoc(ABSENT, "absent", "缺席貴人", [HIDDEN]));
    json(join(book, "settings/cultures/japanese-court.json"), {
      schema_version: 1, kind: "culture", id: CULTURE_ID, name: "宮廷禮法",
      dictions: ["court-keigo"],
    });
    json(join(book, "settings/dictions/court-keigo.json"), {
      schema_version: 1, kind: "diction", id: "court-keigo", name: "宮廷敬語",
      parameters: {
        politeness_default: "場合語體依頭銜與親密推進，不先設死禮數。",
        intimacy_relief_at: 60,
        intimacy_endearment_at: 85,
        group_bend: "同場依位階分發稱謂，對外以共同體名義應對。",
      },
    });
    json(join(book, "settings/relationships.json"), {
      schema_version: 1, kind: "relationships", id: "main", sections: { nodes: [], edges },
    });

    const snapshots = Object.fromEntries([...new Set([SAEKO, YUMA, MINATSU, KIRISAKI, ABSENT, ...active])].map((id) => [id, {
      identity: ({ [SAEKO]: "江戸冴子", [YUMA]: "淺倉悠真", [MINATSU]: "霧崎千夏", [KIRISAKI]: "筑波班導", [ABSENT]: "缺席貴人" })[id] ?? `在場角色${id}`,
      location: "議會廳", goal: "守禮", state: "沉靜",
    }]));
    trackingCommit.initialize(book, trackingInitDocument({
      active, snapshots, position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene },
    }));
    const { document: first } = trackingCommit.draftTransaction(book, 1);
    first.chapter_title = "開場";
    first.delta.result = "語體立起";
    first.context.position.story_time = "第一天";
    first.context.position.scene = scene;
    first.context.active_character_names = active;
    trackingCommit.applyTransaction(book, first);

    const commit = (chapter, patch) => {
      const { document } = trackingCommit.draftTransaction(book, chapter);
      document.chapter_title = `第${chapter}章`;
      document.delta.result = "語體推進";
      document.context.position.story_time = `第${chapter}天`;
      document.context.position.scene = patch.scene ?? scene;
      document.context.active_character_names = patch.active ?? active;
      if (patch.religion_snapshots) document.religion_snapshots = patch.religion_snapshots;
      trackingCommit.applyTransaction(book, document);
    };
    if (commit2) commit(2, commit2);
    return run({ book, commit });
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const dumpOf = (book) => projectSpeechRegister(book, loadState(book));
const render = (book) => renderFieldRecord({ title: "context", fields: [{ label: "語體與格差", value: dumpOf(book) }] });

describe("speech projection: writer-facing scene-filtered prose", () => {
  it("is exposed on tracking query context in the same shape as faith projection", () => withBook(({ book }) => {
    const record = createQuery(book).context();
    const field = record.fields.find((item) => item.label === "語體與格差");
    assert.ok(field, "context must carry a speech projection field");
    assert.deepEqual(field.value, dumpOf(book));
    assert.match(renderFieldRecord(record), /語體與格差/);
    assert.ok(Array.isArray(field.value));
  }));

  it("flips from honorific to plain register across a two-chapter minibook", () => withBook(({ book, commit }) => {
    assert.match(render(book), /敬格/);
    assert.doesNotMatch(render(book), /Relation\.Speech\.turn\.how：/);
    const edges = baseEdges();
    edges.push({
      id: "rel-0009", from: `character:${YUMA}`, to: `character:${KIRISAKI}`, kind: "alliance",
      intimacy: { level: 60 }, politics: { attitude: -60 },
      speech: { turn: { at_chapter: 2, how: "本章起兩人以平格相稱，敬語退場。" } },
    });
    json(join(book, "settings/relationships.json"), {
      schema_version: 1, kind: "relationships", id: "main", sections: { nodes: [], edges },
    });
    commit(2, { active: [YUMA, KIRISAKI] });
    const text = render(book);
    assert.match(text, /平格/);
    assert.match(text, /Relation\.Speech\.turn\.how：.*本章起兩人以平格相稱/);
    assert.doesNotMatch(text, /敬格/);
  }, { active: [SAEKO, YUMA] }));

  it("keeps the title default and the 'want to call but cannot' tension above the endearment threshold when the title forbids it", () => withBook(({ book, commit }) => {
    commit(2, {});
    const file = join(book, "settings/relationships.json");
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.sections.edges.find((e) => e.id === "rel-0002").intimacy.level = 95;
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    const text = render(book);
    assert.match(text, /想叫卻不能叫/);
    assert.match(text, /維持敬格/);
    assert.doesNotMatch(text, /permits_endearment/);
  }));

  it("allows endearment above the endearment threshold only when the title permits it", () => withBook(({ book }) => {
    const file = join(book, "settings/relationships.json");
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.sections.edges.find((e) => e.id === "rel-0003").intimacy.level = 95;
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    const text = render(book);
    assert.match(text, /Title\.Document\.sections\.title\.permits_endearment：/);
    assert.match(text, /可翻愛稱/);
    assert.match(text, /親密逾愛稱門檻時可改喚愛稱/);
  }));

  it("overrides the global title default with a per-character speech profile", () => withBook(({ book }) => {
    const file = join(book, "settings/relationships.json");
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.sections.edges.find((e) => e.id === "rel-0001").speech = {
      from_voice: { politeness: "悠真以平格直稱，不墊敬語。" },
      to_voice: { politeness: "冴子以敬格收束，不改口。" },
      rank_gap: "位階隔著一層禮法，台詞保持距離。",
    };
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    const text = render(book);
    assert.match(text, /Relation\.Speech\.from_voice\.politeness：.*平格直稱/);
    assert.match(text, /Relation\.Speech\.to_voice\.politeness：.*敬格收束/);
    assert.match(text, /Relation\.Speech\.rank_gap：.*「分明」|Relation\.Speech\.rank_gap：.*格差落在/);
  }));

  it("skips the entire pair when speech_exempt is declared", () => withBook(({ book }) => {
    const text = render(book);
    assert.match(text, /Relation\.Edge\.speech_exempt：.*豁免語體投影/);
    assert.doesNotMatch(text, /缺席貴人.*格差落在/);
    assert.doesNotMatch(text, /隱秘爵位/);
  }, { active: [SAEKO, ABSENT] }));

  it("filters to active characters and scene-related pairs", () => withBook(({ book }) => {
    const text = render(book);
    assert.match(text, /江戸冴子|淺倉悠真|霧崎千夏/);
    assert.doesNotMatch(text, /缺席貴人/);
    assert.doesNotMatch(text, /隱秘爵位/);
    assert.doesNotMatch(text, /缺席者專用/);
  }));

  it("prints only guide-word paths and named prose, never ids, slugs, enum codes or raw numbers", () => withBook(({ book }) => {
    const text = render(book);
    assert.doesNotMatch(text, /\b[0-9a-f]{16}\b/, "no 16-hex x-tag");
    for (const slug of SLUGS) assert.ok(!text.includes(slug), `no catalog slug: ${slug}`);
    for (const code of ENUMS) assert.ok(!text.includes(code), `no enum code: ${code}`);
    assert.doesNotMatch(text, /\b(?:score|titleDelta|percent|tier)\b/);
    assert.doesNotMatch(text, /\b(?:60|85|95|40|9|12|70)\b/, "no raw threshold, percentage or tier integer");
    for (const key of ["Title.Document.sections.title.default_register", "Diction.Parameters.politeness_default",
      "Relation.Speech.rank_gap", "Diction.Parameters.group_bend"]) {
      assert.ok(text.includes(key), `guide word ${key}`);
    }
    assert.match(text, /微差|可感|分明|決絕|決裂/);
  }));

  it("bounds the projection to six pairs and nine hundred characters, keeping stance pairs and turns only", () => withBook(({ book }) => {
    const lines = dumpOf(book);
    assert.ok(lines.join("\n").length <= 900, `chars ${lines.join("\n").length} <= 900`);
    const pairLines = lines.filter((line) => /^(?:Relation\.Speech|Relation\.Edge)\./.test(line));
    assert.ok(pairLines.length <= 6, `pair lines ${pairLines.length} <= 6`);
    const text = render(book);
    assert.doesNotMatch(text, /缺席貴人/);
    assert.match(text, /Relation\.Speech\.turn\.how：/);
  }, {
    active: [SAEKO, YUMA, MINATSU, KIRISAKI,
      mintXTag("characters.id", "extra-a"), mintXTag("characters.id", "extra-b"),
      mintXTag("characters.id", "extra-c"), mintXTag("characters.id", "extra-d"),
      mintXTag("characters.id", "extra-e")],
    edges: [
      ...baseEdges().map((edge) => edge.id === "rel-0001"
        ? { ...edge, speech: { ...edge.speech, turn: { at_chapter: 1, how: "議會廳外先跨過語體門檻。" } } }
        : edge),
      ...["extra-a", "extra-b", "extra-c", "extra-d", "extra-e"].map((slug, index) => ({
        id: `rel-000${index + 5}`, from: `character:${SAEKO}`, to: `character:${mintXTag("characters.id", slug)}`,
        intimacy: { level: 70 }, politics: { attitude: -20 },
      })),
    ],
  }));

  it("bends N-to-M group speech into a named grade without enum codes", () => withBook(({ book }) => {
    const text = render(book);
    assert.match(text, /Diction\.Parameters\.group_bend：多人同場/);
    assert.match(text, /依頭銜位階排定發言次序|同場混用不同語體|對外以共同體名義應對/);
  }));

  it("gates Speech.Turn on at_chapter <= current chapter", () => withBook(({ book, commit }) => {
    assert.doesNotMatch(render(book), /Relation\.Speech\.turn\.how：/);
    commit(2, {});
    assert.match(render(book), /Relation\.Speech\.turn\.how：/);
  }));

  it("resolves religious office holders from tracking religion offices", () => withBook(({ book, commit }) => {
    commit(2, {
      religion_snapshots: {
        [RELIGION_ID]: { faiths: [], stance: {}, offices: { [MATRIARCH]: YUMA }, excommunications: [] },
      },
    });
    const text = render(book);
    assert.match(text, /Title\.Document\.sections\.title\.default_register：.*氏族主母/);
  }, { active: [YUMA, KIRISAKI] }));

  it("is read-only and deduplicates lines", () => withBook(({ book }) => {
    const before = readdirSync(book).sort().join("|");
    const first = dumpOf(book);
    const second = dumpOf(book);
    assert.deepEqual(first, second);
    assert.equal(new Set(first).size, first.length);
    assert.equal(readdirSync(book).sort().join("|"), before);
  }));
});
