import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

import { withAdoptableBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const jsonSchema = require(join(scripts, "json-schema.js"));
const proposals = require(join(scripts, "proposal.js"));
const proposalSchema = require(join(scripts, "proposal-schema.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const { mintXTag } = require(join(scripts, "x-tag.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "proposal-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

describe("target identity", () => {
  it("parses kind:id and singleton targets", () => {
    assert.deepEqual(proposals.parseTarget("character:林晚"), { kind: "character", id: "林晚" });
    assert.deepEqual(proposals.parseTarget("synopsis"), { kind: "synopsis", id: null });
    assert.equal(proposals.formatTarget({ kind: "volume-outline", id: "2" }), "volume-outline:2");
  });

  it("refuses unknown kinds, missing ids and unsafe ids", () => {
    for (const bad of ["nope:x", "character:", "character:../x", "character:a/b", "volume-outline:two", "synopsis:x"]) {
      assert.throws(() => proposals.parseTarget(bad), proposals.ProposalError, bad);
    }
  });

  it("uses the canonical name for each setting kind", () => {
    for (const kind of ["prose-style", "relationship-map", "visual-setting", "image-prompt-set"]) {
      assert.deepEqual(proposals.parseTarget(kind), { kind, id: null });
    }
    for (const old of ["style", "relationships", "visual-assets", "visual-prompts"]) {
      assert.throws(() => proposals.parseTarget(old), proposals.ProposalError, old);
    }
  });
});

describe("target resolution", () => {
  it("resolves canonical and legacy settings paths", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "canonical\n");
    const canonical = proposals.resolveTarget(book, proposals.parseTarget("character:林晚"));
    assert.equal(canonical.relative, "settings/characters/林晚.md");
    assert.equal(canonical.tracking, false);
    assert.equal(canonical.apply, "file");

    const legacy = makeBook();
    try {
      write(legacy, "設定/角色/林晚.md", "legacy\n");
      const resolved = proposals.resolveTarget(legacy, proposals.parseTarget("character:林晚"));
      assert.equal(resolved.relative, "設定/角色/林晚.md");
    } finally {
      rmSync(legacy, { recursive: true, force: true });
    }
  }));

  it("resolves numbered outline, chapter and tracking targets", () => withBook((book) => {
    write(book, "outline/volume-02.md", "# volume\n");
    write(book, "outline/chapter-007.md", "# chapter outline\n");
    write(book, "chapters/第003章_標題.md", "prose\n");
    write(book, "tracking/_tracking-state.json", "{}\n");

    assert.equal(proposals.resolveTarget(book, proposals.parseTarget("volume-outline:2")).relative, "outline/volume-02.md");
    assert.equal(proposals.resolveTarget(book, proposals.parseTarget("chapter:3")).relative, "chapters/第003章_標題.md");

    const tracking = proposals.resolveTarget(book, proposals.parseTarget("tracking.state"));
    assert.equal(tracking.relative, "tracking/_tracking-state.json");
    assert.equal(tracking.tracking, true);
    assert.equal(tracking.apply, "tracking");
  }));

  it("falls back to the canonical write path when a numbered file is absent", () => withBook((book) => {
    assert.equal(proposals.resolveTarget(book, proposals.parseTarget("volume-outline:4")).relative, "outline/volume-04.md");
    assert.equal(proposals.resolveTarget(book, proposals.parseTarget("chapter:5")).relative, "chapters/第005章.md");
  }));
});

function md5(text) {
  return createHash("md5").update(text, "utf8").digest("hex");
}

describe("proposal creation", () => {
  it("writes a pending proposal with computed target hashes", () => withBook((book) => {
    write(book, "settings/characters/林晚.json", "舊內容\n");
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "character:林晚", op: "replace", after: "新內容\n" },
        { item_id: "i2", target: "world:金手指", op: "create", after: "世界觀\n" },
      ],
    });

    assert.match(record.id, /^prop-/);
    assert.equal(record.proposal_status, "pending");
    assert.equal(record.items.length, 2);
    assert.deepEqual(record.items[0].target, { kind: "character", id: "林晚" });
    assert.equal(record.items[0].before_md5, md5("舊內容\n"));
    assert.equal(record.items[1].before_md5, null);
    assert.equal(record.items[1].path_hint, "settings/world/金手指.json");
    assert.ok(existsSync(join(book, ".story/proposals/pending", record.id + ".json")));

    assert.deepEqual(proposals.listProposals(book).map((item) => item.id), [record.id]);
    assert.equal(proposals.showProposal(book, record.id).node, "opening.settings");
  }));

  it("validates node, target kinds, ops and item ids", () => withBook((book) => {
    const item = (over) => ({ item_id: "i1", target: "character:甲", op: "replace", after: "x\n", ...over });
    assert.throws(() => proposals.createProposal(book, { node: "nope", items: [item()] }), /未知的 node/);
    assert.throws(() => proposals.createProposal(book, { node: "opening.core", items: [item()] }), /不屬於/);
    assert.throws(() => proposals.createProposal(book, { node: "opening.settings", items: [item({ op: "nope" })] }), /op/);
    assert.throws(() => proposals.createProposal(book, {
      node: "opening.settings",
      items: [item(), item({ target: "world:乙" })],
    }), /重複/);
    assert.throws(() => proposals.createProposal(book, {
      node: "opening.settings",
      items: [item({ parent_item_id: "i9" })],
    }), /parent_item_id/);
  }));

  it("names an item's kind item_type and reads a legacy role", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "world:金手指", op: "create", after: "世界觀\n", item_type: "finding" }],
    });
    assert.equal(record.items[0].item_type, "finding");
    assert.equal(record.items[0].role, undefined);

    const file = join(book, ".story/proposals/pending", record.id + ".json");
    const stored = JSON.parse(readFileSync(file, "utf8"));
    stored.items[0].role = stored.items[0].item_type;
    delete stored.items[0].item_type;
    writeFileSync(file, JSON.stringify(stored, null, 2) + "\n");

    const shown = proposals.showProposal(book, record.id);
    assert.equal(shown.items[0].item_type, "finding");
    assert.equal(shown.items[0].role, undefined);
  }));

  it("validates the input schema version and ships a JSON schema", () => withBook((book) => {
    assert.throws(() => proposals.createProposal(book, {
      schema_version: 1,
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "x\n" }],
    }), /schema_version/);

    const file = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/proposal.schema.json");
    const schema = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(schema.$id, "oh-story/proposal/v1");
    assert.match(schema.$defs["Proposal.ProposalItem"].properties.after.description, /候選值/);
  }));
});

describe("reject and rejected memory", () => {
  it("keeps a rejected proposal and its reason", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "新梗概\n" }],
    });
    proposals.rejectProposal(book, record.id, { reason: "方向不對" });

    const shown = proposals.showProposal(book, record.id);
    assert.equal(shown.proposal_status, "rejected");
    assert.equal(shown.location, "rejected");
    assert.equal(shown.items[0].item_status, "rejected");
    assert.equal(shown.items[0].rejection.reason, "方向不對");
    assert.deepEqual(proposals.listProposals(book, { proposal_status: "pending" }), []);
  }));

  it("renders rejected memory for one target or node", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "被否決的梗概\n" }],
    });
    proposals.rejectProposal(book, first.id, { reason: "太老套" });
    const second = proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "character:林晚", op: "create", after: "被否決的角色\n" }],
    });
    proposals.rejectProposal(book, second.id, { reason: "動機斷裂" });

    const byTarget = proposals.contextFor(book, { target: "synopsis" });
    assert.match(byTarget, /已否決提案/);
    assert.match(byTarget, /太老套/);
    assert.doesNotMatch(byTarget, /動機斷裂/);

    const byNode = proposals.contextFor(book, { node: "opening.settings" });
    assert.match(byNode, /動機斷裂/);
    assert.doesNotMatch(byNode, /太老套/);
  }));

  it("refuses to recreate a rejected item for the same target", () => withBook((book) => {
    const input = {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "同一個點子\n" }],
    };
    const first = proposals.createProposal(book, input);
    proposals.rejectProposal(book, first.id, { reason: "不要" });

    assert.throws(() => proposals.createProposal(book, input), /已否決/);
    assert.ok(proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "不同點子\n" }],
    }));
  }));
});

const NEAR_A = "林晚站在戲台廢墟前，聽著雨聲，想起師父臨終那句話：有些債，不是還了就算，有些人，原諒了也不會回來。她把傘收起來，讓雨打在身上，像是要洗掉什麼。遠處的燈一盞一盞熄滅，最後只剩她手裡那封信還亮著。";
const NEAR_B = "林晚站在戲台廢墟前，聽著雨聲，想起師父臨終那句話：有些債，不是還了就算，有些人，放下了也不會回來。她把傘收起來，讓雨打在身上，像是要洗掉什麼。遠處的燈一盞一盞熄滅，最後只剩她手裡那封信還亮著。";
const FAR = "她決定離開這座城，帶著帳本與一枚舊印章，去南方的港口重新開始。";

describe("approximate duplicate", () => {
  it("refuses a reworded version of a rejected item for the same target", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_A }],
    });
    proposals.rejectProposal(book, first.id, { reason: "太矯情" });

    assert.throws(() => proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_B }],
    }), /近似/);
  }));

  it("allows a different idea for the same target and the same text on another target", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_A }],
    });
    proposals.rejectProposal(book, first.id, { reason: "太矯情" });

    assert.ok(proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: FAR }],
    }));
    assert.ok(proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "character:林晚", op: "create", after: NEAR_A }],
    }));
  }));

  it("lets an item override the approximate guard with a reason", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_A }],
    });
    proposals.rejectProposal(book, first.id, { reason: "太矯情" });

    const record = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_B, override_reason: "作者要看改寫版" }],
    });
    assert.equal(record.items[0].override.reason, "作者要看改寫版");
    assert.match(record.items[0].override.at, /^\d{4}-/);
  }));

  it("refuses a blank override reason", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_A }],
    });
    proposals.rejectProposal(book, first.id, { reason: "太矯情" });

    assert.throws(() => proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: NEAR_B, override_reason: "   " }],
    }), /override/);
  }));
});

describe("retry", () => {
  it("renders the rejected reasons and the new direction for one node", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [
        { item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "舊梗概\n" } },
        { item_id: "i2", target: "premise", section: "direction", op: "replace", after: "舊方向\n" },
      ],
    });
    proposals.acceptProposal(book, first.id, { items: ["i1"], reason: "前提先退回" });

    const brief = proposals.retryBrief(book, { node: "opening.core", reason: "改成喜劇" });
    assert.equal(brief.node, "opening.core");
    assert.equal(brief.attempt, 1);
    assert.equal(brief.direction, "改成喜劇");
    assert.deepEqual(brief.rejected.map((entry) => entry.target), ["premise"]);
    assert.equal(brief.rejected[0].reason, "前提先退回");
    // 已接受的條目也是記憶：新方向不得把它們再提一次。
    assert.deepEqual(brief.accepted.map((entry) => entry.target), ["synopsis"]);
    assert.equal(brief.accepted[0].section, "notes");

    const text = proposals.formatRetryBrief(brief);
    assert.match(text, /改成喜劇/);
    assert.match(text, /前提先退回/);
    assert.match(text, /已定案，不要重提/);
  }));

  it("writes nothing to the ledger", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "梗概\n" }],
    });
    proposals.rejectProposal(book, first.id, { reason: "不行" });
    const before = proposals.listProposals(book).map((record) => record.id + record.proposal_status);

    proposals.retryBrief(book, { node: "opening.core", reason: "再想一次" });
    const after = proposals.listProposals(book).map((record) => record.id + record.proposal_status);
    assert.deepEqual(after, before);
  }));

  it("refuses a node that is absent, pending or accepted", () => withBook((book) => {
    assert.throws(() => proposals.retryBrief(book, { node: "opening.core", reason: "x" }), /還沒有提案/);

    const pending = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "a\n" } }],
    });
    assert.throws(() => proposals.retryBrief(book, { node: "opening.core", reason: "x" }), /待決/);

    proposals.acceptProposal(book, pending.id, { all: true });
    assert.throws(() => proposals.retryBrief(book, { node: "opening.core", reason: "x" }), /已接受/);

    assert.throws(() => proposals.retryBrief(book, { node: "opening.core" }), /新方向/);
  }));

  it("runs from the CLI and reports usage errors", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "梗概\n" }],
    });
    proposals.rejectProposal(book, first.id, { reason: "不行" });
    assert.equal(proposals.main(["retry", "--book", book, "--node", "opening.core", "--reason", "再想一次"]), 0);
    assert.equal(proposals.main(["retry", "--book", book, "--node", "opening.core"]), 2);
  }));
});

describe("accept", () => {
  it("accepts every item, writes targets and backs up existing files", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "舊\n");
    write(book, "settings/characters/林晚.json", "{\n  \"schema_version\": 1,\n  \"kind\": \"character\",\n  \"id\": \"林晚\",\n  \"sections\": {}\n}\n");
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "character:林晚", section: "psyche", op: "replace", after: { summary: "新設定" } },
        { item_id: "i2", target: "world:金手指", section: "laws", op: "create", after: [{ statement: "一次只能用一次" }] },
      ],
    });

    const result = proposals.acceptProposal(book, record.id, { all: true });
    assert.equal(result.proposal_status, "accepted");
    assert.deepEqual(JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8")).sections.psyche, { summary: "新設定" });
    assert.equal(readFileSync(join(book, "settings/characters/林晚.md"), "utf8"), "舊\n");
    const materializedWorld = JSON.parse(readFileSync(join(book, "settings/world/金手指.json"), "utf8"));
    assert.equal(materializedWorld.sections.laws.length, 1);
    assert.equal(materializedWorld.sections.laws[0].statement, "一次只能用一次");
    assert.match(materializedWorld.sections.laws[0].id, /^[0-9a-f]{16}$/u);

    // 接受也寫進 Review：文件是投影，帳本才是決定的紀錄。
    const characterDoc = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.match(characterDoc.sections.review_id, /^review:[0-9a-f]{16}$/u);
    const characterLedger = JSON.parse(readFileSync(join(book, ".story/reviews/character/" + characterDoc.sections.review_id.slice("review:".length) + ".json"), "utf8"));
    assert.equal(characterLedger.subject, "character:林晚");
    const characterAccepted = Object.values(characterLedger.decisions).filter((entry) => entry.outcome === "accept");
    assert.deepEqual(characterAccepted.map((entry) => entry.target), ["character:林晚#psyche"]);
    assert.deepEqual(characterAccepted[0].content, { summary: "新設定" });

    assert.match(materializedWorld.sections.review_id, /^review:[0-9a-f]{16}$/u);
    const worldLedger = JSON.parse(readFileSync(join(book, ".story/reviews/world/" + materializedWorld.sections.review_id.slice("review:".length) + ".json"), "utf8"));
    assert.deepEqual(Object.values(worldLedger.decisions).filter((entry) => entry.outcome === "accept").map((entry) => entry.target), ["world:" + materializedWorld.id + "#laws"]);
    assert.equal(proposals.showProposal(book, record.id).location, "accepted");
    assert.ok(existsSync(join(book, ".story/work/proposal-backup")));
  }));

  it("accepts part and rejects the rest with a reason", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "character:甲", section: "notes", op: "create", after: { text: "甲\n" } },
        { item_id: "i2", target: "character:乙", section: "notes", op: "create", after: { text: "乙\n" } },
      ],
    });

    const result = proposals.acceptProposal(book, record.id, { items: ["i1"], reason: "乙先不要" });
    assert.equal(result.proposal_status, "partial");
    assert.equal(result.items[0].item_status, "accepted");
    assert.equal(result.items[1].item_status, "rejected");
    assert.equal(result.items[1].rejection.reason, "乙先不要");
    assert.ok(existsSync(join(book, "settings/characters/甲.json")));
    assert.ok(!existsSync(join(book, "settings/characters/乙.json")));
    assert.equal(proposals.showProposal(book, record.id).location, "pending");
  }));

  it("refuses a stale target and writes nothing", () => withBook((book) => {
    write(book, "settings/characters/甲.json", "原本\n");
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "character:甲", op: "replace", after: "提案\n" }],
    });
    write(book, "settings/characters/甲.json", "別人改過\n");

    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /衝突/);
    assert.equal(readFileSync(join(book, "settings/characters/甲.json"), "utf8"), "別人改過\n");
    assert.equal(proposals.showProposal(book, record.id).location, "pending");
  }));

  it("refuses a body-only proposal instead of writing the whole body", () => withBook((book) => {
    // 正文沒有段落可落腳：提案可以建立，但接受與物化都要被擋下，不能寫出 md_body。
    const record = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", op: "replace", after: "全書梗概\n" }],
    });
    assert.throws(
      () => proposals.acceptProposal(book, record.id, { all: true }),
      /提案必須指定段落，不能只改正文：settings\/synopsis\.json/u,
    );
    assert.equal(existsSync(join(book, "settings/synopsis.json")), false);
    assert.equal(proposals.showProposal(book, record.id).location, "pending");

    // 舊帳本裡已經被接受的正文提案（section 為 null，落點是 ''）也不能被物化。
    const file = join(book, ".story/proposals/pending", record.id + ".json");
    const legacy = JSON.parse(readFileSync(file, "utf8"));
    legacy.proposal_status = "accepted";
    legacy.items[0].item_status = "accepted";
    legacy.items[0].accepted_at = legacy.created_at;
    writeFileSync(file, JSON.stringify(legacy, null, 2) + "\n", "utf8");

    assert.throws(
      () => proposals.materialize(book, proposals.parseTarget("synopsis"), { apply: true }),
      /提案必須指定段落，不能只改正文：synopsis/u,
    );
    assert.equal(existsSync(join(book, "settings/synopsis.json")), false);
  }));

  it("refuses tracking targets and records external decisions without writing", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", "{}\n");
    const tracking = proposals.createProposal(book, {
      node: "volume.checkup",
      items: [{ item_id: "i1", target: "tracking.state", op: "replace", after: "{}\n" }],
    });
    assert.throws(() => proposals.acceptProposal(book, tracking.id, { all: true }), /tracking_commit/);
    assert.equal(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"), "{}\n");

    const external = proposals.createProposal(book, {
      node: "closing.cover",
      items: [{ item_id: "i1", target: "cover", op: "create", after: "封面提示詞\n" }],
    });
    const result = proposals.acceptProposal(book, external.id, { all: true });
    assert.equal(result.proposal_status, "accepted");
    assert.equal(result.items[0].item_status, "accepted");
    assert.equal(existsSync(join(book, "covers")), false);
  }));
});

describe("section pool", () => {
  it("keeps candidates, decisions and the accepted pool per section", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "character:林晚", section: "psyche", op: "replace", after: { summary: "內向", fears: ["被看穿"] } },
        { item_id: "i2", target: "character:林晚", section: "voice", op: "replace", after: "冷淡\n" },
      ],
    });
    proposals.acceptProposal(book, first.id, { items: ["i1"], reason: "聲音之後再定" });

    const pool = proposals.poolFor(book, proposals.parseTarget("character:林晚"));
    assert.deepEqual(pool.sections.psyche.current, { summary: "內向", fears: ["被看穿"] });
    assert.equal(pool.sections.psyche.accepted_pool.length, 1);
    assert.equal(pool.sections.voice.accepted_pool.length, 0);
    assert.equal(pool.sections.voice.candidates[0].status, "rejected");
    assert.equal(pool.sections.voice.candidates[0].reason, "聲音之後再定");
  }));

  it("refuses an unknown section for a kind that declares sections", () => withBook((book) => {
    assert.throws(() => proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "character:林晚", section: "nope", op: "replace", after: "x\n" }],
    }), /section/);
  }));

  it("derives sections from each kind's schema", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "world:金手指", section: "laws", op: "create", after: "一次只能用一次\n" },
        { item_id: "i2", target: "world:金手指", section: "cost", op: "create", after: "用過要休息\n" },
      ],
    });
    proposals.acceptProposal(book, record.id, { items: ["i1"], reason: "代價再想" });
    const pool = proposals.poolFor(book, proposals.parseTarget("world:金手指"));
    assert.equal(pool.sections.laws.current, "一次只能用一次\n");
    assert.equal(pool.sections.cost.accepted_pool.length, 0);
    assert.equal(pool.sections.cost.candidates[0].status, "rejected");
  }));
});

describe("faction documents", () => {
  it("accepts structured faction sections and materializes them", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "faction:house_baenre", section: "identity", op: "create", after: { name: "巴恩爾家", form: "house", rank_id: "matron_mother" } },
        { item_id: "i2", target: "faction:house_baenre", section: "succession", op: "create", after: { law: "matrilineal_first_female", rival_ids: ["character:quarra"] } },
      ],
    });
    proposals.acceptProposal(book, record.id, { items: ["i1"], reason: "繼承法再議" });

    const pool = proposals.poolFor(book, proposals.parseTarget("faction:house_baenre"));
    assert.deepEqual(pool.sections.identity.current, { name: "巴恩爾家", form: "house", rank_id: "matron_mother" });
    assert.equal(pool.sections.succession.accepted_pool.length, 0);

    proposals.materialize(book, proposals.parseTarget("faction:house_baenre"), { apply: true });
    const factionDir = join(book, "settings/factions");
    const [factionFile] = readdirSync(factionDir);
    const document = JSON.parse(readFileSync(join(factionDir, factionFile), "utf8"));
    assert.match(document.id, /^[0-9a-f]{16}$/u);
    assert.equal(document.kind, "faction");
    assert.deepEqual(document.sections.identity, { name: "巴恩爾家", form: "house", rank_id: "matron_mother" });
    assert.equal(document.sections.succession, undefined);

    const factionSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/faction.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(factionSchema, document, factionSchema, "$", jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"))), []);
  }));
});

describe("structured kinds", () => {
  it("derives structured sections for world and synopsis", () => {
    assert.ok(proposals.sectionsFor("world").includes("laws"));
    assert.ok(proposals.sectionsFor("synopsis").includes("arc"));
    assert.ok(proposals.sectionsFor("book-outline").includes("volumes"));
    assert.ok(proposals.sectionsFor("scene-plan").includes("scenes"));
    assert.ok(proposals.sectionsFor("prose-style").includes("voice"));
    assert.ok(proposals.sectionsFor("relationship-map").includes("edges"));
    assert.ok(proposals.sectionsFor("visual-setting").includes("characters"));
    assert.ok(proposals.sectionsFor("image-prompt-set").includes("entries"));
    assert.ok(proposals.sectionsFor("tracking-knowledge").includes("learned_from"));
    assert.ok(proposals.sectionsFor("tracking-knowledge").includes("holder_id"));
  });

  it("materializes a premise with structured sections", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "premise", section: "direction", op: "replace", after: { genre: "黑暗奇幻", audience: "general" } }],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    proposals.materialize(book, proposals.parseTarget("premise"), { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/premise.json"), "utf8"));
    assert.equal(document.kind, "premise");
    assert.equal(document.id, null);
    assert.deepEqual(document.sections.direction, { genre: "黑暗奇幻", audience: "general" });
    const premiseSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json"), "utf8"));
    assert.deepEqual(require(join(scripts, "json-schema.js")).validate(premiseSchema, document), []);
  }));

});

describe("tracking targets", () => {
  it("addresses entry-backed tracking kinds at their own files", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", "{}\n");
    const ENTRY_TARGETS = [
      ["tracking-event:E001", "tracking/timeline/E001.json"],
      ["tracking-promise:F001", "tracking/foreshadow/F001.json"],
      ["tracking-character-state:lin_wan", "tracking/characters/lin_wan.json"],
      ["tracking-faction:kendo", "tracking/factions/kendo.json"],
      ["tracking-world:main", "tracking/world/main.json"]
    ];
    for (const [text, expected] of ENTRY_TARGETS) {
      const resolved = proposals.resolveTarget(book, proposals.parseTarget(text));
      assert.equal(resolved.relative, expected, text);
      assert.equal(resolved.apply, "tracking", text);
    }

    const LEDGER_TARGETS = [
      "tracking-knowledge:lin_wan/K001",
      "tracking-secret:S001",
      "tracking-relation:lin_wan/jiang_chen",
      "tracking-open-thread:T001"
    ];
    for (const text of LEDGER_TARGETS) {
      const resolved = proposals.resolveTarget(book, proposals.parseTarget(text));
      assert.equal(resolved.relative, "tracking/_tracking-state.json", text);
      assert.equal(resolved.apply, "tracking", text);
    }

    const record = proposals.createProposal(book, {
      node: "volume.settings-backfill",
      items: [{ item_id: "i1", target: "tracking-event:E001", op: "replace", after: "更新後的事件\n" }],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /tracking_commit/);
    assert.equal(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"), "{}\n");
  }));
});

describe("tracking views", () => {
  it("projects ledger entries to tracking targets without writing", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", JSON.stringify({
      last_chapter: 2,
      timeline_events: [{ id: "E001", story_time: "第一天", objective_fact: "戲台失火", characters: ["林晚"] }],
      foreshadow: [{ id: "F001", summary: "密信", status: "已埋" }],
      character_snapshots: {
        林晚: { beliefs: ["知道密信"], open_threads: ["找兇手"], relationships: ["與江晨互相利用"] },
      },
    }, null, 2) + "\n");
    write(book, "tracking/personal/lin_wan.json", JSON.stringify({
      character: "lin_wan",
      secrets: ["她簽過放棄書"],
      relations: [{ to: "jiang_chen", kind: "alliance" }],
    }, null, 2) + "\n");

    const views = proposals.trackingViews(book);
    const byTarget = Object.fromEntries(views.map((entry) => [proposals.formatTarget(entry.target), entry]));
    assert.equal(byTarget["tracking-event:E001"].value.objective_fact, "戲台失火");
    assert.equal(byTarget["tracking-promise:F001"].value.summary, "密信");
    assert.equal(byTarget["tracking-character-state:林晚"].value.beliefs[0], "知道密信");
    assert.equal(byTarget["tracking-knowledge:林晚/K001"].value.statement, "知道密信");
    assert.equal(byTarget["tracking-open-thread:林晚/T001"].value.summary, "找兇手");
    assert.equal(byTarget["tracking-open-thread:林晚/T001"].value.status, "open");
    assert.equal(byTarget["tracking-secret:lin_wan/S001"].value, "她簽過放棄書");
    const edge = byTarget["tracking-relation:lin_wan/personal-R001"].value;
    assert.equal(edge.kind, "alliance");
    assert.equal(edge.id, "rel-0001");
    assert.equal(edge.from, "character:lin_wan");
    assert.equal(edge.to, "character:jiang_chen");
    assert.equal(byTarget["tracking-relation:林晚/R001"], undefined, "自由文本關係不再冒充邊");
    proposalSchema.assertSchema(proposalSchema.loadSchema("tracking-relation.schema.json"),
      { schema_version: 1, kind: "tracking-relation", id: "lin_wan/personal-R001", sections: edge }, "tracking-relation");

    const onlyEvents = proposals.trackingViews(book, { type: "tracking-event" });
    assert.deepEqual(onlyEvents.map((entry) => proposals.formatTarget(entry.target)), ["tracking-event:E001"]);
  }));

  it("prefers a character entry file over the ledger snapshot", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", JSON.stringify({
      character_snapshots: {
        林晚: { beliefs: ["舊知識"], open_threads: ["舊線"], relationships: [] }
      }
    }, null, 2) + "\n");
    write(book, "tracking/characters/林晚.json", JSON.stringify({
      schema_version: 1,
      kind: "tracking-character",
      id: "林晚",
      sections: { beliefs: ["无", "新知識", "第二條"], open_threads: ["新線"], relationships: ["無"] }
    }, null, 2) + "\n");

    const views = proposals.trackingViews(book);
    const byTarget = Object.fromEntries(views.map((entry) => [proposals.formatTarget(entry.target), entry]));
    assert.equal(byTarget["tracking-knowledge:林晚/K001"].value.statement, "新知識");
    assert.equal(byTarget["tracking-knowledge:林晚/K002"].value.statement, "第二條");
    assert.equal(byTarget["tracking-open-thread:林晚/T001"].value.summary, "新線");
    assert.equal(byTarget["tracking-knowledge:林晚/K001"].source, "tracking/characters/林晚.json.beliefs[0]");
    assert.equal(byTarget["tracking-knowledge:林晚/K003"], undefined);
    assert.equal(byTarget["tracking-relation:林晚/R001"], undefined);
    assert.deepEqual(byTarget["tracking-character-state:林晚"].value.beliefs, ["新知識", "第二條"]);
  }));

  it("reads object-shaped ledger maps and commit entry files for events and promises", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", JSON.stringify({
      timeline: {
        E001: {
          id: "E001", story_time: "第一天", objective_fact: "戲台失火", reader_belief: "讀者看到火",
          reveal_status: "已揭示", reveal_chapter: 1, characters: ["林晚"],
          first_recorded_at_chapter: 1, updated_at_chapter: 1,
        },
      },
      foreshadow: {
        F001: {
          id: "F001", summary: "密信", status: "已埋", importance: "高",
          opened_at_chapter: 1, planned_at_chapter: null, updated_at_chapter: 1,
        },
      },
    }, null, 2) + "\n");
    write(book, "tracking/timeline/E002.json", JSON.stringify({
      schema_version: 1,
      kind: "tracking-event",
      id: "E002",
      origin: "tracking-commit",
      sections: {
        at: { chapter: 2, story_time: "第二天" },
        participants: ["character:林晚"],
        fact: "密信被燒",
        reader: { reveal_status: "hidden", reveal_chapter: null, belief: "讀者不知" },
        updated_at: { chapter: 2 },
      },
    }, null, 2) + "\n");
    write(book, "tracking/foreshadow/F002.json", JSON.stringify({
      schema_version: 1,
      kind: "tracking-promise",
      id: "F002",
      origin: "tracking-commit",
      sections: {
        summary: "遺書",
        opened_at: { chapter: 2 },
        due: null,
        status: "planted",
        ledger_status: "已埋",
        importance: "中",
        updated_at: { chapter: 2 },
      },
    }, null, 2) + "\n");

    const views = proposals.trackingViews(book);
    const byTarget = Object.fromEntries(views.map((entry) => [proposals.formatTarget(entry.target), entry]));
    assert.equal(byTarget["tracking-event:E001"].value.objective_fact, "戲台失火");
    assert.equal(byTarget["tracking-promise:F001"].value.summary, "密信");
    assert.equal(byTarget["tracking-event:E002"].value.objective_fact, "密信被燒");
    assert.equal(byTarget["tracking-promise:F002"].value.summary, "遺書");
  }));

  it("projects faction and world entry files", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", "{}\n");
    write(book, "tracking/factions/kendo.json", JSON.stringify({
      schema_version: 1, kind: "tracking-faction", id: "kendo", origin: "tracking-commit",
      sections: { influence: 42, stance: ["對學生會：公開敵對"] },
    }) + "\n");
    write(book, "tracking/world/main.json", JSON.stringify({
      schema_version: 1, kind: "tracking-world", id: "main", origin: "tracking-commit",
      sections: { facts: [{ id: "W1", statement: "魔法存在", reveal_status: "已揭示" }] },
    }) + "\n");

    const byTarget = Object.fromEntries(proposals.trackingViews(book).map((entry) => [proposals.formatTarget(entry.target), entry]));
    assert.equal(byTarget["tracking-faction:kendo"].value.influence, 42);
    assert.equal(byTarget["tracking-world:main"].value.facts[0].id, "W1");
  }));
});

describe("node decisions", () => {
  it("reports the latest attempt per node", () => withBook((book) => {
    const first = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "a\n" } }],
    });
    proposals.rejectProposal(book, first.id, { reason: "不行" });
    const second = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "b\n" } }],
    });
    proposals.acceptProposal(book, second.id, { all: true });
    proposals.createProposal(book, {
      node: "opening.book-outline",
      items: [{ item_id: "i1", target: "book-outline", section: "summary", op: "replace", after: "c\n" }],
    });

    const decisions = proposals.nodeDecisions(book);
    const core = decisions.find((entry) => entry.node === "opening.core");
    assert.equal(core.proposal_status, "accepted");
    assert.equal(core.attempt, 2);
    assert.equal(decisions.find((entry) => entry.node === "opening.book-outline").proposal_status, "pending");
    assert.equal(decisions.find((entry) => entry.node === "opening.settings"), undefined);
  }));
});

describe("materialize", () => {
  it("projects the accepted pool into the kind's JSON document", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [
        { item_id: "i1", target: "character:林晚", section: "psyche", op: "replace", after: { summary: "內向", fears: ["被看穿"] } },
        { item_id: "i2", target: "character:林晚", section: "voice", op: "replace", after: "冷淡\n" },
      ],
    });
    proposals.acceptProposal(book, record.id, { items: ["i1"], reason: "聲音再想" });

    const dry = proposals.materialize(book, proposals.parseTarget("character:林晚"));
    assert.equal(dry.path, "settings/characters/林晚.json");
    assert.deepEqual(dry.document.sections, { psyche: { summary: "內向", fears: ["被看穿"] } });

    proposals.materialize(book, proposals.parseTarget("character:林晚"), { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.kind, "character");
    assert.equal(document.id, mintXTag("characters.id", "林晚"));
    assert.deepEqual(document.sections, { psyche: { summary: "內向", fears: ["被看穿"] } });
    assert.equal(document.sections.voice, undefined);
  }));

  it("keeps the readable slug when a character document carries identity", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "character:lin-wan", section: "identity", op: "replace", after: { name: "林晚" } }],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    proposals.materialize(book, proposals.parseTarget("character:lin-wan"), { apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/characters/lin-wan.json"), "utf8"));
    assert.equal(document.id, mintXTag("characters.id", "lin-wan"));
    assert.deepEqual(document.sections.identity, { name: "林晚", slug: "lin-wan" });

    const characterSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json"), "utf8"));
    const coreSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
    const errors = require(join(scripts, "json-schema.js")).validate(characterSchema, document, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": coreSchema });
    assert.deepEqual(errors, []);
  }));

  it("materializes singleton and numbered kinds under canonical names", () => withBook((book) => {
    const core = proposals.createProposal(book, {
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "全書梗概\n" } }],
    });
    proposals.acceptProposal(book, core.id, { all: true });
    proposals.materialize(book, proposals.parseTarget("synopsis"), { apply: true });
    const synopsis = JSON.parse(readFileSync(join(book, "settings/synopsis.json"), "utf8"));
    assert.equal(synopsis.kind, "synopsis");
    assert.equal(synopsis.md_body, undefined);
    assert.deepEqual(synopsis.sections.notes, { text: "全書梗概\n" });

    const volume = proposals.createProposal(book, {
      node: "opening.volume-outline",
      items: [{ item_id: "i1", target: "volume-outline:2", section: "intent", op: "create", after: "第二卷\n" }],
    });
    proposals.acceptProposal(book, volume.id, { all: true });
    proposals.materialize(book, proposals.parseTarget("volume-outline:2"), { apply: true });
    const outline = JSON.parse(readFileSync(join(book, "outline/volume-02.json"), "utf8"));
    assert.equal(outline.kind, "volume-outline");
    assert.equal(outline.id, "2");
    assert.equal(outline.md_body, undefined);
    assert.equal(outline.sections.intent, "第二卷\n");
    const volumeSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/volume-outline.schema.json"), "utf8"));
    const coreSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(require(join(scripts, "json-schema.js")).validate(volumeSchema, outline, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": coreSchema }), []);
  }));

  it("is idempotent and refuses kinds without a document path", () => withBook((book) => {
    const record = proposals.createProposal(book, {
      node: "opening.settings",
      items: [{ item_id: "i1", target: "world:金手指", section: "laws", op: "create", after: [{ statement: "只能用一次" }] }],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    const target = proposals.parseTarget("world:金手指");

    proposals.materialize(book, target, { apply: true });
    const first = readFileSync(join(book, "settings/world/金手指.json"), "utf8");
    const second = proposals.materialize(book, target, { apply: true });
    assert.equal(second.changed, false);
    assert.equal(readFileSync(join(book, "settings/world/金手指.json"), "utf8"), first);

    assert.throws(() => proposals.materialize(book, proposals.parseTarget("chapter:1")), /尚未支援物化/);
  }));
});

describe("adopt", () => {
  it("writes prose, commits tracking and decides the proposal in one journaled step", () => withAdoptableBook(({ book, record, transaction }) => {
    const result = proposals.adoptProposal(book, record.id, { transaction });
    assert.equal(result.proposal_status, "accepted");
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "新的正文。\n");
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 1);
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.status, "done");
    assert.equal(journal.tracking.state_revision, state.state_revision);

    proposals.adoptProposal(book, record.id, { transaction });
    assert.equal(trackingCommit.loadState(book).state_revision, state.state_revision);
  }));

  it("blocks an undeclared change until a deviation reason is given", () => withAdoptableBook(({ book, record, transaction }) => {
    mkdirSync(join(book, "outline"), { recursive: true });
    writeFileSync(join(book, "outline/sequence-001.json"), JSON.stringify({
      schema_version: 1,
      kind: "sequence",
      id: "seq-001",
      plot_event_ref: "plot-event:E001",
      parts: [{ label: "開場", summary: "入局" }],
      beats: [{ serial_id: "B1", beat: "她走進書房" }],
      scenes: [{ id: "v1-s1", chapter: 1, order: 1, summary: "入局", scene_id: "s1" }],
      chapter_budget: 1,
      word_budget: 1000,
    }, null, 2) + "\n");

    assert.throws(
      () => proposals.adoptProposal(book, record.id, { transaction }),
      /節拍表未通過/
    );
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "舊的正文。\n");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);

    proposals.adoptProposal(book, record.id, { transaction, deviation: "作者同意多記位置" });
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.deviation, "作者同意多記位置");
  }, { newText: '<span x-beat="B1" x-pov="character:甲">新的正文。</span>\n' }));

  it("blocks committed trigger effects that the transaction does not carry", () => withAdoptableBook(({ book, record, transaction }) => {
    write(book, "tracking/records/ch-001.triggers.json", JSON.stringify({
      schema_version: 1,
      kind: "trigger-log",
      chapter: 1,
      records: [{
        point: { where: "beat", id: "B1" },
        id: "t1",
        ordinal: 1,
        event_slug: "evt-mystery",
        resolved: [{ path: "characters.無此人", after: {} }],
      }],
    }, null, 2) + "\n");

    assert.throws(
      () => proposals.adoptProposal(book, record.id, { transaction }),
      /觸發效果與交易不符/
    );
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "舊的正文。\n");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);

    proposals.adoptProposal(book, record.id, { transaction, deviation: "手動補記" });
  }));

  it("merges a story-sim tracking patch into the transaction", () => withAdoptableBook(({ book, record, transaction }) => {
    proposals.adoptProposal(book, record.id, {
      transaction,
      patch: { faction_snapshots: { b8c2579a1cd4e781: { influence: 30, stance: ["觀望"] } } },
    });
    const state = trackingCommit.loadState(book);
    assert.equal(state.factions["b8c2579a1cd4e781"].influence, 30);
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.deepEqual(journal.patch.faction_ids, ["b8c2579a1cd4e781"]);
  }));

  it("refuses a patch that disagrees with the transaction", () => withAdoptableBook(({ book, record, transaction }) => {
    transaction.faction_snapshots = { b8c2579a1cd4e781: { influence: 10 } };
    assert.throws(
      () => proposals.adoptProposal(book, record.id, {
        transaction,
        patch: { faction_snapshots: { b8c2579a1cd4e781: { influence: 20 } } },
      }),
      /衝突/
    );
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "舊的正文。\n");
    assert.throws(() => proposals.mergeTrackingPatch(transaction, { notes: {} }), /不支援的鍵/);
  }));
});

describe("cli", () => {
  it("creates, accepts and refuses unknown commands", () => withBook((book) => {
    const input = write(book, "input.json", JSON.stringify({
      node: "opening.core",
      items: [{ item_id: "i1", target: "synopsis", section: "notes", op: "replace", after: { text: "梗概\n" } }],
    }));
    assert.equal(proposals.main(["create", "--book", book, "--input", input]), 0);
    const pending = readFileSync(join(book, ".story/proposals/pending", readdirSync(join(book, ".story/proposals/pending"))[0]), "utf8");
    const id = JSON.parse(pending).id;

    assert.equal(proposals.main(["accept", "--book", book, "--id", id, "--all"]), 0);
    assert.equal(JSON.parse(readFileSync(join(book, "settings/synopsis.json"), "utf8")).sections.notes.text, "梗概\n");
    assert.equal(proposals.main(["nope"]), 2);
  }));

  it("emits a JSON envelope for views", () => withBook((book) => {
    write(book, "tracking/_tracking-state.json", "{}\n");
    const result = spawnSync(execPath, [join(scripts, "proposal.js"), "views", "--book", book, "--json"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.schema, "story-proposal/v1");
  }));
});

describe("accept: chapter paragraphs", () => {
  const PROSE = "第一段。\n\n第二段。\n\n第三段。\n";

  it("accepts a subset of paragraph replacements and leaves the rest", () => withBook((book) => {
    const file = write(book, "chapters/第001章_測試.md", PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [
        { item_id: "p1", target: "chapter:1", section: "p1", op: "replace", after: "第一段改。" },
        { item_id: "p2", target: "chapter:1", section: "p2", op: "replace", after: "第二段改。" },
      ],
    });
    const result = proposals.acceptProposal(book, record.id, { items: ["p1"], reason: "只收第一段" });
    assert.equal(readFileSync(file, "utf8"), "第一段改。\n\n第二段。\n\n第三段。\n");
    assert.equal(result.items.find((item) => item.item_id === "p1").item_status, "accepted");
    assert.equal(result.items.find((item) => item.item_id === "p2").item_status, "rejected");
  }));

  it("refuses an out-of-range paragraph and writes nothing", () => withBook((book) => {
    const file = write(book, "chapters/第001章_測試.md", PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [{ item_id: "p9", target: "chapter:1", section: "p9", op: "replace", after: "不存在。" }],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /段落索引超出範圍/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));
});
