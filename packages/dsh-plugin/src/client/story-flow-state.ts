/**
 * Derives the story-flow project state from what the workspace can prove.
 *
 * `story-flow.ts` is the merged decision engine: its opening tier is the six
 * setup steps of novel-studio's `studio/setup_flow.py`, its chapter actions
 * compress `studio/pipeline.py`'s per-chapter steps, and its volume/backfill/
 * closing steps come from Oh Story's `story-long-write` flow documents.
 *
 * This module is the one adapter between a real file tree and that engine. Two
 * layouts are supported behind one interface:
 *
 * - Oh Story: `settings/`, `outline/`, `chapters/`, `tracking/`, with every
 *   documented legacy Chinese spelling.
 * - novel-studio: `bible/`, `outline/`, `manuscript/`, `tracking/`.
 *
 * It reads only file names (the workspace listing already carries them) and
 * the Tracking state JSON, never prose bodies. Anything the disk cannot prove
 * (去 AI 味、審查、修訂, 卷末體檢, 下一卷, 完結) comes from the author's
 * explicit checks, kept per workspace as UI state.
 */

import type { WorkspaceFile } from "../plugin-contract.js";
import {
  BOOK_FILE_FAMILIES,
  SETTINGS_PREMISE_FILES,
  SETTINGS_SUBDIRECTORY_FAMILIES,
  SHORT_STORY_FILE_SET,
  STORY_DIRECTORY_FAMILIES,
  storyDirectoryFamily,
  TRACKING_STATE_FILE
} from "../creative-paths.js";
import {
  CHAPTER_ACTIONS,
  MAX_VOLUME_CHAPTER_OUTLINES,
  stepIdForProposalNode,
  type ChapterActionId,
  type ChapterState,
  type FlowProjectState,
  type ProposalGate,
  type ProposalStatus
} from "../story-flow.js";
import type { WorkbenchPreferenceStorage } from "./workbench-presence.js";

function baseName(path: string): string {
  return path.split("/").at(-1) ?? "";
}

function hasMarkdownExtension(path: string): boolean {
  return path.toLowerCase().endsWith(".md");
}

// ---------------------------------------------------------------------------
// Layouts: one book shape per upstream, one interface for the engine adapter.
// ---------------------------------------------------------------------------

/** One parsed outline name: a single chapter or an inclusive range. */
export type ChapterRange = readonly [start: number, end: number];

export interface FlowLayout {
  readonly id: "oh-story" | "novel-studio";
  readonly settings: readonly string[];
  readonly outline: readonly string[];
  readonly chapters: readonly string[];
  readonly tracking: readonly string[];
  /** Full directory prefixes (relative to the book root) for one settings group. */
  readonly characters: readonly string[];
  readonly factions: readonly string[];
  readonly world: readonly string[];
  readonly drafts: readonly string[];
  /** File names below the settings directory. */
  readonly premise: readonly string[];
  readonly synopsis: readonly string[];
  /** File names below the outline directory. */
  readonly bookOutline: readonly string[];
  /** Tracking state file name, when this layout has one. */
  readonly trackingState: string | undefined;
  readonly chapterOutline: (name: string) => ChapterRange | undefined;
  readonly volumeOutline: (name: string) => number | undefined;
  readonly chapterText: (name: string) => number | undefined;
}

function cross(left: readonly string[], right: readonly string[]): string[] {
  return left.flatMap((prefix) => right.map((name) => `${prefix}/${name}`));
}

function parseSingle(pattern: RegExp, name: string): number | undefined {
  const match = pattern.exec(name);
  const number = match === null ? Number.NaN : Number(match[1]);
  return Number.isInteger(number) && number >= 1 ? number : undefined;
}

function parseRange(patterns: readonly RegExp[], name: string): ChapterRange | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(name);
    if (match === null) continue;
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) return undefined;
    return [start, end];
  }
  return undefined;
}

const OH_CHAPTER_OUTLINE = [
  /^chapter-(\d{1,4})(?:-(\d{1,4}))?\.md$/u,
  /^细纲_第(\d{1,4})(?:-(\d{1,4}))?章\.md$/u,
  /^細綱_第(\d{1,4})(?:-(\d{1,4}))?章\.md$/u
];
const OH_VOLUME_OUTLINE = [/^volume-(\d{1,3})\.md$/u, /^卷纲_第(\d{1,3})卷\.md$/u, /^卷綱_第(\d{1,3})卷\.md$/u];
const OH_CHAPTER_TEXT = /^(?:第)?(\d{1,5})(?:章|[_\-. ])/u;

const OH_SETTINGS = STORY_DIRECTORY_FAMILIES.settings;
const OH_OUTLINE = STORY_DIRECTORY_FAMILIES.outline;
const OH_CHAPTERS = STORY_DIRECTORY_FAMILIES.chapters;
const OH_TRACKING = STORY_DIRECTORY_FAMILIES.tracking;

/** Oh Story's artifact layout (`artifact-layout.md`), including legacy spellings. */
export const OH_STORY_LAYOUT: FlowLayout = {
  id: "oh-story",
  settings: OH_SETTINGS,
  outline: OH_OUTLINE,
  chapters: OH_CHAPTERS,
  tracking: OH_TRACKING,
  characters: cross(OH_SETTINGS, SETTINGS_SUBDIRECTORY_FAMILIES.characters),
  factions: cross(OH_SETTINGS, SETTINGS_SUBDIRECTORY_FAMILIES.factions),
  world: cross(OH_SETTINGS, SETTINGS_SUBDIRECTORY_FAMILIES.world),
  drafts: [".story/candidates"],
  premise: SETTINGS_PREMISE_FILES,
  synopsis: BOOK_FILE_FAMILIES.synopsis,
  bookOutline: BOOK_FILE_FAMILIES.outline,
  trackingState: TRACKING_STATE_FILE,
  chapterOutline: (name) => parseRange(OH_CHAPTER_OUTLINE, name),
  volumeOutline: (name) => parseSingle(OH_VOLUME_OUTLINE[0]!, name)
    ?? parseSingle(OH_VOLUME_OUTLINE[1]!, name)
    ?? parseSingle(OH_VOLUME_OUTLINE[2]!, name),
  chapterText: (name) => parseSingle(OH_CHAPTER_TEXT, name)
};

const NS_VOLUME = /^vol-(\d{1,3})\.md$/u;
const NS_CHAPTER = /^ch-(\d{1,5})\.md$/u;

/** novel-studio's v3 book layout (`studio/layout.py`). */
export const NOVEL_STUDIO_LAYOUT: FlowLayout = {
  id: "novel-studio",
  settings: ["bible"],
  outline: ["outline"],
  chapters: ["manuscript"],
  tracking: ["tracking"],
  characters: ["bible/characters"],
  factions: ["bible/factions"],
  world: ["bible/world"],
  drafts: ["bible/drafts"],
  premise: ["story-core.md"],
  synopsis: ["story-core.md"],
  bookOutline: ["book.md"],
  trackingState: undefined,
  chapterOutline: (name) => {
    const number = parseSingle(NS_CHAPTER, name);
    return number === undefined ? undefined : [number, number];
  },
  volumeOutline: (name) => parseSingle(NS_VOLUME, name),
  chapterText: (name) => parseSingle(NS_CHAPTER, name)
};

/**
 * A book root is anything before the first story directory. novel-studio uses
 * its own top-level names, so they join the same marker set instead of a
 * second root-detection rule.
 */
const NOVEL_STUDIO_DIRECTORIES: ReadonlySet<string> = new Set(["bible", "manuscript", "candidates", "samples", "_templates", ".studio"]);
const BOOK_ROOT_FILES: ReadonlySet<string> = new Set(["book.json"]);

function isBookMarker(segment: string): boolean {
  return storyDirectoryFamily(segment) !== undefined || NOVEL_STUDIO_DIRECTORIES.has(segment);
}

export function bookRootForPath(path: string): string | undefined {
  const parts = path.split("/");
  const index = parts.findIndex((segment, position) => position < parts.length - 1 && isBookMarker(segment));
  if (index >= 0) return parts.slice(0, index).join("/");
  const name = parts.at(-1);
  return name !== undefined && (SHORT_STORY_FILE_SET.has(name) || BOOK_ROOT_FILES.has(name)) ? parts.slice(0, -1).join("/") : undefined;
}

export function bookRoots(files: readonly WorkspaceFile[]): readonly string[] {
  const roots = new Set<string>();
  for (const file of files) {
    const root = bookRootForPath(file.path);
    if (root !== undefined) roots.add(root);
  }
  return [...roots].sort((left, right) => left.localeCompare(right));
}

/** The book that owns the selected file, else the first book in the workspace. */
export function activeBookRoot(files: readonly WorkspaceFile[], selected: string | undefined): string {
  if (selected !== undefined) {
    const root = bookRootForPath(selected);
    if (root !== undefined) return root;
  }
  return bookRoots(files)[0] ?? "";
}

function relativeToRoot(path: string, root: string): string | undefined {
  if (root === "") return path;
  if (path === root) return "";
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;
}

/** Which upstream layout this book follows; a book with neither marker reads as Oh Story. */
export function flowLayoutForBook(files: readonly WorkspaceFile[], root: string): FlowLayout {
  const novelStudio = files.some((file) => {
    const relative = relativeToRoot(file.path, root);
    return relative !== undefined && (relative === "book.json"
      || relative.startsWith("bible/")
      || relative.startsWith("manuscript/")
      || relative.startsWith("candidates/")
      || relative.startsWith(".studio/"));
  });
  return novelStudio ? NOVEL_STUDIO_LAYOUT : OH_STORY_LAYOUT;
}

// ---------------------------------------------------------------------------
// File-name projection.
// ---------------------------------------------------------------------------

function filesUnder(files: readonly WorkspaceFile[], root: string, prefixes: readonly string[]): string[] {
  return files.flatMap((file) => {
    const relative = relativeToRoot(file.path, root);
    if (relative === undefined) return [];
    return prefixes.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`)) ? [relative] : [];
  });
}

/** The book's Tracking state file, the only structured progress source the flow reads. */
export function trackingStatePath(files: readonly WorkspaceFile[], root: string, layout: FlowLayout = flowLayoutForBook(files, root)): string | undefined {
  if (layout.trackingState === undefined) return undefined;
  return files.find((file) => {
    const relative = relativeToRoot(file.path, root);
    if (relative === undefined) return false;
    return layout.tracking.some((prefix) => relative.startsWith(`${prefix}/`)) && baseName(relative) === layout.trackingState;
  })?.path;
}

function expandRanges(paths: Iterable<string>, parse: (name: string) => ChapterRange | undefined): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const path of paths) {
    const range = parse(baseName(path));
    if (range === undefined) continue;
    for (let number = range[0]; number <= range[1]; number += 1) numbers.add(number);
  }
  return numbers;
}

/** Chapter numbers covered by chapter outlines, expanding range files. */
export function chapterOutlineNumbers(paths: Iterable<string>, layout: FlowLayout = OH_STORY_LAYOUT): ReadonlySet<number> {
  return expandRanges(paths, layout.chapterOutline);
}

export function volumeOutlineNumbers(paths: Iterable<string>, layout: FlowLayout = OH_STORY_LAYOUT): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const path of paths) {
    const number = layout.volumeOutline(baseName(path));
    if (number !== undefined) numbers.add(number);
  }
  return numbers;
}

/** Chapter numbers of manuscript files. */
export function chapterNumbers(paths: Iterable<string>, layout: FlowLayout = OH_STORY_LAYOUT): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const path of paths) {
    const number = layout.chapterText(baseName(path));
    if (number !== undefined) numbers.add(number);
  }
  return numbers;
}

export interface BookFiles {
  readonly files: readonly WorkspaceFile[];
  readonly bookRoot: string;
  readonly layout: FlowLayout;
  readonly settings: readonly string[];
  readonly outline: readonly string[];
  readonly chapters: readonly string[];
}

/** Project one book once; every derived value below reads this instead of re-scanning. */
export function bookFiles(files: readonly WorkspaceFile[], bookRoot: string): BookFiles {
  const layout = flowLayoutForBook(files, bookRoot);
  return {
    files,
    bookRoot,
    layout,
    settings: filesUnder(files, bookRoot, layout.settings),
    outline: filesUnder(files, bookRoot, layout.outline),
    chapters: filesUnder(files, bookRoot, layout.chapters)
  };
}

// ---------------------------------------------------------------------------
// Tracking snapshot.
// ---------------------------------------------------------------------------

/** The subset of a progress state file the flow needs. */
export interface TrackingSnapshot {
  readonly lastChapter: number;
  readonly volumeLabel: string | undefined;
  readonly volumeStartChapter: number;
  /**
   * Chapters fully accepted. Oh Story implies 1..lastChapter from its Tracking
   * ledger; novel-studio lists them in the pipeline's `done_chapters`.
   */
  readonly adoptedChapters?: readonly number[] | undefined;
}

/** Tolerant read: a malformed Tracking file degrades to "no progress", never throws. */
export function parseTrackingState(content: string): TrackingSnapshot | undefined {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as { readonly last_committed_chapter?: unknown; readonly last_chapter?: unknown; readonly context?: unknown };
  const rawLastChapter = record.last_committed_chapter ?? record.last_chapter;
  const lastChapter = typeof rawLastChapter === "number" && Number.isInteger(rawLastChapter) && rawLastChapter >= 0
    ? rawLastChapter
    : 0;
  const context = typeof record.context === "object" && record.context !== null
    ? record.context as { readonly position?: unknown }
    : {};
  const position = typeof context.position === "object" && context.position !== null
    ? context.position as { readonly volume?: unknown; readonly volume_start_chapter?: unknown }
    : {};
  const volumeStartChapter = typeof position.volume_start_chapter === "number"
    && Number.isInteger(position.volume_start_chapter)
    && position.volume_start_chapter >= 1
    ? position.volume_start_chapter
    : 1;
  const volumeLabel = typeof position.volume === "string" && position.volume.trim() !== "" ? position.volume : undefined;
  return { lastChapter, volumeLabel, volumeStartChapter };
}

/**
 * novel-studio's pipeline state (`.studio/pipeline/current.json`). Only
 * `done_chapters` is authoritative progress: the pipeline appends a chapter
 * after its steps settle, so the list is the accepted set rather than a
 * high-water mark. Every other field is run bookkeeping.
 */
export function parsePipelineState(content: string): TrackingSnapshot | undefined {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as { readonly done_chapters?: unknown };
  const adoptedChapters = Array.isArray(record.done_chapters)
    ? [...new Set(record.done_chapters.filter((number): number is number => typeof number === "number" && Number.isInteger(number) && number >= 1))].sort((left, right) => left - right)
    : [];
  return {
    lastChapter: adoptedChapters.at(-1) ?? 0,
    volumeLabel: undefined,
    volumeStartChapter: 1,
    adoptedChapters
  };
}

/** The one progress file for a book, with the parser that belongs to its layout. */
export interface ProgressSource {
  readonly path: string;
  readonly parse: (content: string) => TrackingSnapshot | undefined;
}

export function progressSource(files: readonly WorkspaceFile[], root: string): ProgressSource | undefined {
  const layout = flowLayoutForBook(files, root);
  if (layout.id === "novel-studio") {
    const path = files.find((file) => relativeToRoot(file.path, root) === ".studio/pipeline/current.json")?.path;
    return path === undefined ? undefined : { path, parse: parsePipelineState };
  }
  const path = trackingStatePath(files, root, layout);
  return path === undefined ? undefined : { path, parse: parseTrackingState };
}

// ---------------------------------------------------------------------------
// Proposal decisions.
// ---------------------------------------------------------------------------

/** One proposal item, as far as the flow cares. */
export interface ProposalItemSnapshot {
  readonly target: string;
  readonly status: string;
  readonly reason: string | undefined;
}

/** The subset of a proposal record the flow needs. */
export interface ProposalRecordSnapshot {
  readonly id: string;
  readonly node: string;
  readonly attempt: number;
  readonly status: string;
  readonly items: readonly ProposalItemSnapshot[];
}

const PROPOSAL_STATUSES: ReadonlySet<string> = new Set<ProposalStatus>(["pending", "partial", "accepted", "rejected"]);
const PROPOSAL_FILE = /^\.story\/proposals\/(?:pending|accepted|rejected)\/[^/]+\.json$/u;

/** Tolerant read: a malformed proposal file is ignored, never thrown. */
export function parseProposalRecord(content: string): ProposalRecordSnapshot | undefined {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as {
    readonly id?: unknown;
    readonly node?: unknown;
    readonly attempt?: unknown;
    readonly proposal_status?: unknown;
    readonly items?: unknown;
  };
  if (typeof record.id !== "string" || typeof record.node !== "string" || typeof record.proposal_status !== "string") {
    return undefined;
  }
  const attempt = typeof record.attempt === "number" && Number.isInteger(record.attempt) && record.attempt >= 1
    ? record.attempt
    : 1;
  const items: ProposalItemSnapshot[] = [];
  for (const entry of Array.isArray(record.items) ? record.items : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const raw = entry as { readonly target?: unknown; readonly item_status?: unknown; readonly rejection?: unknown };
    if (typeof raw.target !== "object" || raw.target === null) continue;
    const target = raw.target as { readonly kind?: unknown; readonly id?: unknown };
    if (typeof target.kind !== "string") continue;
    const rejection = typeof raw.rejection === "object" && raw.rejection !== null
      ? raw.rejection as { readonly reason?: unknown }
      : undefined;
    items.push({
      target: typeof target.id === "string" ? `${target.kind}:${target.id}` : target.kind,
      status: typeof raw.item_status === "string" ? raw.item_status : "pending",
      reason: typeof rejection?.reason === "string" ? rejection.reason : undefined
    });
  }
  return { id: record.id, node: record.node, attempt, status: record.proposal_status, items };
}

/** This book's proposal files, in the ledger's own directories. */
export function proposalFiles(files: readonly WorkspaceFile[], bookRoot: string): readonly WorkspaceFile[] {
  return files.filter((file) => {
    const relative = relativeToRoot(file.path, bookRoot);
    return relative !== undefined && PROPOSAL_FILE.test(relative);
  });
}

function chapterOfTarget(target: string): number | undefined {
  const match = /^chapter:(\d+)$/u.exec(target);
  const number = match === null ? Number.NaN : Number(match[1]);
  return Number.isInteger(number) && number >= 1 ? number : undefined;
}

/**
 * The latest decision per gate. A chapter step keeps one gate per chapter so a
 * rejection of chapter 1 does not block chapter 2; every other step keeps one.
 */
export function proposalGates(records: readonly ProposalRecordSnapshot[]): readonly ProposalGate[] {
  const ordered = [...records].sort((left, right) => left.attempt - right.attempt || left.id.localeCompare(right.id));
  const latest = new Map<string, ProposalGate>();
  for (const record of ordered) {
    if (!PROPOSAL_STATUSES.has(record.status)) continue;
    const stepId = stepIdForProposalNode(record.node);
    if (stepId === undefined) continue;
    const chapters = [...new Set(record.items.flatMap((entry) => chapterOfTarget(entry.target) ?? []))]
      .sort((left, right) => left - right);
    const gate: ProposalGate = {
      stepId,
      node: record.node,
      status: record.status as ProposalStatus,
      proposalId: record.id,
      attempt: record.attempt,
      targets: record.items.map((entry) => entry.target),
      chapters: [],
      reasons: record.items
        .filter((entry) => entry.status === "rejected")
        .map((entry) => `${entry.target}：${entry.reason ?? ""}`)
    };
    if (!stepId.startsWith("volume.chapter.") || chapters.length === 0) {
      latest.set(stepId, gate);
      continue;
    }
    for (const chapter of chapters) latest.set(`${stepId}#${chapter}`, { ...gate, chapters: [chapter] });
  }
  return [...latest.values()];
}

/** Gates for one book, from the already-fetched contents of its proposal files. */
export function proposalGatesForBook(
  files: readonly WorkspaceFile[],
  bookRoot: string,
  contents: Readonly<Record<string, string>>
): readonly ProposalGate[] {
  const records: ProposalRecordSnapshot[] = [];
  for (const file of proposalFiles(files, bookRoot)) {
    const content = contents[file.path];
    if (content === undefined) continue;
    const record = parseProposalRecord(content);
    if (record !== undefined) records.push(record);
  }
  return proposalGates(records);
}

// ---------------------------------------------------------------------------
// Author checks: completions the disk cannot prove.
// ---------------------------------------------------------------------------

/** Author-confirmed completions for steps the disk cannot prove. */
export interface FlowChecks {
  readonly steps: Readonly<Record<string, boolean>>;
  readonly chapters: Readonly<Record<string, readonly number[]>>;
}

export const EMPTY_FLOW_CHECKS: FlowChecks = { steps: {}, chapters: {} };

export function flowChecksKey(cwd: string): string {
  return `oh-story.flow-checks.${cwd}`;
}

export function resolveFlowChecks(value: unknown): FlowChecks {
  if (typeof value !== "object" || value === null) return EMPTY_FLOW_CHECKS;
  const record = value as { readonly steps?: unknown; readonly chapters?: unknown };
  const steps: Record<string, boolean> = {};
  if (typeof record.steps === "object" && record.steps !== null) {
    for (const [key, entry] of Object.entries(record.steps)) {
      if (entry === true) steps[key] = true;
    }
  }
  const chapters: Record<string, readonly number[]> = {};
  if (typeof record.chapters === "object" && record.chapters !== null) {
    for (const [key, entry] of Object.entries(record.chapters)) {
      if (!Array.isArray(entry)) continue;
      const numbers = [...new Set(entry.filter((number): number is number => typeof number === "number" && Number.isInteger(number) && number >= 1))].sort((left, right) => left - right);
      if (numbers.length > 0) chapters[key] = numbers;
    }
  }
  return { steps, chapters };
}

export function readFlowChecks(storage: WorkbenchPreferenceStorage | undefined, cwd: string | undefined): FlowChecks {
  if (storage === undefined || cwd === undefined) return EMPTY_FLOW_CHECKS;
  try {
    const value = storage.getItem(flowChecksKey(cwd));
    return value === null ? EMPTY_FLOW_CHECKS : resolveFlowChecks(JSON.parse(value) as unknown);
  } catch {
    return EMPTY_FLOW_CHECKS;
  }
}

export function writeFlowChecks(storage: WorkbenchPreferenceStorage | undefined, cwd: string | undefined, checks: FlowChecks): void {
  if (storage === undefined || cwd === undefined) return;
  try {
    storage.setItem(flowChecksKey(cwd), JSON.stringify(checks));
  } catch {
    // Blocked site data keeps the in-session choice.
  }
}

export function toggleStepCheck(checks: FlowChecks, stepId: string): FlowChecks {
  const steps = { ...checks.steps };
  if (steps[stepId] === true) delete steps[stepId];
  else steps[stepId] = true;
  return { steps, chapters: checks.chapters };
}

export function toggleChapterCheck(checks: FlowChecks, stepId: string, chapter: number): FlowChecks {
  const current = checks.chapters[stepId] ?? [];
  const next = current.includes(chapter) ? current.filter((number) => number !== chapter) : [...current, chapter].sort((left, right) => left - right);
  const chapters = { ...checks.chapters };
  if (next.length === 0) delete chapters[stepId];
  else chapters[stepId] = next;
  return { steps: checks.steps, chapters };
}

// ---------------------------------------------------------------------------
// State derivation.
// ---------------------------------------------------------------------------

export interface FlowStateInput {
  readonly files: readonly WorkspaceFile[];
  readonly bookRoot: string;
  readonly tracking?: TrackingSnapshot | undefined;
  readonly checks?: FlowChecks | undefined;
}

/** Short stories use their own three-file layout and do not run the long-form flow. */
export function isShortStoryBook(files: readonly WorkspaceFile[], bookRoot: string): boolean {
  if (flowLayoutForBook(files, bookRoot).id !== "oh-story") return false;
  return files.some((file) => {
    const relative = relativeToRoot(file.path, bookRoot);
    return relative !== undefined && !relative.includes("/") && SHORT_STORY_FILE_SET.has(relative);
  });
}

function chapterActions(
  number: number,
  written: ReadonlySet<number>,
  adopted: ReadonlySet<number>,
  checks: FlowChecks
): ChapterActionId[] {
  const actions: ChapterActionId[] = [];
  for (const action of CHAPTER_ACTIONS) {
    const stepId = `volume.chapter.${action.id}`;
    const done = adopted.has(number)
      || (action.id === "write" && written.has(number))
      || (action.id !== "adopt" && checks.chapters[stepId]?.includes(number) === true);
    if (!done) break;
    actions.push(action.id);
  }
  return actions;
}

/**
 * Build the engine state. File names prove the book tier, the settings gate
 * and which chapters exist; Tracking proves adopted chapters; explicit checks
 * fill the rest. The volume outline count is capped at the engine's maximum
 * because the flow plans one volume at a time.
 */
export function deriveFlowProjectState(input: FlowStateInput): FlowProjectState {
  const { files, bookRoot, tracking, checks = EMPTY_FLOW_CHECKS } = input;
  const book = bookFiles(files, bookRoot);
  const { layout } = book;

  const premise = filesUnder(files, bookRoot, cross(layout.settings, layout.premise));
  const synopsis = filesUnder(files, bookRoot, cross(layout.settings, layout.synopsis));
  const bookOutline = filesUnder(files, bookRoot, cross(layout.outline, layout.bookOutline));

  const characters = filesUnder(files, bookRoot, layout.characters).filter(hasMarkdownExtension).length;
  const factions = filesUnder(files, bookRoot, layout.factions).filter(hasMarkdownExtension).length;
  const worldview = filesUnder(files, bookRoot, layout.world).filter(hasMarkdownExtension).length;
  const drafts = filesUnder(files, bookRoot, layout.drafts).length;

  const chapterOutlines = chapterOutlineNumbers(book.outline, layout);
  const volumeOutlines = volumeOutlineNumbers(book.outline, layout);
  const written = chapterNumbers(book.chapters, layout);

  const lastChapter = tracking?.lastChapter ?? 0;
  const adopted = new Set<number>(tracking?.adoptedChapters ?? []);
  if (tracking?.adoptedChapters === undefined) {
    for (let number = 1; number <= lastChapter; number += 1) adopted.add(number);
  }
  const volumeStart = tracking?.volumeStartChapter ?? 1;
  const plannedInVolume = [...chapterOutlines].filter((number) => number >= volumeStart).length;

  const recorded = new Set<number>([...written, ...adopted, ...Object.values(checks.chapters).flat()]);
  const chapters: ChapterState[] = [...recorded]
    .sort((left, right) => left - right)
    .map((number) => ({ number, actions: chapterActions(number, written, adopted, checks) }));

  const checked = (stepId: string, fallback: boolean): boolean => checks.steps[stepId] ?? fallback;

  return {
    book: {
      interviewDone: checked("book.interview", premise.length > 0 || synopsis.length > 0),
      coreDone: checked("book.core", synopsis.length > 0),
      outlineDone: checked("book.outline", bookOutline.length > 0),
      firstVolumeOutlineDone: checked("book.first-volume-outline", volumeOutlines.size > 0),
      firstTenChapterOutlinesDone: checked("book.first-ten-chapter-outlines", chapterOutlines.size >= 10)
    },
    settings: { characters, factions, worldview, drafts },
    volume: {
      number: Math.max(1, ...volumeOutlines),
      chapterOutlines: Math.min(plannedInVolume, MAX_VOLUME_CHAPTER_OUTLINES),
      chapters,
      checkupDone: checked("volume.checkup", false),
      settingsBackfillDone: checked("volume.settings-backfill", false),
      nextStarted: checked("volume.next-volume", false)
    },
    closing: { finished: checked("closing.finish", false) }
  };
}
