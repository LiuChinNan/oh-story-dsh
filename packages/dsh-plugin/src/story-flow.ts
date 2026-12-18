/**
 * Declarative next-step model for the long-form novel workflow.
 *
 * The author works in three tiers:
 *
 * - book: once per book. 開書訪談 → 故事核心 → 全書大綱 → 第一卷卷綱 →
 *   前 10 章章綱 → 初始設定門檻（角色正式檔至少 3、勢力或世界觀至少 1；草稿不算）。
 * - volume: repeated per volume. 排 10–12 章章綱 → 逐章五動作
 *   （寫 → 去 AI 味 → 審查 → 修訂 → 採用，每章照序）→ 卷末體檢 →
 *   從正文反推設定 → 下一卷。
 * - closing: stub for a later step.
 *
 * The registry is data: every step lives in {@link STORY_FLOW_STEPS}, and both
 * {@link nextStep} and {@link tierProgress} only walk that array. Adding,
 * removing or reordering a step is a data edit, never a branch change.
 *
 * This module is pure logic: no React, no DSH imports, no I/O.
 */

export const FLOW_TIERS = ["book", "volume", "closing"] as const;
export type FlowTier = (typeof FLOW_TIERS)[number];

export interface FlowOptions {
  /** Step ids the author switched off. Disabled steps are skipped everywhere. */
  disabled?: readonly string[];
  /** Latest proposal decisions; a rejected or partial one blocks its step. */
  proposals?: readonly ProposalGate[];
}

/** One proposal decision, as the flow sees it. */
export type ProposalStatus = "pending" | "partial" | "accepted" | "rejected";

export interface ProposalGate {
  /** Engine step this decision belongs to. */
  readonly stepId: string;
  /** Proposal flow node, kept for display. */
  readonly node: string;
  readonly status: ProposalStatus;
  readonly proposalId: string;
  readonly attempt: number;
  /** Logical target identities, for example character:林晚 or chapter:3. */
  readonly targets: readonly string[];
  /** Chapters named by chapter targets; empty means not chapter-specific. */
  readonly chapters: readonly number[];
  /** Rejection reasons, one per rejected item. */
  readonly reasons: readonly string[];
}

export interface FlowProgress {
  done: number;
  total: number;
}

export interface FlowStep {
  id: string;
  tier: FlowTier;
  /** Author-facing name. */
  label: string;
  /** Stable machine action key; the UI maps it to a command. */
  action: string;
  /**
   * Whether the step is available yet. Receives the same options as
   * {@link nextStep} so a disabled prerequisite can be treated as satisfied:
   * disabling a step removes it from the flow instead of blocking everything
   * after it.
   */
  requires(state: FlowProjectState, options?: FlowOptions): boolean;
  /** Whether the step is already complete. Idempotent: depends only on state. */
  done(state: FlowProjectState): boolean;
  /**
   * Optional progress contribution used by {@link tierProgress}. Defaults to
   * one instance that is done when done() is true. Repeating steps (the
   * per-chapter actions) override it so progress stays meaningful across
   * chapters.
   */
  progress?(state: FlowProjectState): FlowProgress;
}

export interface BookState {
  interviewDone: boolean;
  coreDone: boolean;
  outlineDone: boolean;
  firstVolumeOutlineDone: boolean;
  firstTenChapterOutlinesDone: boolean;
}

export interface SettingsState {
  /** Formal character files. Drafts never count. */
  characters: number;
  /** Faction entries. */
  factions: number;
  /** Worldview entries. */
  worldview: number;
  /** Draft files: tracked for validation and display, never counted. */
  drafts: number;
}

/**
 * The five actions every chapter goes through, in order. This array is the
 * single declaration of the sequence: the registry steps and the validation
 * both derive from it.
 */
export const CHAPTER_ACTIONS = [
  { id: "write", label: "写" },
  { id: "deslop", label: "去 AI 味" },
  { id: "review", label: "审查" },
  { id: "revise", label: "修订" },
  { id: "adopt", label: "采用" }
] as const;

export type ChapterActionId = (typeof CHAPTER_ACTIONS)[number]["id"];

export interface ChapterState {
  number: number;
  /** Completed actions, in order. A valid state keeps this a prefix of CHAPTER_ACTIONS. */
  actions: ChapterActionId[];
}

export interface VolumeState {
  /** 1-based volume number. */
  number: number;
  /** Planned chapter outlines for this volume. The outline step needs {@link MIN_VOLUME_CHAPTER_OUTLINES}–{@link MAX_VOLUME_CHAPTER_OUTLINES}. */
  chapterOutlines: number;
  chapters: ChapterState[];
  checkupDone: boolean;
  settingsBackfillDone: boolean;
  /**
   * Set when the author opened the next volume. The caller then increments
   * `number` and resets the per-volume fields for the new volume.
   */
  nextStarted: boolean;
}

export interface ClosingState {
  finished: boolean;
}

export interface FlowProjectState {
  book: BookState;
  settings: SettingsState;
  volume: VolumeState;
  closing: ClosingState;
}

export const MIN_FORMAL_CHARACTERS = 3;
export const MIN_WORLD_ENTRIES = 1;
export const MIN_VOLUME_CHAPTER_OUTLINES = 10;
export const MAX_VOLUME_CHAPTER_OUTLINES = 12;

/** The settings gate: formal characters and factions/worldview, drafts excluded. */
export function settingsGateMet(state: FlowProjectState): boolean {
  return state.settings.characters >= MIN_FORMAL_CHARACTERS
    && state.settings.factions + state.settings.worldview >= MIN_WORLD_ENTRIES;
}

export function volumeOutlineReady(state: FlowProjectState): boolean {
  return state.volume.chapterOutlines >= MIN_VOLUME_CHAPTER_OUTLINES
    && state.volume.chapterOutlines <= MAX_VOLUME_CHAPTER_OUTLINES;
}

/**
 * The chapter the author is working on: the first recorded one not adopted
 * yet, or the next planned chapter while the outline still has chapters left.
 * An empty volume is at chapter 1; a volume with every planned chapter
 * adopted has none.
 */
export function currentChapter(state: FlowProjectState): ChapterState | undefined {
  const open = state.volume.chapters.find((chapter) => !chapter.actions.includes("adopt"));
  if (open) return open;
  if (state.volume.chapters.length < Math.max(1, state.volume.chapterOutlines)) {
    return { number: state.volume.chapters.length + 1, actions: [] };
  }
  return undefined;
}

type Requirement = (state: FlowProjectState, options?: FlowOptions) => boolean;

const STEP_DEPENDENCIES = new Set<string>();

function isDisabled(options: FlowOptions | undefined, stepId: string): boolean {
  return options?.disabled?.includes(stepId) ?? false;
}

/** A requirement on an earlier step that stops applying when that step is disabled. */
function after(stepId: string, fact: (state: FlowProjectState) => boolean): Requirement {
  STEP_DEPENDENCIES.add(stepId);
  return (state, options) => isDisabled(options, stepId) || fact(state);
}

function all(...requirements: Requirement[]): Requirement {
  return (state, options) => requirements.every((requirement) => requirement(state, options));
}

function chapterStepId(action: ChapterActionId): string {
  return `volume.chapter.${action}`;
}

/**
 * Built once at module load, not inside requires(): an empty project has no
 * current chapter, so a lazy after() call would never register its id and a
 * typo would escape unknownStepDependencies().
 */
const CHAPTER_GATES = all(
  after("book.settings-gate", settingsGateMet),
  after("volume.outline", volumeOutlineReady)
);

function chapterStep(index: number): FlowStep {
  const spec = CHAPTER_ACTIONS[index]!;
  const earlier = CHAPTER_ACTIONS.slice(0, index);
  return {
    id: chapterStepId(spec.id),
    tier: "volume",
    label: spec.label,
    action: `chapter-${spec.id}`,
    requires: (state, options) => {
      const chapter = currentChapter(state);
      if (!chapter) return false;
      if (!CHAPTER_GATES(state, options)) return false;
      return earlier.every((previous) =>
        chapter.actions.includes(previous.id) || isDisabled(options, chapterStepId(previous.id))
      );
    },
    done: (state) => {
      const chapter = currentChapter(state);
      // A fully adopted volume has no open chapter: every action is settled.
      return chapter === undefined || chapter.actions.includes(spec.id);
    },
    progress: (state) => ({
      done: state.volume.chapters.filter((chapter) => chapter.actions.includes(spec.id)).length,
      total: Math.max(1, state.volume.chapterOutlines, state.volume.chapters.length)
    })
  };
}

const BOOK_STEPS: FlowStep[] = [
  {
    id: "book.interview",
    tier: "book",
    label: "开书访谈",
    action: "interview",
    requires: () => true,
    done: (state) => state.book.interviewDone
  },
  {
    id: "book.core",
    tier: "book",
    label: "故事核心",
    action: "story-core",
    requires: after("book.interview", (state) => state.book.interviewDone),
    done: (state) => state.book.coreDone
  },
  {
    id: "book.outline",
    tier: "book",
    label: "全书大纲",
    action: "book-outline",
    requires: after("book.core", (state) => state.book.coreDone),
    done: (state) => state.book.outlineDone
  },
  {
    id: "book.first-volume-outline",
    tier: "book",
    label: "第一卷卷纲",
    action: "first-volume-outline",
    requires: after("book.outline", (state) => state.book.outlineDone),
    done: (state) => state.book.firstVolumeOutlineDone
  },
  {
    id: "book.first-ten-chapter-outlines",
    tier: "book",
    label: "前 10 章章纲",
    action: "first-ten-chapter-outlines",
    requires: after("book.first-volume-outline", (state) => state.book.firstVolumeOutlineDone),
    done: (state) => state.book.firstTenChapterOutlinesDone
  },
  {
    id: "book.settings-gate",
    tier: "book",
    label: "初始设定门槛",
    action: "settings-gate",
    requires: after("book.first-ten-chapter-outlines", (state) => state.book.firstTenChapterOutlinesDone),
    done: settingsGateMet
  }
];

/**
 * The checkup gate, built at module load for the same reason as
 * {@link CHAPTER_GATES}. A disabled outline step stops gating; the planned
 * count only applies while a plan exists.
 */
const CHECKUP_GATES = all(
  after("volume.outline", (current) =>
    volumeOutlineReady(current) && current.volume.chapters.length >= current.volume.chapterOutlines),
  (current) => currentChapter(current) === undefined
);

const VOLUME_STEPS: FlowStep[] = [
  {
    id: "volume.outline",
    tier: "volume",
    label: `排 ${String(MIN_VOLUME_CHAPTER_OUTLINES)}–${String(MAX_VOLUME_CHAPTER_OUTLINES)} 章章纲`,
    action: "plan-volume-outline",
    requires: all(
      after("book.first-ten-chapter-outlines", (state) => state.book.firstTenChapterOutlinesDone),
      after("book.settings-gate", settingsGateMet)
    ),
    done: volumeOutlineReady
  },
  ...CHAPTER_ACTIONS.map((_, index) => chapterStep(index)),
  {
    id: "volume.checkup",
    tier: "volume",
    label: "卷末体检",
    action: "volume-checkup",
    requires: (state, options) => CHECKUP_GATES(state, options),
    done: (state) => state.volume.checkupDone
  },
  {
    id: "volume.settings-backfill",
    tier: "volume",
    label: "从正文反推设定",
    action: "settings-backfill",
    requires: after("volume.checkup", (state) => state.volume.checkupDone),
    done: (state) => state.volume.settingsBackfillDone
  },
  {
    id: "volume.next-volume",
    tier: "volume",
    label: "下一卷",
    action: "next-volume",
    requires: after("volume.settings-backfill", (state) => state.volume.settingsBackfillDone),
    done: (state) => state.volume.nextStarted
  }
];

function bookComplete(state: FlowProjectState, options?: FlowOptions): boolean {
  return STORY_FLOW_STEPS
    .filter((step) => step.tier === "book")
    .every((step) => isDisabled(options, step.id) || step.done(state));
}

const CLOSING_STEPS: FlowStep[] = [
  {
    id: "closing.finish",
    tier: "closing",
    label: "完结收尾",
    action: "finish",
    // Stub for a later step: it only opens once the book tier is settled.
    requires: (state, options) => bookComplete(state, options),
    done: (state) => state.closing.finished
  }
];

/** The single registry. Order is the flow order. */
export const STORY_FLOW_STEPS: FlowStep[] = [...BOOK_STEPS, ...VOLUME_STEPS, ...CLOSING_STEPS];

/**
 * Proposal nodes whose name differs from the engine step. Same-name nodes
 * (the per-chapter actions, checkup, backfill) map implicitly.
 */
export const PROPOSAL_NODE_STEPS: Readonly<Record<string, string>> = {
  "opening.book-create": "book.interview",
  "opening.core": "book.core",
  "opening.book-outline": "book.outline",
  "opening.volume-outline": "book.first-volume-outline",
  "opening.chapter-outlines": "book.first-ten-chapter-outlines",
  "opening.settings": "book.settings-gate",
  "volume.chapter-outlines": "volume.outline",
  "volume.next": "volume.next-volume"
};

/** The engine step a proposal node belongs to, or undefined when the flow has no such step. */
export function stepIdForProposalNode(node: string): string | undefined {
  const explicit = PROPOSAL_NODE_STEPS[node];
  if (explicit !== undefined) return explicit;
  return STORY_FLOW_STEPS.some((step) => step.id === node) ? node : undefined;
}

/**
 * The gate that applies to this step right now. A chapter step only matches
 * the current chapter (a gate without chapter targets matches every chapter);
 * a blocking gate wins over a pending one.
 */
export function proposalGateForStep(
  step: FlowStep,
  state: FlowProjectState,
  options: FlowOptions = {}
): ProposalGate | undefined {
  const matching: ProposalGate[] = [];
  for (const gate of options.proposals ?? []) {
    if (gate.stepId !== step.id) continue;
    if (!step.id.startsWith("volume.chapter.")) {
      matching.push(gate);
      continue;
    }
    const chapter = currentChapter(state);
    if (chapter === undefined) continue;
    if (gate.chapters.length === 0 || gate.chapters.includes(chapter.number)) matching.push(gate);
  }
  return matching.find((gate) => gate.status === "rejected" || gate.status === "partial") ?? matching[0];
}

/**
 * A rejected or partial proposal stops its step: the node is a decision, not
 * completion. Pending and accepted proposals never block.
 */
function proposalBlocks(step: FlowStep, state: FlowProjectState, options?: FlowOptions): boolean {
  const gate = proposalGateForStep(step, state, options ?? {});
  return gate?.status === "rejected" || gate?.status === "partial";
}

/** The frontier step stopped by a rejected proposal, or null when nothing is blocked. */
export function blockedStep(state: FlowProjectState, options: FlowOptions = {}): FlowStep | null {
  for (const step of STORY_FLOW_STEPS) {
    if (isDisabled(options, step.id)) continue;
    if (step.done(state)) continue;
    return proposalBlocks(step, state, options) ? step : null;
  }
  return null;
}

/** Referenced ids that name no known step; shared by the registry self-check and its tests. */
export function findUnknownDependencies(knownIds: Iterable<string>, referencedIds: Iterable<string>): string[] {
  const known = new Set(knownIds);
  return [...new Set(referencedIds)].filter((id) => !known.has(id));
}

/** The `after()` ids collected at module load, sorted; exposed for the self-check. */
export function stepDependencies(): string[] {
  return [...STEP_DEPENDENCIES].sort();
}

/**
 * `after()` ids that name no declared step. A typo would silently treat the
 * dependency as satisfied, so validateFlowState reports these too.
 */
export function unknownStepDependencies(referencedIds: Iterable<string> = STEP_DEPENDENCIES): string[] {
  return findUnknownDependencies(STORY_FLOW_STEPS.map((step) => step.id), referencedIds);
}

function findNext(state: FlowProjectState, options: FlowOptions | undefined, tier?: FlowTier): FlowStep | null {
  for (const step of STORY_FLOW_STEPS) {
    if (tier !== undefined && step.tier !== tier) continue;
    if (isDisabled(options, step.id)) continue;
    if (step.done(state)) continue;
    if (proposalBlocks(step, state, options)) return null;
    // The first outstanding step decides: if it is gated, the flow waits for
    // its prerequisites instead of jumping ahead.
    return step.requires(state, options) ? step : null;
  }
  return null;
}

/** The first outstanding, enabled, available step, or null when the flow is blocked or complete. */
export function nextStep(state: FlowProjectState, options: FlowOptions = {}): FlowStep | null {
  return findNext(state, options);
}

export interface TierProgress {
  tier: FlowTier;
  done: number;
  total: number;
  next: FlowStep | null;
}

/** Progress per tier, counted in step instances (per-chapter actions count per chapter). */
export function tierProgress(state: FlowProjectState, options: FlowOptions = {}): TierProgress[] {
  return FLOW_TIERS.map((tier) => {
    let done = 0;
    let total = 0;
    for (const step of STORY_FLOW_STEPS) {
      if (step.tier !== tier || isDisabled(options, step.id)) continue;
      const progress = step.progress?.(state) ?? { done: step.done(state) ? 1 : 0, total: 1 };
      done += progress.done;
      total += progress.total;
    }
    return { tier, done, total, next: findNext(state, options, tier) };
  });
}

/**
 * Reports invalid state instead of silently accepting it: negative or
 * non-integer counts, bad chapter numbers, chapter actions that are not a
 * clean prefix of the declared sequence, and unknown step ids in `disabled`.
 * An unmet settings gate is not invalid, only blocking, so it is not reported
 * here.
 */
export function validateFlowState(state: FlowProjectState, options: FlowOptions = {}): string[] {
  const errors: string[] = [];
  for (const id of unknownStepDependencies()) errors.push(`未知的步骤依赖 ${id}`);
  const checkCount = (field: string, value: number): void => {
    if (!Number.isInteger(value) || value < 0) {
      errors.push(`${field} 必须是非负整数（目前 ${String(value)}）`);
    }
  };

  checkCount("settings.characters", state.settings.characters);
  checkCount("settings.factions", state.settings.factions);
  checkCount("settings.worldview", state.settings.worldview);
  checkCount("settings.drafts", state.settings.drafts);
  checkCount("volume.chapterOutlines", state.volume.chapterOutlines);
  if (!Number.isInteger(state.volume.number) || state.volume.number < 1) {
    errors.push(`volume.number 必须是正整数（目前 ${String(state.volume.number)}）`);
  }

  const knownStepIds = new Set(STORY_FLOW_STEPS.map((step) => step.id));
  for (const stepId of options.disabled ?? []) {
    if (!knownStepIds.has(stepId)) errors.push(`未知的停用步骤 ${stepId}`);
  }

  const actionIds = CHAPTER_ACTIONS.map((action) => action.id);
  const chapterNumbers = new Set<number>();
  state.volume.chapters.forEach((chapter, chapterIndex) => {
    if (!Number.isInteger(chapter.number) || chapter.number < 1) {
      errors.push(`章号必须是正整数（目前 ${String(chapter.number)}）`);
    }
    if (chapterNumbers.has(chapter.number)) errors.push(`章号 ${chapter.number} 重复`);
    chapterNumbers.add(chapter.number);

    const previous = state.volume.chapters[chapterIndex - 1];
    if (previous) {
      if (chapter.number <= previous.number) {
        errors.push(`章号必须递增（第 ${previous.number} 章之后是第 ${chapter.number} 章）`);
      }
      if (!previous.actions.includes("adopt")) {
        errors.push(`第 ${previous.number} 章尚未采用，不能开始第 ${chapter.number} 章`);
      }
    }

    const seenActions = new Set<string>();
    chapter.actions.forEach((action, actionIndex) => {
      if (seenActions.has(action)) errors.push(`第 ${chapter.number} 章：动作 ${action} 重复`);
      seenActions.add(action);
      const expected = actionIds[actionIndex];
      if (!actionIds.includes(action)) {
        errors.push(`第 ${chapter.number} 章：未知动作 ${action}`);
      } else if (action !== expected) {
        errors.push(`第 ${chapter.number} 章：动作顺序错误（第 ${actionIndex + 1} 个应为 ${expected}，实际 ${action}）`);
      }
    });
  });

  if (state.volume.checkupDone && currentChapter(state) !== undefined) {
    errors.push("卷末体检已完成，但仍有章节尚未采用");
  }
  if (state.volume.checkupDone && !isDisabled(options, "volume.outline")
      && state.volume.chapters.length < state.volume.chapterOutlines) {
    errors.push("卷末体检已完成，但章节数少于规划的章纲数");
  }
  if (state.volume.nextStarted && !state.volume.settingsBackfillDone) {
    errors.push("已开始下一卷，但尚未从正文反推设定");
  }
  return errors;
}
