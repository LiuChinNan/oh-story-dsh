import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve(
  "packages/knowledge/oh-story/skills/story-long-write/scripts"
);
const { checkSpeechGate } = require(`${scripts}/book-lint-rules-x.js`);
const { createFindings } = require(`${scripts}/book-lint-report.js`);

function character(id, name, culture, titleIds) {
  const identity = { name };
  if (culture !== undefined) identity.culture = culture;
  const doc = {
    schema_version: 1,
    kind: "character",
    id,
    sections: { identity },
  };
  if (titleIds !== undefined) doc.sections.title_ids = titleIds;
  return doc;
}

function culture(id, dictions) {
  return { schema_version: 1, kind: "culture", id, dictions };
}

function diction(id) {
  return { schema_version: 1, kind: "diction", id };
}

function title(id, tier, register, permitsEndearment = false) {
  return {
    schema_version: 1,
    kind: "title",
    id,
    slug: `title-${tier}`,
    sections: {
      title: {
        id,
        domain: "occupation",
        tier,
        default_register: register,
        permits_endearment: permitsEndearment,
      },
    },
  };
}

function religionOffices(offices) {
  return {
    schema_version: 1,
    kind: "tracking-religion",
    id: "aaaaaaaaaaaaaaaa",
    slug: "shrine",
    sections: { faiths: [], offices },
  };
}

function relation(edges) {
  return {
    path: "settings/relationships.json",
    schema_version: 1,
    kind: "relationship-map",
    sections: { edges },
  };
}

const TITLE_CAPTAIN = "1111111111111111";
const TITLE_PRIEST = "2222222222222222";
const TITLE_BROKEN = "3333333333333333";

function edgeWith(speechFields, ids = ["rel-0001", "char-lin", "char-shen"]) {
  return {
    id: ids[0],
    from: `character:${ids[1]}`,
    to: `character:${ids[2]}`,
    ...speechFields,
  };
}

function gate(docs) {
  const findings = createFindings();
  checkSpeechGate(docs, findings);
  return findings.list;
}

function baseDocs(overrides = {}) {
  return {
    characters: [
      character("char-lin", "林晚", "culture:aristocrat"),
      character("char-shen", "沈墨", "culture:commoner"),
    ],
    cultures: [culture("aristocrat", ["keigo"]), culture("commoner", [])],
    dictions: [diction("keigo")],
    titles: [],
    religions: [],
    relations: [],
    ...overrides,
  };
}

describe("book-lint speech gate X007: title default branch", () => {
  it("passes with a resolvable title default and no speech or exempt", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_CAPTAIN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      titles: [title(TITLE_CAPTAIN, 5, "keigo")],
      relations: [relation([edgeWith({})])],
    });
    assert.deepEqual(findings, []);
  });

  it("rejects a title default whose title lacks tier", () => {
    const broken = title(TITLE_BROKEN, 5, "keigo");
    delete broken.sections.title.tier;
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_BROKEN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      titles: [broken],
      relations: [relation([edgeWith({})])],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /title default 無法解析/u);
    assert.deepEqual(findings[0].evidence.missing, ["title_default"]);
  });

  it("rejects a title default whose title lacks default_register", () => {
    const broken = title(TITLE_BROKEN, 5, "keigo");
    delete broken.sections.title.default_register;
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_BROKEN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      titles: [broken],
      relations: [relation([edgeWith({})])],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /title default 無法解析/u);
  });

  it("rejects a held title x-tag that is absent from docs.titles", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_BROKEN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      relations: [relation([edgeWith({})])],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /title default 無法解析/u);
  });

  it("lets per-character speech override the title default", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_BROKEN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      relations: [
        relation([edgeWith({ speech: { from_voice: { politeness: "敬語" } } })]),
      ],
    });
    assert.deepEqual(findings, []);
  });

  it("keeps speech and speech_exempt mutually exclusive when a title default exists", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_CAPTAIN]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      titles: [title(TITLE_CAPTAIN, 5, "keigo")],
      relations: [
        relation([
          edgeWith({
            speech: { from_voice: { politeness: "敬語" } },
            speech_exempt: "私下不用敬語",
          }),
        ]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /不可並存/u);
  });

  it("resolves a title default from tracking religion offices", () => {
    const findings = gate({
      ...baseDocs(),
      titles: [title(TITLE_PRIEST, 9, "keigo", true)],
      religions: [religionOffices({ [TITLE_PRIEST]: "char-lin" })],
      relations: [relation([edgeWith({})])],
    });
    assert.deepEqual(findings, []);
  });

  it("resolves the highest tier when a character holds several titles", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:aristocrat", [TITLE_CAPTAIN, TITLE_PRIEST]),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      titles: [title(TITLE_CAPTAIN, 3, "plain"), title(TITLE_PRIEST, 9, "keigo", true)],
      relations: [relation([edgeWith({})])],
    });
    assert.deepEqual(findings, []);
  });
});
