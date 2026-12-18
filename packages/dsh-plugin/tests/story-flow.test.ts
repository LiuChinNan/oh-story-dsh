import { describe, expect, it, vi } from "vitest";
import {
  CHAPTER_ACTIONS,
  FLOW_TIERS,
  MAX_VOLUME_CHAPTER_OUTLINES,
  MIN_FORMAL_CHARACTERS,
  MIN_VOLUME_CHAPTER_OUTLINES,
  MIN_WORLD_ENTRIES,
  STORY_FLOW_STEPS,
  blockedStep,
  currentChapter,
  findUnknownDependencies,
  nextStep,
  settingsGateMet,
  stepDependencies,
  stepIdForProposalNode,
  tierProgress,
  unknownStepDependencies,
  validateFlowState,
  type BookState,
  type ChapterActionId,
  type ChapterState,
  type FlowProjectState,
  type ProposalGate,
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

function adoptedChapters(count: number): ChapterState[] {
  return Array.from({ length: count }, (_, index) => chapter(index + 1, [...ADOPTED]));
}

function cloneState(current: FlowProjectState): FlowProjectState {
  return {
    book: { ...current.book },
    settings: { ...current.settings },
    volume: {
      ...current.volume,
      chapters: current.volume.chapters.map((entry) => ({ number: entry.number, actions: [...entry.actions] }))
    },
    closing: { ...current.closing }
  };
}

function appendChapterAction(current: FlowProjectState, action: ChapterActionId): void {
  const open = current.volume.chapters.find((entry) => !entry.actions.includes("adopt"));
  if (open) {
    open.actions.push(action);
    return;
  }
  current.volume.chapters.push({ number: current.volume.chapters.length + 1, actions: [action] });
}

/** Marks `stepId` complete in a copy of `current`, the way the author's editor would. */
function applyStep(stepId: string, current: FlowProjectState): FlowProjectState {
  const next = cloneState(current);
  switch (stepId) {
    case "book.interview":
      next.book.interviewDone = true;
      break;
    case "book.core":
      next.book.coreDone = true;
      break;
    case "book.outline":
      next.book.outlineDone = true;
      break;
    case "book.first-volume-outline":
      next.book.firstVolumeOutlineDone = true;
      break;
    case "book.first-ten-chapter-outlines":
      next.book.firstTenChapterOutlinesDone = true;
      break;
    case "book.settings-gate":
      next.settings.characters = Math.max(next.settings.characters, MIN_FORMAL_CHARACTERS);
      next.settings.factions = Math.max(next.settings.factions, MIN_WORLD_ENTRIES);
      break;
    case "volume.outline":
      next.volume.chapterOutlines = MIN_VOLUME_CHAPTER_OUTLINES;
      break;
    case "volume.chapter.write":
      appendChapterAction(next, "write");
      break;
    case "volume.chapter.deslop":
      appendChapterAction(next, "deslop");
      break;
    case "volume.chapter.review":
      appendChapterAction(next, "review");
      break;
    case "volume.chapter.revise":
      appendChapterAction(next, "revise");
      break;
    case "volume.chapter.adopt":
      appendChapterAction(next, "adopt");
      break;
    case "volume.checkup":
      next.volume.checkupDone = true;
      break;
    case "volume.settings-backfill":
      next.volume.settingsBackfillDone = true;
      break;
    case "volume.next-volume":
      next.volume.nextStarted = true;
      break;
    case "closing.finish":
      next.closing.finished = true;
      break;
    default:
      throw new Error(`walk cannot apply unknown step ${stepId}`);
  }
  return next;
}

/** The state an author is in right before `stepId` becomes the next step. */
function stateBefore(stepId: string): FlowProjectState {
  let current = state();
  for (let guard = 0; guard < 500; guard += 1) {
    const upcoming = nextStep(current);
    if (!upcoming) throw new Error(`flow blocked before reaching ${stepId}`);
    if (upcoming.id === stepId) return current;
    current = applyStep(upcoming.id, current);
  }
  throw new Error(`walk did not reach ${stepId}`);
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

    expect(currentChapter(withActions(["write", "deslop", "review", "revise"]))?.number).toBe(1);
    expect(step("volume.chapter.adopt").done(withActions(["write", "deslop", "review", "revise"]))).toBe(false);
    // 採用 closes one chapter; the next planned chapter becomes current.
    expect(currentChapter(withActions(ADOPTED))?.number).toBe(2);
    expect(nextStep(withActions(ADOPTED))?.id).toBe("volume.chapter.write");

    expect(step("volume.chapter.adopt").done(ready({ volume: plannedVolume({ chapters: adoptedChapters(10) }) }))).toBe(true);
    expect(nextStep(ready({ volume: plannedVolume({ chapters: adoptedChapters(10) }) }))?.id).toBe("volume.checkup");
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
    // Per-chapter instances count against the planned chapters, not just the recorded ones.
    expect(volumeTier).toMatchObject({ done: 2, total: 54 });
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
    expect(errors.some((error) => error.includes("第 1 章：动作顺序错误"))).toBe(true);
  });

  it("reports chapters that start before the previous one is adopted", () => {
    const errors = validateFlowState(ready({
      volume: volume({ chapters: [chapter(1, ["write"]), chapter(2, [])] })
    }));
    expect(errors).toContain("第 1 章尚未采用，不能开始第 2 章");
  });

  it("reports duplicate chapter numbers", () => {
    const errors = validateFlowState(ready({
      volume: volume({ chapters: [chapter(1, ADOPTED), chapter(1, [])] })
    }));
    expect(errors).toContain("章号 1 重复");
  });

  it("accepts a clean in-progress state", () => {
    expect(validateFlowState(ready({ volume: volume({ chapters: [chapter(1, ["write"])] }) }))).toEqual([]);
  });
});

describe("reachability", () => {
  it("reaches every registered step from an empty state without orphans", () => {
    const visited: string[] = [];
    let current = state();
    for (let guard = 0; guard < 500; guard += 1) {
      const upcoming = nextStep(current);
      if (!upcoming) break;
      visited.push(upcoming.id);
      current = applyStep(upcoming.id, current);
    }

    expect([...new Set(visited)]).toEqual(STORY_FLOW_STEPS.map((registered) => registered.id));
    expect(nextStep(current)).toBeNull();
    expect(tierProgress(current).every((entry) => entry.done === entry.total)).toBe(true);
    expect(validateFlowState(current)).toEqual([]);
  });

  it("registers every step id once", () => {
    const ids = STORY_FLOW_STEPS.map((registered) => registered.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("settings gate boundaries", () => {
  it("needs the third formal character and the first world entry", () => {
    const gate = (characters: number, factions: number, worldview: number) =>
      settingsGateMet(state({ settings: { characters, factions, worldview, drafts: 0 } }));
    expect(gate(2, 1, 1)).toBe(false);
    expect(gate(3, 0, 0)).toBe(false);
    expect(gate(3, 1, 0)).toBe(true);
    expect(gate(3, 0, 1)).toBe(true);
  });

  it("never counts drafts", () => {
    const withDrafts = (drafts: number) =>
      state({ settings: { characters: 2, factions: 1, worldview: 1, drafts } });
    expect(settingsGateMet(withDrafts(0))).toBe(false);
    expect(settingsGateMet(withDrafts(100))).toBe(false);
  });

  it("holds the gate step at the boundary", () => {
    const blocked = ready({ settings: { characters: 2, factions: 1, worldview: 1, drafts: 99 } });
    expect(nextStep(blocked)?.id).toBe("book.settings-gate");
    expect(step("volume.chapter.write").requires(blocked)).toBe(false);

    const met = ready({ settings: { characters: 3, factions: 0, worldview: 1, drafts: 0 } });
    expect(nextStep(met)?.id).toBe("volume.chapter.write");
  });
});

describe("volume outline boundaries", () => {
  it("treats 10 through 12 chapter outlines as ready and 9 or 13 as not", () => {
    const outlineDone = (count: number) =>
      step("volume.outline").done(ready({ volume: volume({ chapterOutlines: count }) }));

    expect(outlineDone(9)).toBe(false);
    expect(outlineDone(10)).toBe(true);
    expect(outlineDone(12)).toBe(true);
    expect(outlineDone(13)).toBe(false);

    expect(nextStep(ready({ volume: volume({ chapterOutlines: 9 }) }))?.id).toBe("volume.outline");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 10 }) }))?.id).toBe("volume.chapter.write");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 12 }) }))?.id).toBe("volume.chapter.write");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 13 }) }))?.id).toBe("volume.outline");
  });
});

describe("chapter action sequence", () => {
  it("walks all five actions in order for every planned chapter", () => {
    let current = ready({ volume: plannedVolume() });
    for (let number = 1; number <= MIN_VOLUME_CHAPTER_OUTLINES; number += 1) {
      expect(currentChapter(current)?.number).toBe(number);
      for (const action of CHAPTER_ACTIONS) {
        expect(nextStep(current)?.id).toBe(`volume.chapter.${action.id}`);
        current = applyStep(`volume.chapter.${action.id}`, current);
      }
    }
    expect(currentChapter(current)).toBeUndefined();
    expect(nextStep(current)?.id).toBe("volume.checkup");
  });

  it("accepts every clean prefix and reports the rest", () => {
    for (let length = 0; length <= CHAPTER_ACTIONS.length; length += 1) {
      const actions = CHAPTER_ACTIONS.slice(0, length).map((action) => action.id);
      expect(validateFlowState(ready({ volume: plannedVolume({ chapters: [chapter(1, actions)] }) }))).toEqual([]);
    }

    const invalid: ChapterActionId[][] = [
      ["deslop"],
      ["write", "review"],
      ["write", "deslop", "revise"],
      ["review", "write"],
      ["write", "write"]
    ];
    const unreported = invalid
      .map((actions) => ({
        actions: actions.join(" → "),
        errors: validateFlowState(ready({ volume: plannedVolume({ chapters: [chapter(1, actions)] }) }))
      }))
      .filter((entry) => entry.errors.length === 0);
    expect(unreported).toEqual([]);

    expect(validateFlowState(ready({ volume: plannedVolume({ chapters: [chapter(1, ["write", "review"])] }) })))
      .toContain("第 1 章：动作顺序错误（第 2 个应为 deslop，实际 review）");
  });
});

describe("volume checkup and planned chapters", () => {
  it("keeps the checkup closed until every planned chapter is adopted", () => {
    const one = ready({ volume: plannedVolume({ chapters: [chapter(1, ADOPTED)] }) });
    expect(currentChapter(one)).toEqual({ number: 2, actions: [] });
    expect(step("volume.checkup").requires(one)).toBe(false);
    expect(nextStep(one)?.id).toBe("volume.chapter.write");

    const nine = ready({ volume: plannedVolume({ chapters: adoptedChapters(9) }) });
    expect(currentChapter(nine)?.number).toBe(10);
    expect(step("volume.checkup").requires(nine)).toBe(false);
    expect(nextStep(nine)?.id).toBe("volume.chapter.write");

    const ten = ready({ volume: plannedVolume({ chapters: adoptedChapters(10) }) });
    expect(currentChapter(ten)).toBeUndefined();
    expect(step("volume.checkup").requires(ten)).toBe(true);
    expect(nextStep(ten)?.id).toBe("volume.checkup");
  });

  it("does not open a chapter past the plan", () => {
    const extra = ready({ volume: plannedVolume({ chapters: adoptedChapters(12) }) });
    expect(currentChapter(extra)).toBeUndefined();
    expect(step("volume.checkup").requires(extra)).toBe(true);
  });

  it("reports a checkup recorded before the planned chapters exist", () => {
    const errors = validateFlowState(ready({
      volume: plannedVolume({ chapters: [chapter(1, ADOPTED)], checkupDone: true })
    }));
    expect(errors).toContain("卷末体检已完成，但仍有章节尚未采用");
    expect(errors).toContain("卷末体检已完成，但章节数少于规划的章纲数");
  });
});

describe("tierProgress tiers", () => {
  it("reports every tier in declared order", () => {
    expect(tierProgress(state()).map((entry) => entry.tier)).toEqual([...FLOW_TIERS]);
  });

  it("counts planned chapter instances, not just recorded ones", () => {
    const volumeTier = tierProgress(ready({ volume: plannedVolume() }))
      .find((entry) => entry.tier === "volume");
    expect(volumeTier).toMatchObject({ done: 1, total: 54 });
    expect(volumeTier?.next?.id).toBe("volume.chapter.write");
  });

  it("counts adopted chapters per action instance", () => {
    const volumeTier = tierProgress(ready({
      volume: plannedVolume({ chapters: [chapter(1, ADOPTED), chapter(2, ADOPTED), chapter(3, ["write"])] })
    })).find((entry) => entry.tier === "volume");
    // outline 1 + write 3 + deslop 2 + review 2 + revise 2 + adopt 2
    expect(volumeTier).toMatchObject({ done: 12, total: 54 });
    expect(volumeTier?.next?.id).toBe("volume.chapter.deslop");
  });
});

describe("blocked vs complete", () => {
  it("is complete only when every enabled step is done", () => {
    const finished = ready({
      volume: plannedVolume({
        chapters: adoptedChapters(MIN_VOLUME_CHAPTER_OUTLINES),
        checkupDone: true,
        settingsBackfillDone: true,
        nextStarted: true
      }),
      closing: { finished: true }
    });
    expect(nextStep(finished)).toBeNull();
    expect(tierProgress(finished).every((entry) => entry.done === entry.total && entry.next === null)).toBe(true);
    expect(validateFlowState(finished)).toEqual([]);
  });

  it("shows a gated tier as unfinished with no next step instead of success", () => {
    const empty = state();
    const tiers = tierProgress(empty);
    expect(tiers.find((entry) => entry.tier === "book")).toMatchObject({ done: 0, total: 6 });
    expect(tiers.find((entry) => entry.tier === "book")?.next?.id).toBe("book.interview");
    expect(tiers.find((entry) => entry.tier === "volume")).toMatchObject({ done: 0, total: 9, next: null });
    expect(tiers.find((entry) => entry.tier === "closing")).toMatchObject({ done: 0, total: 1, next: null });
    expect(validateFlowState(empty)).toEqual([]);
  });

  it("keeps a gated step visible instead of skipping ahead", () => {
    const gated = ready({ settings: { characters: 2, factions: 0, worldview: 0, drafts: 9 } });
    expect(nextStep(gated)?.id).toBe("book.settings-gate");
    expect(step("book.settings-gate").done(gated)).toBe(false);
    expect(step("volume.chapter.write").requires(gated)).toBe(false);
  });
});

describe("disabled steps", () => {
  it("can disable and re-enable every registered step", () => {
    const failures = STORY_FLOW_STEPS.flatMap((registered) => {
      const before = stateBefore(registered.id);
      const enabled = nextStep(before)?.id;
      const disabled = nextStep(before, { disabled: [registered.id] })?.id;
      const reEnabled = nextStep(before)?.id;
      return enabled === registered.id && disabled !== registered.id && reEnabled === registered.id
        ? []
        : [{ id: registered.id, enabled, disabled, reEnabled }];
    });
    expect(failures).toEqual([]);
  });

  it("removes a prerequisite's gate when the prerequisite is disabled", () => {
    const unplanned = ready({ settings: EMPTY_SETTINGS, volume: volume({ chapterOutlines: 0 }) });
    expect(nextStep(unplanned)?.id).toBe("book.settings-gate");
    expect(nextStep(unplanned, { disabled: ["book.settings-gate"] })?.id).toBe("volume.outline");

    expect(nextStep(ready({ volume: volume({ chapterOutlines: 9 }) }))?.id).toBe("volume.outline");
    expect(nextStep(ready({ volume: volume({ chapterOutlines: 9 }) }), { disabled: ["volume.outline"] })?.id)
      .toBe("volume.chapter.write");

    // Disabling the outline step also stops gating the volume checkup on it.
    const nineAdopted = ready({ volume: volume({ chapterOutlines: 9, chapters: adoptedChapters(9) }) });
    expect(nextStep(nineAdopted, { disabled: ["volume.outline"] })?.id).toBe("volume.checkup");

    const adopted = ready({ volume: plannedVolume({ chapters: adoptedChapters(10) }) });
    expect(nextStep(adopted)?.id).toBe("volume.checkup");
    expect(nextStep(adopted, { disabled: ["volume.checkup"] })?.id).toBe("volume.settings-backfill");

    const checked = ready({ volume: plannedVolume({ chapters: adoptedChapters(10), checkupDone: true }) });
    expect(nextStep(checked)?.id).toBe("volume.settings-backfill");
    expect(nextStep(checked, { disabled: ["volume.settings-backfill"] })?.id).toBe("volume.next-volume");
  });

  it("drops a disabled repeating step from the volume totals", () => {
    const volumeTier = tierProgress(ready({ volume: plannedVolume() }), { disabled: ["volume.chapter.write"] })
      .find((entry) => entry.tier === "volume");
    expect(volumeTier).toMatchObject({ done: 1, total: 44 });
  });
});

describe("validateFlowState invalid inputs", () => {
  it("reports every negative or non-integer counter", () => {
    const errors = validateFlowState(state({
      settings: { characters: -1, factions: -1, worldview: -1, drafts: -1 },
      volume: volume({ number: 0, chapterOutlines: -1 })
    }));
    for (const field of [
      "settings.characters",
      "settings.factions",
      "settings.worldview",
      "settings.drafts",
      "volume.chapterOutlines"
    ]) {
      expect(errors.some((error) => error.includes(field))).toBe(true);
    }
    expect(errors.some((error) => error.includes("volume.number"))).toBe(true);

    expect(validateFlowState(state({ settings: { characters: 1.5, factions: 0, worldview: 0, drafts: 0 } })))
      .toEqual(["settings.characters 必须是非负整数（目前 1.5）"]);
  });

  it("reports unknown step ids passed as disabled", () => {
    expect(validateFlowState(state(), { disabled: ["book.interview"] })).toEqual([]);
    expect(validateFlowState(state(), { disabled: ["book.nope", "volume.chapter.write"] }))
      .toEqual(["未知的停用步骤 book.nope"]);
  });

  it("reports every duplicate chapter record", () => {
    const errors = validateFlowState(ready({
      volume: volume({
        chapters: [chapter(1, ADOPTED), chapter(1, []), chapter(2, ADOPTED), chapter(2, [])]
      })
    }));
    expect(errors.filter((error) => error.includes("重复"))).toEqual(["章号 1 重复", "章号 2 重复"]);
  });

  it("resolves every declared step dependency and reports a typo", () => {
    expect(unknownStepDependencies()).toEqual([]);
    expect(stepDependencies()).toEqual(expect.arrayContaining(["book.settings-gate", "volume.outline"]));
    expect(findUnknownDependencies(["a", "b"], ["a", "typo", "typo"])).toEqual(["typo"]);
    // The registry self-check feeds validateFlowState, so a typo cannot pass silently.
    expect(validateFlowState(state()).filter((error) => error.includes("未知的步骤依赖"))).toEqual([]);
  });

  it("registers after() dependencies at module load, so a bad id is reported from an empty state", async () => {
    // An empty project has no current chapter, so chapter requires() returns
    // before evaluating its gates. The ids must already be registered anyway.
    vi.resetModules();
    const fresh = await import("../src/story-flow.js");
    expect(fresh.nextStep(state())?.id).toBe("book.interview");
    expect(fresh.stepDependencies()).toEqual(expect.arrayContaining(["book.settings-gate", "volume.outline"]));
    expect(fresh.unknownStepDependencies([...fresh.stepDependencies(), "book.typo"])).toEqual(["book.typo"]);
  });
});

describe("proposal gates", () => {
  function gate(overrides: Partial<ProposalGate> & { stepId: string }): ProposalGate {
    const { stepId, ...rest } = overrides;
    return {
      stepId,
      node: stepId,
      status: "rejected",
      proposalId: "prop-x",
      attempt: 1,
      targets: [],
      chapters: [],
      reasons: [],
      ...rest
    };
  }

  it("maps proposal nodes to engine steps", () => {
    expect(stepIdForProposalNode("opening.core")).toBe("book.core");
    expect(stepIdForProposalNode("opening.settings")).toBe("book.settings-gate");
    expect(stepIdForProposalNode("volume.chapter-outlines")).toBe("volume.outline");
    expect(stepIdForProposalNode("volume.chapter.write")).toBe("volume.chapter.write");
    expect(stepIdForProposalNode("volume.next")).toBe("volume.next-volume");
    expect(stepIdForProposalNode("closing.checkup")).toBeUndefined();
    expect(stepIdForProposalNode("opening.rules")).toBeUndefined();
  });

  it("blocks the frontier on a rejected or partial proposal", () => {
    expect(nextStep(ready())?.id).toBe("volume.chapter.write");
    const blocked = { proposals: [gate({ stepId: "volume.chapter.write" })] };
    expect(nextStep(ready(), blocked)).toBeNull();
    expect(blockedStep(ready(), blocked)?.id).toBe("volume.chapter.write");
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", status: "partial" })] })).toBeNull();
    expect(tierProgress(ready(), blocked).find((entry) => entry.tier === "volume")?.next).toBeNull();
  });

  it("does not block on pending or accepted proposals", () => {
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", status: "pending" })] })?.id)
      .toBe("volume.chapter.write");
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", status: "accepted" })] })?.id)
      .toBe("volume.chapter.write");
    expect(blockedStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", status: "pending" })] })).toBeNull();
  });

  it("does not block a disabled step", () => {
    expect(nextStep(ready(), {
      disabled: ["volume.chapter.write"],
      proposals: [gate({ stepId: "volume.chapter.write" })]
    })?.id).toBe("volume.chapter.deslop");
  });

  it("matches chapter gates to the current chapter only", () => {
    expect(currentChapter(ready())?.number).toBe(1);
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", chapters: [2] })] })?.id)
      .toBe("volume.chapter.write");
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", chapters: [1] })] })).toBeNull();
    // A gate without chapter targets still blocks every chapter of that step.
    expect(nextStep(ready(), { proposals: [gate({ stepId: "volume.chapter.write", chapters: [] })] })).toBeNull();
  });

  it("does not block a completed step", () => {
    const adopted = ready({ volume: volume({ chapters: [chapter(1, ADOPTED), chapter(2, [])], chapterOutlines: 10 }) });
    expect(nextStep(adopted, { proposals: [gate({ stepId: "volume.chapter.write", chapters: [1] })] })?.id)
      .toBe("volume.chapter.write");
  });
});
