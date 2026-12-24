import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * story-import 的逐章 tracking 匯入（import_chapter_tracking.js）。
 *
 * 規則是 2026-12-24 的製作人裁定（.agents/notes/proposed/architecture/
 * 2026-12-24-import-per-chapter-tracking.md）：匯入的 tracking 也每章一筆，
 * 走與 storyctl chapter apply 相同的 propose→Review→apply 預設閘門；
 * 缺證據的章節點名拒绝、零寫入，绝不猜或補佔位；init 的 last_chapter: N
 * 只留作「只有合併後終態證據」時的降級路徑。
 */

const require = createRequire(import.meta.url);
const skillScripts = resolve("packages/knowledge/oh-story/skills/story-import/scripts");
const TOOL_JS = join(skillScripts, "import_chapter_tracking.js");
const TRACKING_CLI = join(skillScripts, "tracking_commit.js");
const trackingCommit = require(join(skillScripts, "tracking_commit.js"));
const { mintXTag } = require(join(skillScripts, "x-tag.js"));

const CHAR_A = mintXTag("characters.id", "import-hero");
const CHAR_B = mintXTag("characters.id", "import-rival");
const PERSON_A = mintXTag("characters.id", "import-hero.inner");

const snapshot = (identity, location) => ({
  identity,
  location,
  goal: "查明字條的來歷",
  state: "平穩",
  abilities_resources: ["提燈"],
  relationships: ["與合夥人同查"],
  open_threads: ["追查字條"],
});

const personState = (throughChapter) => ({
  schema_version: 1,
  character_id: PERSON_A,
  character_slug: "import-hero.inner",
  name: "林承",
  health: 90,
  stress: 30,
  through_chapter: throughChapter,
  history: [{ chapter: throughChapter, event_slug: "warehouse", applied_effects: { stress: 5 }, note: "進入倉庫" }],
});

/** 完整、逐章都有本章證據的證據檔內容（第 1–3 章）。 */
function goodEvidence() {
  return {
    schema_version: 1,
    book_title: "測試書",
    chapters: [
      {
        chapter: 1,
        chapter_title: "碼頭",
        result: "林承在碼頭接到匿名字條，決定留下",
        character_changes: [{ name: CHAR_A, change: "從離開轉為留下" }],
        character_snapshots: { [CHAR_A]: snapshot("林承", "碼頭") },
        foreshadow_changes: [{ id: "F001", summary: "匿名字條的寄件人", opened_at_chapter: 1, status: "已埋", importance: "中" }],
        timeline_events: [{ id: "E001", story_time: "第一夜", objective_fact: "碼頭收到匿名字條", reader_note: "讀者以為是舊識所寫", reveal_status: "未揭示", characters: ["林承"] }],
        next_chapter_commitments: ["查明字條寄件人"],
        context_position: { story_time: "第一夜", scene: "碼頭" },
      },
      {
        chapter: 2,
        chapter_title: "倉庫",
        result: "秦朗加入，兩人循線找到倉庫",
        character_changes: [
          { name: CHAR_A, change: "結識秦朗並同行" },
          { name: CHAR_B, change: "加入調查" },
        ],
        character_snapshots: { [CHAR_A]: snapshot("林承", "倉庫"), [CHAR_B]: snapshot("秦朗", "倉庫") },
        personal_snapshots: { [PERSON_A]: personState(2) },
        constraints: ["倉庫地圖到手前不公開調查"],
        long_term_constraints: ["倉庫地圖到手前不公開調查"],
        active_character_names: [CHAR_A, CHAR_B],
        context_position: { story_time: "第二日", scene: "倉庫" },
      },
      {
        chapter: 3,
        chapter_title: "道謝",
        result: "字條寄件人揭曉為麵攤老闆娘",
        character_changes: [{ name: CHAR_A, change: "得知寄件人，決定道謝" }],
        character_snapshots: { [CHAR_A]: snapshot("林承", "客棧") },
        foreshadow_changes: [{ id: "F001", summary: "寄件人是麵攤老闆娘", opened_at_chapter: 1, status: "已回收", importance: "中" }],
        timeline_events: [{ id: "E001", story_time: "第一夜", objective_fact: "碼頭收到匿名字條", reader_note: "寄件人已揭曉", reveal_status: "已揭示", reveal_chapter: 3, characters: ["林承"] }],
        next_chapter_commitments: ["向老闆娘道謝"],
        context_position: { story_time: "第三日", scene: "客棧" },
      },
    ],
  };
}

/** 每章都缺必需證據：ch1 無 result（且欄位名打錯）、ch2 快照不全與 personal 越界、ch3 缺結束場景。 */
function gapEvidence() {
  const evidence = goodEvidence();
  delete evidence.chapters[0].result;
  evidence.chapters[0].reslt = "打錯欄位名的段落";
  delete evidence.chapters[1].character_snapshots[CHAR_A].goal;
  delete evidence.chapters[1].character_snapshots[CHAR_A].state;
  evidence.chapters[1].personal_snapshots[PERSON_A].through_chapter = 9;
  delete evidence.chapters[2].context_position.scene;
  return evidence;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function md5Of(file) {
  return createHash("md5").update(readFileSync(file)).digest("hex");
}

function treeOf(dir) {
  const found = {};
  const walk = (current, prefix) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      if (statSync(full).isDirectory()) walk(full, rel);
      else found[rel] = readFileSync(full);
    }
  };
  walk(dir, "");
  return found;
}

function withBook(run, prefix = "import-chapter-tracking-") {
  const book = mkdtempSync(join(tmpdir(), prefix));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/** 第 0 章的空主帳：逐章匯入的起跑線（見工具错误訊息與 import-tracking.md）。 */
function initChapterZeroBook(book) {
  trackingCommit.initialize(book, trackingInitDocument());
}

function writeEvidence(book, evidence) {
  const file = join(book, ".story", "work", "import-chapters.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  return file;
}

function runTool(book, input, extraArgs = []) {
  const result = spawnSync(process.execPath, [TOOL_JS, "--project", book, "--input", input, "--json", ...extraArgs], {
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, payload: result.stdout.trim() ? JSON.parse(result.stdout) : null };
}

function collectCandidateIds(reviewsRoot) {
  const ids = [];
  if (!existsSync(reviewsRoot)) return ids;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".json")) {
        const ledger = readJson(full);
        for (const item of ledger.candidates ?? []) ids.push(item.id);
      }
    }
  };
  walk(reviewsRoot);
  return ids;
}

describe("import_chapter_tracking: per-chapter tracking import for imported books", () => {
  it("(a) dry-run reports evidence gaps per chapter and writes nothing", () => withBook((book) => {
    initChapterZeroBook(book);
    const before = treeOf(join(book, "tracking"));
    const input = writeEvidence(book, gapEvidence());

    const run = runTool(book, input);
    assert.equal(run.status, 2, "有缺口時干跑要點名並非零退出");
    const byChapter = new Map(run.payload.chapters.map((row) => [row.chapter, row]));
    assert.equal(byChapter.get(1).status, "refused");
    assert.ok(byChapter.get(1).missing.some((line) => /missing_evidence: result/u.test(line)));
    assert.ok(byChapter.get(1).missing.some((line) => /reslt/u.test(line)), "打錯的欄位名要被點名");
    assert.equal(byChapter.get(2).status, "refused");
    assert.ok(byChapter.get(2).missing.some((line) => /character_snapshots\..+缺必填快照欄位（goal、state）/u.test(line)));
    assert.ok(byChapter.get(2).missing.some((line) => /through_chapter.*超過本章第 2 章/u.test(line)));
    assert.equal(byChapter.get(3).status, "refused");
    assert.ok(byChapter.get(3).missing.some((line) => /context_position\.scene/u.test(line)));

    const after = treeOf(join(book, "tracking"));
    for (const rel of Object.keys(before)) assert.ok(after[rel].equals(before[rel]), `干跑動到了 tracking/${rel}`);
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort(), "干跑新增了 tracking/ 檔案");
    assert.equal(existsSync(join(book, ".story", "reviews")), false, "干跑不能寫 Review 帳本");
    assert.equal(trackingCommit.loadState(book).state_revision, 0, "干跑不能推進主帳");

    // 證據齊全的干跑：逐章 ok、仍然零寫入。
    const goodInput = writeEvidence(book, goodEvidence());
    const goodRun = runTool(book, goodInput);
    assert.equal(goodRun.status, 0);
    assert.ok(goodRun.payload.chapters.every((row) => row.status === "ok"));
    assert.equal(goodRun.payload.would_commit, 3);
    assert.equal(goodRun.payload.wrote, false);
    const still = treeOf(join(book, "tracking"));
    for (const rel of Object.keys(before)) assert.ok(still[rel].equals(before[rel]), "齊全證據的干跑也不寫入");
  }));

  it("(b) missing required evidence refuses with named reasons and zero writes under --apply", () => withBook((book) => {
    initChapterZeroBook(book);
    const before = treeOf(join(book, "tracking"));
    const input = writeEvidence(book, gapEvidence());

    const run = runTool(book, input, ["--apply"]);
    assert.equal(run.status, 2);
    assert.equal(run.payload.failed_chapter, 1);
    assert.equal(run.payload.failed_stage, "check");
    assert.deepEqual(run.payload.committed, [], "證據不全時一個字都不寫");
    assert.match(run.stderr, /停在第 1 章/u);
    assert.match(run.stderr, /沒有任何一章被提交/u);

    const after = treeOf(join(book, "tracking"));
    for (const rel of Object.keys(before)) assert.ok(after[rel].equals(before[rel]), `被拒的 --apply 動到了 tracking/${rel}`);
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
    assert.equal(existsSync(join(book, ".story", "reviews")), false, "被拒的 --apply 不能寫 Review 帳本");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("(c) --apply commits 1..N through the propose→Review→apply gates and check --strict passes", () => withBook((book) => {
    initChapterZeroBook(book);
    const input = writeEvidence(book, goodEvidence());

    const run = runTool(book, input, ["--apply"]);
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.deepEqual(run.payload.committed.map((row) => row.chapter), [1, 2, 3]);
    assert.deepEqual(run.payload.committed.map((row) => row.state_revision), [1, 2, 3]);

    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 3, "last_committed_chapter 要等於 N");
    assert.equal(state.state_revision, 3, "checkpoint 的 state_revision 要等於 N");
    assert.ok(state.characters[CHAR_A] && state.characters[CHAR_B]);
    assert.equal(state.context.position.scene, "客棧", "context 停在最後一章的結束位置");
    for (const chapter of [1, 2, 3]) {
      assert.ok(existsSync(join(book, "tracking", "records", `ch-00${chapter}.md`)), `第${chapter}章的逐章記錄要存在`);
    }

    // 每章都要有 Review 候選（與 storyctl chapter apply 同一政策）。
    const candidates = collectCandidateIds(join(book, ".story", "reviews"));
    for (const id of [
      `1-r0-character-${CHAR_A}`,
      `2-r1-character-${CHAR_A}`,
      `2-r1-character-${CHAR_B}`,
      `2-r1-personal-${PERSON_A}`,
      `3-r2-character-${CHAR_A}`,
    ]) {
      assert.ok(candidates.includes(id), `缺少 Review 候選 ${id}`);
    }
    assert.deepEqual(
      run.payload.review_candidates.filter((row) => row.part === "personal").map((row) => row.candidate_id),
      [`2-r1-personal-${PERSON_A}`]
    );

    const check = spawnSync(process.execPath, [TRACKING_CLI, "check", "--project", book, "--strict"], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stdout + check.stderr);
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("(d) per-chapter import and one baseline init over the same end state preserve the same facts", () => {
    const perChapter = mkdtempSync(join(tmpdir(), "import-parity-chapters-"));
    const baseline = mkdtempSync(join(tmpdir(), "import-parity-baseline-"));
    try {
      initChapterZeroBook(perChapter);
      const run = runTool(perChapter, writeEvidence(perChapter, goodEvidence()), ["--apply"]);
      assert.equal(run.status, 0, run.stderr);
      const imported = trackingCommit.loadState(perChapter);

      // 同一終態走降級路徑：用逐章結果的合併終態做一筆 init（last_chapter: N）。
      const initDocument = {
        schema_version: 1,
        book_title: imported.book_title,
        last_chapter: 3,
        context: {
          position: imported.context.position,
          long_term_constraints: imported.context.long_term_constraints,
          active_character_names: imported.context.active_character_names,
          continuity_risks: imported.context.continuity_risks,
          recent_chapters: imported.context.recent_chapters,
          next_chapter_commitments: imported.context.next_chapter_commitments,
        },
        character_snapshots: imported.characters,
        foreshadow: Object.values(imported.foreshadow).map((row) => {
          const { updated_at_chapter, ...rest } = row;
          return rest;
        }),
        timeline_events: Object.values(imported.timeline).map((row) => {
          const { first_recorded_at_chapter, updated_at_chapter, ...rest } = row;
          return rest;
        }),
      };
      trackingCommit.initialize(baseline, initDocument);
      const merged = trackingCommit.loadState(baseline);

      // 共同事實逐位元組相同：沒有增減事實。唯一允許的差異是純簿記欄位
      // （條目頭頭的 state_revision、時間線事件的 first_recorded 章戳）：
      // 它們記錄的是交易幾筆、事件從哪章開始，不是書裡的新事實。
      const factsOf = (book) => {
        const tree = treeOf(join(book, "tracking"));
        const facts = {};
        for (const [rel, bytes] of Object.entries(tree)) {
          if (rel.startsWith("characters/") || rel.startsWith("foreshadow/") || rel.startsWith("timeline/")) {
            facts[rel] = bytes;
          }
        }
        return facts;
      };
      const mine = factsOf(perChapter);
      const theirs = factsOf(baseline);
      assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort(), "兩條路的條目檔清單不同（事實增減）");
      const withoutPath = (bytes, remove) => {
        const doc = JSON.parse(bytes.toString("utf8"));
        let target = doc.sections;
        const keys = remove.split(".");
        for (const key of keys.slice(0, -1)) target = target[key];
        delete target[keys[keys.length - 1]];
        return JSON.stringify(doc);
      };
      for (const rel of Object.keys(theirs)) {
        if (rel.startsWith("characters/")) {
          // 只排除交易計數的頭戳；through_chapter（截至第幾章）兩邊都要一致。
          assert.equal(withoutPath(mine[rel], "header.state_revision"), withoutPath(theirs[rel], "header.state_revision"), `${rel} 角色快照位元組不同`);
          const mineHeader = JSON.parse(mine[rel].toString("utf8")).sections.header;
          const theirHeader = JSON.parse(theirs[rel].toString("utf8")).sections.header;
          assert.equal(mineHeader.through_chapter, theirHeader.through_chapter, `${rel} 截至章不同`);
          continue;
        }
        if (rel.startsWith("foreshadow/")) {
          assert.ok(mine[rel].equals(theirs[rel]), `${rel} 伏筆條目位元組不同`);
          continue;
        }
        // 時間線：只排除 first_recorded 章戳（at.chapter），其餘逐位元組。
        assert.equal(withoutPath(mine[rel], "at.chapter"), withoutPath(theirs[rel], "at.chapter"), `${rel} 時間线条目不同`);
      }
      assert.deepEqual(imported.context, merged.context, "context（位置、約束、在場角色）要完全一致");

      // 逐章路徑多出來的都是證據本身的事實，不是捏造：逐章記錄、personal，
      // 以及時間线条目的 first_recorded_at_chapter（基線只能寫成第 N 章）。
      for (const chapter of [1, 2, 3]) {
        assert.ok(existsSync(join(perChapter, "tracking", "records", `ch-00${chapter}.md`)));
        assert.equal(existsSync(join(baseline, "tracking", "records", `ch-00${chapter}.md`)), false);
      }
      assert.equal(imported.timeline.E001.first_recorded_at_chapter, 1, "逐章路徑保留事件實際發生章");
      assert.equal(merged.timeline.E001.first_recorded_at_chapter, 3, "基線只能把發生章寫成截止章（這就是降級路徑的損失）");
      assert.equal(imported.state_revision, 3);
      assert.equal(merged.state_revision, 0);
    } finally {
      rmSync(perChapter, { recursive: true, force: true });
      rmSync(baseline, { recursive: true, force: true });
    }
  });

  it("(e) a chapter's personal_snapshots lands in tracking/personal and the manifest row", () => withBook((book) => {
    initChapterZeroBook(book);
    const evidence = goodEvidence();
    const run = runTool(book, writeEvidence(book, evidence), ["--apply"]);
    assert.equal(run.status, 0, run.stderr);

    const personalFile = join(book, "tracking", "personal", `${PERSON_A}.json`);
    assert.ok(existsSync(personalFile), "第 2 章證據的個人狀態要落到 tracking/personal");
    assert.deepEqual(readJson(personalFile), evidence.chapters[1].personal_snapshots[PERSON_A]);

    const state = trackingCommit.loadState(book);
    const row = state.manifest.find((item) => item.path === `personal/${PERSON_A}.json`);
    assert.ok(row, "checkpoint manifest 要登記 personal 條目");
    assert.equal(row.kind, "tracking-personal");
    assert.equal(row.id, PERSON_A);
    assert.equal(row.md5, md5Of(personalFile));
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("refuses a book without a chapter-zero state and a non-consecutive chapter list", () => withBook((book) => {
    mkdirSync(join(book, "chapters"), { recursive: true });
    const input = writeEvidence(book, goodEvidence());
    const missingState = runTool(book, input, ["--apply"]);
    assert.equal(missingState.status, 2);
    assert.match(missingState.stderr, /missing_tracking_state/u);
    assert.match(missingState.stderr, /last_chapter: 0/u, "錯誤訊息要指向開第 0 章狀態的下一步");

    initChapterZeroBook(book);
    const gapped = goodEvidence();
    gapped.chapters[1].chapter = 5;
    const badOrder = runTool(book, writeEvidence(book, gapped));
    assert.equal(badOrder.status, 2);
    assert.match(badOrder.stderr, /章節必須連續且從 1 起/u);

    const wrongBook = goodEvidence();
    wrongBook.book_title = "另一本書";
    const mismatch = runTool(book, writeEvidence(book, wrongBook));
    assert.equal(mismatch.status, 2);
    assert.match(mismatch.stderr, /book_title 不符/u);
  }));
});
