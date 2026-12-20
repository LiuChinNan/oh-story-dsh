import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const trackingCommit = require(join(repoRoot, "packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const proposals = require(join(repoRoot, "packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));

/**
 * 從已 commit 的 demo 書派生單元測試用書本 fixture。
 * 不在磁碟上複製 356K 的 demo 書；每个场景都在暫存目錄裡對副本做最小變異，
 * 用完即刪。demo 書本身唯讀，任何场景都不回寫。
 */

// demo 書的絕對路徑：本檔在 scripts/tests/helpers/，demo 書在 scripts/demo-fixtures/story/ 下。
// 基底就是 checkpoint-load 的 subfeature 書（第 9–13 章完整小型書）；旧的 antqueen-checkpoint
// 最小切片與其重複，已由本書取代（見 2026-12-21 fixture-consolidation 決策筆記）。
export const BASE_BOOK = fileURLToPath(new URL("../../demo-fixtures/story/antqueen-sub-checkpoint-load", import.meta.url));

const STORY_FIXTURES = fileURLToPath(new URL("../../demo-fixtures/story", import.meta.url));

/** Every story fixture on disk, by directory name; nothing to keep in sync by hand. */
export function fixtureBookNames() {
  return readdirSync(STORY_FIXTURES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Resolve one named story fixture, refusing a name that is not a directory. */
export function fixtureBook(name) {
  const dir = join(STORY_FIXTURES, String(name));
  if (!existsSync(dir)) throw new Error(`unknown story fixture: ${String(name)}`);
  return dir;
}

/** Copy a whole named fixture into a temp dir, run against it and remove it. */
export function withFixtureBook(name, run) {
  const book = mkdtempSync(join(tmpdir(), "story-fixture-"));
  try {
    cpSync(fixtureBook(name), book, { recursive: true });
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/** A temp book directory with guaranteed cleanup, on success and on throw. */
export function withTempBook(prefix, run) {
  const book = mkdtempSync(join(tmpdir(), `${String(prefix)}-`));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const BOOK_NAME = "蟻后的前夜";

/**
 * 把 demo 書的 tracking/（一律）與 chapters/（僅當 chapters: true）複製進 target。
 * target 不存在會先建立；已存在的同名檔案會被覆蓋。
 */
export function copyFixtureBook(target, { chapters = false, book = BASE_BOOK } = {}) {
  mkdirSync(target, { recursive: true });
  cpSync(join(book, "tracking"), join(target, "tracking"), { recursive: true });
  if (chapters) {
    cpSync(join(book, "chapters"), join(target, "chapters"), { recursive: true });
  }
  return target;
}

/** 讀出 checkpoint 底账（tracking/_tracking-state.json）為物件。 */
export function readCheckpoint(book) {
  return JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
}

function checkpointPath(book) {
  return join(book, "tracking/_tracking-state.json");
}

function writeCheckpoint(book, value) {
  writeFileSync(checkpointPath(book), `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * 依序回傳 manifest 登記的條目檔相對路徑（盤上已按 path 排序）。
 */
export function entryPaths(book) {
  const manifest = readCheckpoint(book).manifest;
  if (!Array.isArray(manifest)) {
    throw new Error("fixture book checkpoint has no manifest; entryPaths needs a checkpoint");
  }
  return manifest.map((row) => row.path);
}

/**
 * tampered 與 missing-entry 場景作用的條目。
 * 注意：基底書的所有 characters/ 條目都是 active core character，
 * 動它們任何一個都會讓 loadState 以「active core character … has no current snapshot」失敗。
 * 因此這裡取 manifest 中第一個「缺席不會破壞底账不變量」的條目：
 * 非 characters/、或characters/ 但不在 active_character_names 裡的條目。
 */
export function scenarioEntryPath(book) {
  const checkpoint = readCheckpoint(book);
  const active = new Set(checkpoint.context?.active_character_names ?? []);
  const row = (checkpoint.manifest ?? []).find((item) => {
    if (!String(item.path).startsWith("characters/")) return true;
    return !active.has(basename(item.path, ".json"));
  });
  if (!row) {
    throw new Error("no manifest entry tolerates tampering or removal in this fixture book");
  }
  return row.path;
}

/** 逐字翻轉一個 ASCII 位元組（把 "tracking-commit" 的首字元 t 改成 u），其餘位元組不變。 */
function tamperOneByte(filePath) {
  const bytes = readFileSync(filePath);
  const anchor = bytes.indexOf(Buffer.from("tracking-commit"));
  if (anchor < 0) {
    throw new Error(`cannot locate an origin marker to tamper in ${filePath}`);
  }
  bytes[anchor] ^= 1;
  writeFileSync(filePath, bytes);
}

function applyScenario(scenario, book) {
  switch (scenario) {
    case "checkpoint":
      return;
    case "legacy": {
      // 刪掉 manifest，條目檔維持原樣（保留 origin "tracking-commit" 標記）。
      const checkpoint = readCheckpoint(book);
      delete checkpoint.manifest;
      writeCheckpoint(book, checkpoint);
      return;
    }
    case "tampered": {
      // 只動條目檔一個位元組，manifest 完全不變，摘要因此對不上。
      tamperOneByte(join(book, "tracking", scenarioEntryPath(book)));
      return;
    }
    case "missing-entry": {
      rmSync(join(book, "tracking", scenarioEntryPath(book)), { force: true });
      return;
    }
    case "untrusted-extra": {
      // 寫一個未被 manifest 登記、但帶 origin 標記與 sections 的額外角色檔。
      const extra = join(book, "tracking", "characters", "新角色.json");
      mkdirSync(dirname(extra), { recursive: true });
      writeFileSync(
        extra,
        `${JSON.stringify(
          {
            schema_version: 1,
            kind: "tracking-character",
            id: "新角色",
            origin: "tracking-commit",
            sections: { identity: "路人", beliefs: ["不該被讀"] },
          },
          null,
          2
        )}\n`
      );
      return;
    }
    default:
      throw new Error(`unknown book fixture scenario: ${scenario}`);
  }
}

/**
 * 建暫存目錄、複製 demo 書的 tracking/、套用場景變異，再 await run(book)。
 * 無論 run 成功或丟例外，一律刪除整個暫存目錄後才把結果／例外傳出去。
 * run 拿到的是暫存目錄本身（它就是書本根目錄）。
 */
export async function withBookFixture(scenario, run) {
  const book = mkdtempSync(join(tmpdir(), `book-fixture-${BOOK_NAME}-`));
  try {
    copyFixtureBook(book);
    applyScenario(scenario, book);
    return await run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

export const SCENARIOS = ["checkpoint", "legacy", "tampered", "missing-entry", "untrusted-extra"];

/** Minimal valid tracking init input, shared by the tracking tests. */
export function trackingInitDocument({
  active = [],
  snapshots = {},
  position = { volume: "第一卷", volume_start_chapter: 1, story_time: "起點", scene: "開場" },
} = {}) {
  return {
    schema_version: 1,
    book_title: "測試書",
    last_chapter: 0,
    context: {
      position,
      long_term_constraints: [],
      active_character_names: active,
      continuity_risks: [],
    },
    character_snapshots: snapshots,
    foreshadow: [],
    timeline_events: [],
  };
}

/**
 * A book ready for the adopt flow: one chapter on disk, a committed tracking
 * checkpoint, and a pending chapter proposal with its tracking transaction.
 * `run` receives { book, record, transaction, chapterPath, newText } and the
 * temp dir is removed afterwards.
 */
export function withAdoptableBook(run, { oldText = "舊的正文。\n", newText = "新的正文。\n", chapter = 1 } = {}) {
  const book = mkdtempSync(join(tmpdir(), "adoptable-book-"));
  try {
    const chapterPath = join(book, "chapters", `第${String(chapter).padStart(3, "0")}章_開場.md`);
    mkdirSync(dirname(chapterPath), { recursive: true });
    writeFileSync(chapterPath, oldText, "utf8");
    trackingCommit.initialize(book, trackingInitDocument());
    const record = proposals.createProposal(book, {
      node: "volume.chapter.write",
      items: [{ item_id: "i1", target: `chapter:${chapter}`, op: "replace", after: newText }],
    });
    const { document } = trackingCommit.draftTransaction(book, chapter);
    document.chapter_title = "開場";
    document.delta.result = "主角入局";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "書房";
    return run({ book, record, transaction: document, chapterPath, newText });
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}
