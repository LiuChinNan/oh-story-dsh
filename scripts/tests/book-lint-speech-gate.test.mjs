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

function character(id, name, culture) {
  const identity = { name };
  if (culture !== undefined) identity.culture = culture;
  return {
    schema_version: 1,
    kind: "character",
    id,
    sections: { identity },
  };
}

function culture(id, dictions) {
  return { schema_version: 1, kind: "culture", id, dictions };
}

function diction(id) {
  return { schema_version: 1, kind: "diction", id };
}

function relation(edges) {
  return {
    path: "settings/relationships.json",
    schema_version: 1,
    kind: "relationship-map",
    sections: { edges },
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
    relations: [],
    ...overrides,
  };
}

function edgeWith(speechFields, ids = ["rel-0001", "char-lin", "char-shen"]) {
  return {
    id: ids[0],
    from: `character:${ids[1]}`,
    to: `character:${ids[2]}`,
    ...speechFields,
  };
}

describe("book-lint speech gate (X007)", () => {
  it("fails an edge without speech when an endpoint has a diction culture", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [relation([edgeWith({})])],
    });
    assert.equal(findings.length, 1);
    const [finding] = findings;
    assert.equal(finding.rule, "X007");
    assert.equal(finding.severity, "error");
    assert.equal(finding.path, "settings/relationships.json");
    assert.match(finding.message, /rel-0001/u);
    assert.match(finding.message, /林晚/u);
    assert.match(finding.message, /沈墨/u);
    assert.match(finding.message, /缺少 speech 或 speech_exempt/u);
    assert.deepEqual(finding.evidence.missing, ["speech", "speech_exempt"]);
  });

  it("requires speech when only one endpoint resolves to a diction culture", () => {
    const findings = gate({
      characters: [
        character("char-lin", "林晚", "culture:aristocrat"),
        character("char-shen", "沈墨"),
      ],
      cultures: [culture("aristocrat", ["keigo"])],
      dictions: [diction("keigo")],
      relations: [
        relation([edgeWith({}, ["rel-0002", "char-lin", "char-shen"])]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /rel-0002/u);
  });

  it("passes with speech carrying a non-empty voice", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([edgeWith({ speech: { from_voice: { politeness: "敬語" } } })]),
      ],
    });
    assert.deepEqual(findings, []);
  });

  it("accepts to_voice only and a valid turn", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([
          edgeWith({
            speech: {
              to_voice: { register: "丁寧" },
              turn: { at_chapter: 3, how: "關係翻轉後改稱姓氏" },
            },
          }),
        ]),
      ],
    });
    assert.deepEqual(findings, []);
  });

  it("rejects speech and speech_exempt declared together", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([
          edgeWith({
            speech: { from_voice: { politeness: "敬語" } },
            speech_exempt: "親屬不用敬語",
          }),
        ]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "X007");
    assert.match(findings[0].message, /rel-0001/u);
    assert.match(findings[0].message, /林晚/u);
    assert.match(findings[0].message, /沈墨/u);
    assert.match(findings[0].message, /不可並存/u);
  });

  it("passes with a non-empty speech_exempt reason only", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([edgeWith({ speech_exempt: "兩人是舊識，私下不用敬語" })]),
      ],
    });
    assert.deepEqual(findings, []);
  });

  it("rejects an empty speech_exempt", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [relation([edgeWith({ speech_exempt: "   " })])],
    });
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /speech_exempt 必須是非空字串理由/u);
  });

  it("does not require speech when neither endpoint has a culture", () => {
    const findings = gate({
      characters: [character("char-a", "甲"), character("char-b", "乙")],
      cultures: [],
      dictions: [],
      relations: [
        relation([edgeWith({}, ["rel-0004", "char-a", "char-b"])]),
      ],
    });
    assert.deepEqual(findings, []);
  });

  it("treats a culture with no dictions as a soft start", () => {
    const findings = gate({
      ...baseDocs(),
      characters: [
        character("char-lin", "林晚", "culture:commoner"),
        character("char-shen", "沈墨", "culture:commoner"),
      ],
      relations: [relation([edgeWith({})])],
    });
    assert.deepEqual(findings, []);
  });

  it("rejects speech.turn.at_chapter below 1", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([
          edgeWith({
            speech: {
              from_voice: { politeness: "敬語" },
              turn: { at_chapter: 0, how: "第 5 章改口" },
            },
          }),
        ]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /rel-0001/u);
    assert.match(findings[0].message, /at_chapter/u);
    assert.match(findings[0].message, /≥1 整數/u);
  });

  it("rejects speech.turn missing how", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([
          edgeWith({
            speech: {
              from_voice: { politeness: "敬語" },
              turn: { at_chapter: 5 },
            },
          }),
        ]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /rel-0001/u);
    assert.match(findings[0].message, /林晚/u);
    assert.match(findings[0].message, /缺 how/u);
  });

  it("rejects speech with no non-empty voice object", () => {
    const findings = gate({
      ...baseDocs(),
      relations: [
        relation([
          edgeWith({ speech: { from_voice: {}, to_voice: {} } }),
        ]),
      ],
    });
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /from_voice 或 to_voice 非空物件/u);
  });
});
