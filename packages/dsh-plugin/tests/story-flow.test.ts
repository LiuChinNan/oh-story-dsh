import { describe, expect, it } from "vitest";
import {
  CHAPTER_ACTIONS,
  MAX_VOLUME_CHAPTER_OUTLINES,
  MIN_VOLUME_CHAPTER_OUTLINES,
  STORY_FLOW_STEPS,
  nextStep,
  settingsGateMet,
  tierProgress,
  validateFlowState,
  type BookState,
  type ChapterActionId,
  type ChapterState,
  type FlowProjectState,
  type SettingsState,
  type VolumeState
} from "../src/story-flow.js";

const EMPTY_BOOK: BookState = {
  interviewDone: false,
  coreDone: false,
  outlineDone: false,
  firstVolumeOutlineDone: false,
  firstTenChapterOutlinesDone: false
};

const BOOK_DONE: BookState = {
  interviewDone: true,
  coreDone: true,
  outlineDone: true,
  firstVolumeOutlineDone: true,
  firstTenChapterOutlinesDone: true
};

const EMPTY_SETTINGS: SettingsState = { characters: 0, factions: 0, worldview: 0, drafts: 0 };
const GATE_OK: SettingsState = { characters: 3, factions: 1, worldview: 0, drafts: 12 };

const EMPTY_VOLUME: VolumeState = {
  number: 1,
  chapterOutlines: 0,
  chapters: [],
  checkupDone: false,
  settingsBackfillDone: false,
  nextStarted: false
};

const ADOPTED: ChapterActionId[] = CHAPTER_ACTIONS.map((action) => action.id);

interface StateOverrides {
  book?: BookState;
  settings?: SettingsState;
  volume?: VolumeState;
  closing?: { finished: boolean };
}

function state(overrides: StateOverrides = {}): FlowProjectState {
  return {
    book: overrides.book ?? EMPTY_BOOK,
    settings: overrides.settings ?? EMPTY_SETTINGS,
    volume: overrides.volume ?? EMPTY_VOLUME,
    closing: overrides.closing ?? { finished: false }
  };
}

function volume(overrides: Partial<VolumeState> = {}): VolumeState {
  return { ...EMPTY_VOLUME, ...overrides };
}

/** A volume whose 10–12 chapter outlines are already planned. */
function plannedVolume(overrides: Partial<VolumeState> = {}): VolumeState {
  return volume({ chapterOutlines: MIN_VOLUME_CHAPTER_OUTLINES, ...overrides });
}

function chapter(number: number, actions: ChapterActionId[]): ChapterState {
  return { number, actions };
}

function step(id: string) {
  const found = STORY_FLOW_STEPS.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`unknown step ${id}`);
  return found;
}

/** Book tier finished, settings gate met, volume outline planned. */
function ready(overrides: StateOverrides = {}): FlowProjectState {
  const base = state({
    book: BOOK_DONE,
    settings: GATE_OK,
    volume: volume({ chapterOutlines: MIN_VOLUME_CHAPTER_OUTLINES })
  });
  return {
    book: overrides.book ?? base.book,
    settings: overrides.settings ?? base.settings,
    volume: { ...base.volume, ...overrides.volume },
    closing: overrides.closing ?? base.closing
  };
}

describe("registry", () => {
  it("declares the per-chapter sequence as data", () => {
    expect(STORY_FLOW_STEPS.filter((candidate) => candidate.id.startsWith("volume.chapter.")).map((candidate) => candidate.action))
      .toEqual(CHAPTER_ACTIONS.map((action) => `chapter-${action.id}`));
  });

  it("computes done from state only", () => {
    const empty = state();
    expect(step("book.interview").done(empty)).toBe(false);
    expect(step("book.interview").done(empty)).toBe(false);
    expect(step("book.interview").done(state({ book: { ...EMPTY_BOOK, interviewDone: true } }))).toBe(true);
  });
});

describe("nextStep", () => {
  it("starts an empty project at the opening interview", () => {
    expect(nextStep(state())?.id).toBe("book.interview");
  });

  it("moves on once the interview and the story core are done", () => {
    expect(nextStep(state({ book: { ...EMPTY_BOOK, interviewDone: true } }))?.id).toBe("book.core");
    expect(nextStep(state({ book: { ...EMPTY_BOOK, interviewDone: true, coreDone: true } }))?.id).toBe("book.outline");
  });

  it("keeps the settings gate in front of chapter writing", () => {
    const blocked = ready({ settings: { characters: 2, factions: 1, worldview: 0, drafts: 99 } });
    expect(nextStep(blocked)?.id).toBe("book.settings-gate");
    expect(step("volume.chapter.write").requires(blocked)).toBe(false);

    const met = ready({ settings: GATE_OK });
    expect(nextStep(met)?.id).toBe("volume.chapter.write");
  });

  it("counts formal character files and factions/worldview but never drafts", () => {
    expect(settingsGateMet(state({ settings: { characters: 3, factions: 1, worldview: 0, drafts: 0 } }))).toBe(true);
    expect(settingsGateMet(state({ settings: { characters: 3, factions: 0, worldview: 1, drafts: 0 } }))).toBe(true);
    expect(settingsGateMet(state({ settings: { characters: 2, factions: 1, worldview: 1, drafts: 99 } }))).toBe(false);
  });

  it("needs 10–12 chapter outlines before the volume outline counts", () => {
    for (const count of [0, 9, 13]) {
      expect(step("volume.outline").done(ready({ volume: volume({ chapterOutlines: count }) }))).toBe(false);
    }
    for (const count of [MIN_VOLUME_CHAPTER_OUTLINES, MAX_VOLUME_CHAPTER_OUTLINES]) {
      expect(step("volume.outline").done(ready({ volume: volume({ chapterOutlines: count }) }))).toBe(true);
    }

    expect(nextStep(ready({ volume: volume({ chapterOutlines: 9 }) }))?.id).toBe("volume.outline");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 10 }) }))?.id).toBe("volume.chapter.write");
  });

  it("runs the five chapter actions in order and closes a chapter only after 採用", () => {
    const withActions = (actions: ChapterActionId[]) =>
      ready({ volume: plannedVolume({ chapters: [chapter(1, actions)] }) });

    expect(nextStep(withActions([]))?.id).toBe("volume.chapter.write");
    expect(nextStep(withActions(["write"]))?.id).toBe("volume.chapter.deslop");
    expect(nextStep(withActions(["write", "deslop"]))?.id).toBe("volume.chapter.review");
    expect(nextStep(withActions(["write", "deslop", "review"]))?.id).toBe("volume.chapter.revise");
    expect(nextStep(withActions(["write", "deslop", "review", "revise"]))?.id).toBe("volume.chapter.adopt");

    expect(step("volume.chapter.adopt").done(withActions(["write", "deslop", "review", "revise"]))).toBe(false);
    expect(step("volume.chapter.adopt").done(withActions(ADOPTED))).toBe(true);

    expect(nextStep(withActions(ADOPTED))?.id).toBe("volume.checkup");
    expect(nextStep(ready({ volume: plannedVolume({ chapters: [chapter(1, ADOPTED), chapter(2, [])] }) }))?.id)
      .toBe("volume.chapter.write");
  });

  it("recovers the missing action when a chapter is recorded out of order", () => {
    const outOfOrder = ready({ volume: plannedVolume({ chapters: [chapter(1, ["write", "review"])] }) });
    expect(nextStep(outOfOrder)?.id).toBe("volume.chapter.deslop");
  });

  it("skips steps the author switched off", () => {
    expect(nextStep(state(), { disabled: ["book.interview"] })?.id).toBe("book.core");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 9 }) }), { disabled: ["volume.outline"] })?.id)
      .toBe("volume.chapter.write");
    expect(nextStep(ready({ volume: plannedVolume({ chapters: [chapter(1, ["write"])] }) }), { disabled: ["volume.chapter.deslop"] })?.id)
      .toBe("volume.chapter.review");
  });
});

describe("tierProgress", () => {
  it("counts every tier on an empty project", () => {
    expect(tierProgress(state()).map(({ tier, done, total }) => [tier, done, total])).toEqual([
      ["book", 0, 6],
      ["volume", 0, 9],
      ["closing", 0, 1]
    ]);
  });

  it("counts finished steps and per-chapter action instances", () => {
    const progressed = ready({ volume: plannedVolume({ chapters: [chapter(1, ["write"])] }) });
    const [book, volumeTier, closing] = tierProgress(progressed);

    expect(book).toMatchObject({ done: 6, total: 6, next: null });
    expect(volumeTier).toMatchObject({ done: 2, total: 9 });
    expect(volumeTier?.next?.id).toBe("volume.chapter.deslop");
    expect(closing).toMatchObject({ done: 0, total: 1 });
  });

  it("drops disabled steps from the totals", () => {
    const [book] = tierProgress(state(), { disabled: ["book.interview"] });
    expect(book).toMatchObject({ tier: "book", done: 0, total: 5 });
    expect(book?.next?.id).toBe("book.core");
  });
});

describe("validateFlowState", () => {
  it("reports negative counts and chapter actions out of order", () => {
    const invalid = state({
      settings: { characters: -1, factions: 0, worldview: 0, drafts: -2 },
      volume: volume({ chapterOutlines: -3, chapters: [chapter(1, ["review"])] })
    });
    const errors = validateFlowState(invalid);

    expect(errors.some((error) => error.includes("settings.characters"))).toBe(true);
    expect(errors.some((error) => error.includes("settings.drafts"))).toBe(true);
    expect(errors.some((error) => error.includes("volume.chapterOutlines"))).toBe(true);
    expect(errors.some((error) => error.includes("第 1 章：動作順序錯誤"))).toBe(true);
  });

  it("reports chapters that start before the previous one is adopted", () => {
    const errors = validateFlowState(ready({
      volume: volume({ chapters: [chapter(1, ["write"]), chapter(2, [])] })
    }));
    expect(errors).toContain("第 1 章尚未採用，不能開始第 2 章");
  });

  it("reports duplicate chapter numbers", () => {
    const errors = validateFlowState(ready({
      volume: volume({ chapters: [chapter(1, ADOPTED), chapter(1, [])] })
    }));
    expect(errors).toContain("章號 1 重複");
  });

  it("accepts a clean in-progress state", () => {
    expect(validateFlowState(ready({ volume: volume({ chapters: [chapter(1, ["write"])] }) }))).toEqual([]);
  });
});
