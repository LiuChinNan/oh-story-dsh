import { describe, expect, it } from "vitest";
import type { WorkspaceFile } from "../src/plugin-contract.js";
import {
  activeBookRoot,
  bookRootForPath,
  bookRoots,
  chapterNumbers,
  chapterOutlineNumbers,
  deriveFlowProjectState,
  EMPTY_FLOW_CHECKS,
  flowChecksKey,
  flowLayoutForBook,
  isShortStoryBook,
  NOVEL_STUDIO_LAYOUT,
  OH_STORY_LAYOUT,
  parsePipelineState,
  parseProposalRecord,
  parseTrackingState,
  proposalGates,
  proposalGatesForBook,
  progressSource,
  readFlowChecks,
  resolveFlowChecks,
  toggleChapterCheck,
  toggleStepCheck,
  trackingStatePath,
  volumeOutlineNumbers,
  writeFlowChecks
} from "../src/client/story-flow-state.js";
import {
  BOOK_FILE_FAMILIES,
  SETTINGS_SUBDIRECTORY_FAMILIES
} from "../src/creative-paths.js";
import { currentChapter, nextStep, validateFlowState, volumeOutlineReady, settingsGateMet } from "../src/story-flow.js";

function file(path: string): WorkspaceFile {
  return { path, bytes: 1, version: "v1", kind: "text" };
}

const TRACKING = JSON.stringify({
  last_committed_chapter: 2,
  context: { position: { volume: "第一卷", volume_start_chapter: 1 } }
});

const BOOK_FILES: readonly WorkspaceFile[] = [
  file("settings/premise.md"),
  file("settings/synopsis.md"),
  file("settings/characters/甲.md"),
  file("settings/characters/乙.md"),
  file("settings/characters/丙.md"),
  file("settings/factions/门派.md"),
  file("outline/outline.md"),
  file("outline/volume-01.md"),
  ...Array.from({ length: 10 }, (_, index) => file(`outline/chapter-${String(index + 1).padStart(3, "0")}.md`)),
  file("chapters/第001章_开端.md"),
  file("chapters/第002章_继续.md"),
  file("tracking/_tracking-state.json")
];

describe("book roots", () => {
  it("resolves the root for single-book, multi-book and short-story layouts", () => {
    expect(bookRootForPath("settings/premise.md")).toBe("");
    expect(bookRootForPath("我的书/settings/premise.md")).toBe("我的书");
    expect(bookRootForPath("我的书/manuscript.md")).toBe("我的书");
    expect(bookRootForPath("notes/random.md")).toBeUndefined();
  });

  it("lists each book once and prefers the selected file's book", () => {
    const files = [file("甲书/settings/premise.md"), file("乙书/settings/characters/甲.md")];
    expect(new Set(bookRoots(files))).toEqual(new Set(["甲书", "乙书"]));
    expect(activeBookRoot(files, "乙书/settings/characters/甲.md")).toBe("乙书");
    expect(activeBookRoot(files, undefined)).toBe(bookRoots(files)[0]);
    expect(activeBookRoot([], undefined)).toBe("");
  });

  it("finds only the active book's Tracking state file", () => {
    const files = [file("甲书/tracking/_tracking-state.json"), file("乙书/追蹤/_tracking-state.json")];
    expect(trackingStatePath(files, "甲书")).toBe("甲书/tracking/_tracking-state.json");
    expect(trackingStatePath(files, "乙书")).toBe("乙书/追蹤/_tracking-state.json");
    expect(trackingStatePath(files, "")).toBeUndefined();
  });
});

describe("file name parsing", () => {
  it("expands chapter outline ranges and both spec-file languages", () => {
    const numbers = chapterOutlineNumbers([
      "outline/chapter-001-010.md",
      "outline/细纲_第12章.md",
      "outline/細綱_第013章.md",
      "outline/storyboard-001.md"
    ]);
    expect([...numbers].sort((left, right) => left - right)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13]);
  });

  it("reads volume outlines and manuscript chapter numbers", () => {
    expect([...volumeOutlineNumbers(["outline/volume-01.md", "outline/卷綱_第2卷.md"])]).toEqual([1, 2]);
    expect([...chapterNumbers(["chapters/第001章_开端.md", "正文/第12章_旧名.md", "chapters/notes.md"])]).toEqual([1, 12]);
  });
});

describe("Tracking snapshot", () => {
  it("tolerates malformed JSON and wrong field types", () => {
    expect(parseTrackingState("{broken")).toBeUndefined();
    expect(parseTrackingState("[]")).toBeUndefined();
    expect(parseTrackingState("{}")).toEqual({ lastChapter: 0, volumeLabel: undefined, volumeStartChapter: 1 });
    expect(parseTrackingState(JSON.stringify({ last_chapter: -1, context: { position: { volume_start_chapter: 0 } } })))
      .toEqual({ lastChapter: 0, volumeLabel: undefined, volumeStartChapter: 1 });
    expect(parseTrackingState(JSON.stringify({ last_chapter: 1.5, context: { position: { volume: "  " } } })))
      .toEqual({ lastChapter: 0, volumeLabel: undefined, volumeStartChapter: 1 });
  });

  it("reads the writing position", () => {
    expect(parseTrackingState(TRACKING)).toEqual({ lastChapter: 2, volumeLabel: "第一卷", volumeStartChapter: 1 });
  });

  it("prefers the stored last_committed_chapter over the init-input last_chapter", () => {
    expect(parseTrackingState(JSON.stringify({ last_committed_chapter: 3, last_chapter: 9 }))?.lastChapter).toBe(3);
    expect(parseTrackingState(JSON.stringify({ last_chapter: 9 }))?.lastChapter).toBe(9);
  });

  it("selects the progress file that belongs to each layout", () => {
    expect(progressSource(BOOK_FILES, "")?.path).toBe("tracking/_tracking-state.json");
    expect(progressSource(BOOK_FILES, "")?.parse(TRACKING)).toEqual({ lastChapter: 2, volumeLabel: "第一卷", volumeStartChapter: 1 });
  });
});

describe("deriveFlowProjectState", () => {
  it("returns an empty state for an empty workspace", () => {
    const state = deriveFlowProjectState({ files: [], bookRoot: "" });
    expect(state.book).toEqual({
      interviewDone: false,
      coreDone: false,
      outlineDone: false,
      firstVolumeOutlineDone: false,
      firstTenChapterOutlinesDone: false
    });
    expect(state.volume.chapters).toEqual([]);
    expect(validateFlowState(state)).toEqual([]);
  });

  it("proves the book tier and settings gate from file names", () => {
    const tracking = parseTrackingState(TRACKING);
    const state = deriveFlowProjectState({ files: BOOK_FILES, bookRoot: "", tracking });
    expect(state.book).toEqual({
      interviewDone: true,
      coreDone: true,
      outlineDone: true,
      firstVolumeOutlineDone: true,
      firstTenChapterOutlinesDone: true
    });
    expect(state.settings).toEqual({ characters: 3, factions: 1, worldview: 0, drafts: 0 });
    expect(settingsGateMet(state)).toBe(true);
    expect(volumeOutlineReady(state)).toBe(true);
    expect(validateFlowState(state)).toEqual([]);
  });

  it("adopts tracked chapters and keeps the next chapter open", () => {
    const state = deriveFlowProjectState({ files: BOOK_FILES, bookRoot: "", tracking: parseTrackingState(TRACKING) });
    expect(state.volume.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(state.volume.chapters.every((chapter) => chapter.actions.length === 5)).toBe(true);
    expect(currentChapter(state)).toEqual({ number: 3, actions: [] });
  });

  it("marks a written chapter and merges explicit checks, one prefix step at a time", () => {
    const files = [...BOOK_FILES, file("chapters/第003章_新章.md")];
    const tracking = parseTrackingState(TRACKING);
    const written = deriveFlowProjectState({ files, bookRoot: "", tracking });
    expect(written.volume.chapters.at(-1)).toEqual({ number: 3, actions: ["write"] });

    const checked = deriveFlowProjectState({
      files,
      bookRoot: "",
      tracking,
      checks: toggleChapterCheck(EMPTY_FLOW_CHECKS, "volume.chapter.deslop", 3)
    });
    expect(checked.volume.chapters.at(-1)).toEqual({ number: 3, actions: ["write", "deslop"] });
    // A later action cannot jump over an earlier uncompleted one.
    const skipping = deriveFlowProjectState({
      files,
      bookRoot: "",
      tracking,
      checks: toggleChapterCheck(EMPTY_FLOW_CHECKS, "volume.chapter.revise", 3)
    });
    expect(skipping.volume.chapters.at(-1)).toEqual({ number: 3, actions: ["write"] });
  });

  it("reports a chapter gap to the flow validator instead of hiding it", () => {
    const files = [file("chapters/第002章_b.md"), file("chapters/第005章_e.md")];
    const state = deriveFlowProjectState({ files, bookRoot: "" });
    expect(state.volume.chapters.map((chapter) => chapter.number)).toEqual([2, 5]);
    expect(validateFlowState(state)).toContain("第 2 章尚未採用，不能開始第 5 章");
  });

  it("accepts explicit checks for steps the disk cannot prove", () => {
    const state = deriveFlowProjectState({
      files: BOOK_FILES,
      bookRoot: "",
      tracking: parseTrackingState(TRACKING),
      checks: toggleStepCheck(toggleStepCheck(EMPTY_FLOW_CHECKS, "volume.checkup"), "volume.settings-backfill")
    });
    expect(state.volume.checkupDone).toBe(true);
    expect(state.volume.settingsBackfillDone).toBe(true);
  });

  it("caps volume outlines at the engine maximum", () => {
    const files = Array.from({ length: 24 }, (_, index) => file(`outline/chapter-${String(index + 1).padStart(3, "0")}.md`));
    const state = deriveFlowProjectState({ files, bookRoot: "" });
    expect(state.volume.chapterOutlines).toBe(12);
    expect(volumeOutlineReady(state)).toBe(true);
  });

  it("keeps books separate in a multi-book workspace", () => {
    const files = [
      file("甲书/settings/characters/一.md"),
      file("甲书/settings/characters/二.md"),
      file("甲书/settings/characters/三.md"),
      file("甲书/settings/world/规则.md"),
      file("乙书/settings/characters/孤.md")
    ];
    const first = deriveFlowProjectState({ files, bookRoot: "甲书" });
    const second = deriveFlowProjectState({ files, bookRoot: "乙书" });
    expect(first.settings).toEqual({ characters: 3, factions: 0, worldview: 1, drafts: 0 });
    expect(settingsGateMet(first)).toBe(true);
    expect(second.settings).toEqual({ characters: 1, factions: 0, worldview: 0, drafts: 0 });
    expect(settingsGateMet(second)).toBe(false);
  });

  it("recognises a short story and leaves the long flow untouched", () => {
    const files = [file("manuscript.md"), file("settings.md"), file("sections.md")];
    expect(isShortStoryBook(files, "")).toBe(true);
    expect(isShortStoryBook(BOOK_FILES, "")).toBe(false);
    const state = deriveFlowProjectState({ files, bookRoot: "" });
    expect(nextStep(state)?.id).toBe("book.interview");
  });
});

describe("novel-studio layout", () => {
  const NS_FILES: readonly WorkspaceFile[] = [
    file("book.json"),
    file("bible/story-core.md"),
    file("bible/style.md"),
    file("bible/characters/甲.md"),
    file("bible/characters/乙.md"),
    file("bible/characters/丙.md"),
    file("bible/factions/门派.md"),
    file("bible/drafts/草稿.md"),
    file("outline/book.md"),
    file("outline/volumes/vol-01.md"),
    ...Array.from({ length: 10 }, (_, index) => file(`outline/chapters/ch-${String(index + 1).padStart(4, "0")}.md`)),
    file("manuscript/ch-0001.md"),
    file("manuscript/ch-0002.md")
  ];

  it("detects the layout from the book markers", () => {
    expect(flowLayoutForBook(NS_FILES, "").id).toBe("novel-studio");
    expect(flowLayoutForBook(BOOK_FILES, "").id).toBe("oh-story");
  });

  it("reads bible, outline, manuscript and drafts with the same engine state", () => {
    expect(chapterNumbers(["manuscript/ch-0003.md"], NOVEL_STUDIO_LAYOUT)).toEqual(new Set([3]));
    expect(volumeOutlineNumbers(["outline/volumes/vol-02.md"], NOVEL_STUDIO_LAYOUT)).toEqual(new Set([2]));
    expect(chapterOutlineNumbers(["outline/chapters/ch-0007.md"], NOVEL_STUDIO_LAYOUT)).toEqual(new Set([7]));

    const state = deriveFlowProjectState({ files: NS_FILES, bookRoot: "" });
    expect(state.book).toEqual({
      interviewDone: true,
      coreDone: true,
      outlineDone: true,
      firstVolumeOutlineDone: true,
      firstTenChapterOutlinesDone: true
    });
    expect(state.settings).toEqual({ characters: 3, factions: 1, worldview: 0, drafts: 1 });
    expect(state.volume.chapterOutlines).toBe(10);
    expect(state.volume.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(state.volume.chapters[0]?.actions).toEqual(["write"]);
  });

  it("has no Tracking state file, so adoption stays an explicit check", () => {
    expect(trackingStatePath(NS_FILES, "")).toBeUndefined();
    expect(progressSource(NS_FILES, "")).toBeUndefined();
    const checked = deriveFlowProjectState({
      files: NS_FILES,
      bookRoot: "",
      checks: toggleChapterCheck(toggleChapterCheck(toggleChapterCheck(EMPTY_FLOW_CHECKS, "volume.chapter.deslop", 1), "volume.chapter.review", 1), "volume.chapter.revise", 1)
    });
    // Adoption is the Tracking marker, not a checkbox: the chapter stays open until it is committed.
    expect(checked.volume.chapters[0]?.actions).toEqual(["write", "deslop", "review", "revise"]);
  });

  it("reads adopted chapters from the pipeline state", () => {
    const pipeline = JSON.stringify({ profile: "full", done_chapters: [2, 1, 2], steps: [] });
    expect(parsePipelineState(pipeline)).toEqual({
      lastChapter: 2,
      volumeLabel: undefined,
      volumeStartChapter: 1,
      adoptedChapters: [1, 2]
    });
    expect(parsePipelineState("{broken")).toBeUndefined();
    expect(parsePipelineState("[]")).toBeUndefined();
    expect(parsePipelineState("{}")).toEqual({ lastChapter: 0, volumeLabel: undefined, volumeStartChapter: 1, adoptedChapters: [] });

    const files = [...NS_FILES, file(".studio/pipeline/current.json")];
    const source = progressSource(files, "");
    expect(source?.path).toBe(".studio/pipeline/current.json");
    const state = deriveFlowProjectState({ files, bookRoot: "", tracking: source?.parse(pipeline) });
    expect(state.volume.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(state.volume.chapters[0]?.actions).toEqual(["write", "deslop", "review", "revise", "adopt"]);
  });
});

describe("flow checks storage", () => {
  it("round-trips per workspace and tolerates malformed values", () => {
    const entries: Record<string, string> = {};
    const storage = {
      getItem: (key: string) => entries[key] ?? null,
      setItem: (key: string, value: string) => { entries[key] = value; }
    };
    const checks = toggleChapterCheck(toggleStepCheck(EMPTY_FLOW_CHECKS, "volume.checkup"), "volume.chapter.review", 4);
    writeFlowChecks(storage, "/novel", checks);
    expect(entries[flowChecksKey("/novel")]).toBeTypeOf("string");
    expect(readFlowChecks(storage, "/novel")).toEqual(checks);
    expect(readFlowChecks(storage, "/other")).toEqual(EMPTY_FLOW_CHECKS);

    entries[flowChecksKey("/novel")] = "{broken";
    expect(readFlowChecks(storage, "/novel")).toEqual(EMPTY_FLOW_CHECKS);
    expect(resolveFlowChecks({ steps: { a: true, b: false }, chapters: { x: [2, 2, -1, 1.5, 3] } }))
      .toEqual({ steps: { a: true }, chapters: { x: [2, 3] } });
  });

  it("toggles a step and a chapter off again", () => {
    const step = toggleStepCheck(toggleStepCheck(EMPTY_FLOW_CHECKS, "volume.checkup"), "volume.checkup");
    expect(step.steps).toEqual({});
    const chapter = toggleChapterCheck(toggleChapterCheck(EMPTY_FLOW_CHECKS, "volume.chapter.deslop", 3), "volume.chapter.deslop", 3);
    expect(chapter.chapters).toEqual({});
  });
});

describe("shared layout families", () => {
  it("keeps every accepted settings spelling in the workbench layout", () => {
    for (const name of SETTINGS_SUBDIRECTORY_FAMILIES.characters) expect(OH_STORY_LAYOUT.characters).toContain(`settings/${name}`);
    for (const name of SETTINGS_SUBDIRECTORY_FAMILIES.factions) expect(OH_STORY_LAYOUT.factions).toContain(`settings/${name}`);
    for (const name of SETTINGS_SUBDIRECTORY_FAMILIES.world) expect(OH_STORY_LAYOUT.world).toContain(`settings/${name}`);
    expect(OH_STORY_LAYOUT.premise).toEqual(BOOK_FILE_FAMILIES.premise);
    expect(OH_STORY_LAYOUT.synopsis).toEqual(BOOK_FILE_FAMILIES.synopsis);
    expect(OH_STORY_LAYOUT.bookOutline).toEqual(BOOK_FILE_FAMILIES.outline);
  });
});

describe("proposal decisions", () => {
  function item(target: string, status: string, reason?: string) {
    const colon = target.indexOf(":");
    return {
      item_id: "i1",
      target: colon < 0 ? { kind: target, id: null } : { kind: target.slice(0, colon), id: target.slice(colon + 1) },
      section: null,
      op: "replace",
      item_type: "change",
      parent_item_id: null,
      path_hint: null,
      before_sha256: null,
      after: "x",
      after_sha256: "a".repeat(64),
      item_status: status,
      rejection: reason === undefined ? null : { reason, at: "2026-12-12T00:00:00Z" }
    };
  }

  function record(id: string, node: string, attempt: number, status: string, items: ReturnType<typeof item>[] = []): string {
    return JSON.stringify({
      schema_version: 2,
      kind: "proposal",
      id,
      node,
      attempt,
      created_at: "2026-12-12T00:00:00Z",
      proposal_status: status,
      items,
      rejection: null,
      supersedes: null
    });
  }

  it("parses a proposal record tolerantly", () => {
    const parsed = parseProposalRecord(record("prop-1", "opening.core", 2, "rejected", [item("synopsis", "rejected", "太老套")]));
    expect(parsed?.node).toBe("opening.core");
    expect(parsed?.attempt).toBe(2);
    expect(parsed?.items[0]).toEqual({ target: "synopsis", status: "rejected", reason: "太老套" });
    expect(parseProposalRecord("{broken")).toBeUndefined();
    expect(parseProposalRecord(JSON.stringify({ id: "x" }))).toBeUndefined();
  });

  it("keeps the latest attempt per node and maps it to an engine step", () => {
    const gates = proposalGates([
      parseProposalRecord(record("prop-1", "opening.core", 1, "rejected", [item("synopsis", "rejected", "舊理由")]))!,
      parseProposalRecord(record("prop-2", "opening.core", 2, "pending", [item("synopsis", "pending")]))!
    ]);
    expect(gates).toHaveLength(1);
    expect(gates[0]?.stepId).toBe("book.core");
    expect(gates[0]?.status).toBe("pending");
    expect(gates[0]?.proposalId).toBe("prop-2");
  });

  it("keeps one gate per chapter and carries rejection reasons", () => {
    const gates = proposalGates([
      parseProposalRecord(record("prop-1", "volume.chapter.write", 1, "rejected", [item("chapter:1", "rejected", "動機斷裂")]))!,
      parseProposalRecord(record("prop-2", "volume.chapter.write", 2, "rejected", [item("chapter:2", "rejected", "沒有鋪墊")]))!
    ]);
    expect(gates.find((gate) => gate.chapters.includes(1))?.reasons).toEqual(["chapter:1：動機斷裂"]);
    expect(gates.find((gate) => gate.chapters.includes(2))?.reasons).toEqual(["chapter:2：沒有鋪墊"]);
  });

  it("ignores unknown nodes and drops stale duplicates per chapter", () => {
    const gates = proposalGates([
      parseProposalRecord(record("prop-1", "closing.checkup", 1, "rejected"))!,
      parseProposalRecord(record("prop-2", "volume.chapter.write", 1, "rejected", [item("chapter:1", "rejected", "舊")]))!,
      parseProposalRecord(record("prop-3", "volume.chapter.write", 2, "accepted", [item("chapter:1", "accepted")]))!
    ]);
    expect(gates.map((gate) => gate.proposalId)).toEqual(["prop-3"]);
  });

  it("reads only this book's proposal files", () => {
    const files = [
      file("book-a/.story/proposals/pending/prop-1.json"),
      file("book-a/.story/proposals/rejected/prop-2.json"),
      file("book-a/.story/proposals/notes.txt"),
      file("book-b/.story/proposals/pending/prop-3.json")
    ];
    const gates = proposalGatesForBook(files, "book-a", {
      "book-a/.story/proposals/pending/prop-1.json": record("prop-1", "opening.core", 1, "pending"),
      "book-a/.story/proposals/rejected/prop-2.json": record("prop-2", "book.outline", 1, "rejected"),
      "book-b/.story/proposals/pending/prop-3.json": record("prop-3", "opening.core", 1, "pending")
    });
    expect(gates.map((gate) => gate.proposalId).sort()).toEqual(["prop-1", "prop-2"]);
  });
});
