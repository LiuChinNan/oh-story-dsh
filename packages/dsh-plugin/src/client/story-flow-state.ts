/**
 * Derives the story-flow project state from what the workspace can prove.
 *
 * `story-flow.ts` is a pure decision engine that receives counts and flags.
 * This module is the one adapter between the real file tree and that engine:
 * it reads only file names (the workspace listing already carries them) and
 * the Tracking state JSON, never file bodies. Anything the disk cannot prove
 * (去 AI 味、審查、修訂, 卷末體檢, 下一卷) comes from the author's explicit
 * checks, kept per workspace as UI state.
 */

import type { WorkspaceFile } from "../plugin-contract.js";
import {
  SHORT_STORY_FILE_SET,
  STORY_DIRECTORY_FAMILIES,
  storyDirectoryFamily,
  TRACKING_STATE_FILE
} from "../creative-paths.js";
import {
  CHAPTER_ACTIONS,
  MAX_VOLUME_CHAPTER_OUTLINES,
  type ChapterActionId,
  type ChapterState,
  type FlowProjectState
} from "../story-flow.js";
import type { WorkbenchPreferenceStorage } from "./workbench-presence.js";

function baseName(path: string): string {
  return path.split("/").at(-1) ?? "";
}

function hasMarkdownExtension(path: string): boolean {
  return path.toLowerCase().endsWith(".md");
}

/**
 * The book root that owns a path: everything before the first story directory
 * (`""` for a single book at the workspace root, `"书名"` for a multi-book
 * layout). Short-story root files belong to their own directory.
 */
export function bookRootForPath(path: string): string | undefined {
  const parts = path.split("/");
  const index = parts.findIndex((segment, position) => position < parts.length - 1 && storyDirectoryFamily(segment) !== undefined);
  if (index >= 0) return parts.slice(0, index).join("/");
  const name = parts.at(-1);
  return name !== undefined && SHORT_STORY_FILE_SET.has(name) ? parts.slice(0, -1).join("/") : undefined;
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

/** The book's Tracking state file, the only structured progress source the flow reads. */
export function trackingStatePath(files: readonly WorkspaceFile[], root: string): string | undefined {
  const spellings: readonly string[] = STORY_DIRECTORY_FAMILIES.tracking;
  return files.find((file) => {
    const relative = relativeToRoot(file.path, root);
    if (relative === undefined) return false;
    const parts = relative.split("/");
    return parts.length === 2 && spellings.includes(parts[0] ?? "") && parts[1] === TRACKING_STATE_FILE;
  })?.path;
}

function storyFiles(files: readonly WorkspaceFile[], root: string, family: keyof typeof STORY_DIRECTORY_FAMILIES): string[] {
  const spellings: readonly string[] = STORY_DIRECTORY_FAMILIES[family];
  return files.flatMap((file) => {
    const relative = relativeToRoot(file.path, root);
    if (relative === undefined) return [];
    const first = relative.split("/", 1)[0];
    return first !== undefined && spellings.includes(first) ? [relative] : [];
  });
}

/** Files below `settings/{group}/`, accepting every documented spelling. */
function settingGroupFiles(files: readonly WorkspaceFile[], root: string, group: readonly string[]): string[] {
  return storyFiles(files, root, "settings").filter((relative) => {
    const parts = relative.split("/");
    return parts.length >= 3 && group.includes(parts[1] ?? "");
  });
}

const CHAPTER_OUTLINE_PATTERNS: readonly RegExp[] = [
  /^chapter-(\d{1,4})(?:-(\d{1,4}))?\.md$/u,
  /^细纲_第(\d{1,4})(?:-(\d{1,4}))?章\.md$/u,
  /^細綱_第(\d{1,4})(?:-(\d{1,4}))?章\.md$/u
];

const VOLUME_OUTLINE_PATTERNS: readonly RegExp[] = [
  /^volume-(\d{1,3})\.md$/u,
  /^卷纲_第(\d{1,3})卷\.md$/u,
  /^卷綱_第(\d{1,3})卷\.md$/u
];

function matchedNumbers(paths: Iterable<string>, patterns: readonly RegExp[]): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const path of paths) {
    const name = baseName(path);
    for (const pattern of patterns) {
      const match = pattern.exec(name);
      if (match === null) continue;
      const start = Number(match[1]);
      const end = match[2] === undefined ? start : Number(match[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) break;
      for (let number = start; number <= end; number += 1) numbers.add(number);
      break;
    }
  }
  return numbers;
}

/** Chapter numbers covered by chapter outlines, expanding range files (`chapter-001-010.md`). */
export function chapterOutlineNumbers(paths: Iterable<string>): ReadonlySet<number> {
  return matchedNumbers(paths, CHAPTER_OUTLINE_PATTERNS);
}

export function volumeOutlineNumbers(paths: Iterable<string>): ReadonlySet<number> {
  return matchedNumbers(paths, VOLUME_OUTLINE_PATTERNS);
}

const CHAPTER_FILE_PATTERN = /^(?:第)?(\d{1,5})(?:章|[_\-. ])/u;

/** Chapter numbers of manuscript files (`第001章_章名.md`, legacy `正文/`). */
export function chapterNumbers(paths: Iterable<string>): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const path of paths) {
    const match = CHAPTER_FILE_PATTERN.exec(baseName(path));
    const number = match === null ? Number.NaN : Number(match[1]);
    if (Number.isInteger(number) && number >= 1) numbers.add(number);
  }
  return numbers;
}

/** The subset of `tracking/_tracking-state.json` the flow needs. */
export interface TrackingSnapshot {
  readonly lastChapter: number;
  readonly volumeLabel: string | undefined;
  readonly volumeStartChapter: number;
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
  const record = value as { readonly last_chapter?: unknown; readonly context?: unknown };
  const lastChapter = typeof record.last_chapter === "number" && Number.isInteger(record.last_chapter) && record.last_chapter >= 0
    ? record.last_chapter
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

export interface FlowStateInput {
  readonly files: readonly WorkspaceFile[];
  readonly bookRoot: string;
  readonly tracking?: TrackingSnapshot | undefined;
  readonly checks?: FlowChecks | undefined;
}

/** Short stories use their own three-file layout and do not run the long-form flow. */
export function isShortStoryBook(files: readonly WorkspaceFile[], bookRoot: string): boolean {
  return files.some((file) => {
    const relative = relativeToRoot(file.path, bookRoot);
    return relative !== undefined && !relative.includes("/") && SHORT_STORY_FILE_SET.has(relative);
  });
}

function chapterActions(
  number: number,
  written: ReadonlySet<number>,
  lastChapter: number,
  checks: FlowChecks
): ChapterActionId[] {
  const actions: ChapterActionId[] = [];
  for (const action of CHAPTER_ACTIONS) {
    const stepId = `volume.chapter.${action.id}`;
    const done = number <= lastChapter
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
  const settingsFiles = storyFiles(files, bookRoot, "settings");
  const outlineFiles = storyFiles(files, bookRoot, "outline");
  const chapterFiles = storyFiles(files, bookRoot, "chapters");

  const premiseFiles = settingsFiles.filter((relative) => {
    const parts = relative.split("/");
    return parts.length === 2 && ["premise.md", "题材定位.md", "題材定位.md"].includes(parts[1] ?? "");
  });
  const synopsisFiles = settingsFiles.filter((relative) => {
    const parts = relative.split("/");
    return parts.length === 2 && ["synopsis.md", "全书梗概.md", "全書梗概.md"].includes(parts[1] ?? "");
  });
  const bookOutlineFiles = outlineFiles.filter((relative) => {
    const parts = relative.split("/");
    return parts.length === 2 && ["outline.md", "大纲.md", "大綱.md"].includes(parts[1] ?? "");
  });

  const characters = settingGroupFiles(files, bookRoot, ["characters", "角色"]).filter(hasMarkdownExtension).length;
  const factions = settingGroupFiles(files, bookRoot, ["factions", "势力", "勢力"]).filter(hasMarkdownExtension).length;
  const worldview = settingGroupFiles(files, bookRoot, ["world", "世界观", "世界觀"]).filter(hasMarkdownExtension).length;
  const drafts = files.filter((file) => relativeToRoot(file.path, bookRoot)?.startsWith(".story/candidates/") === true).length;

  const chapterOutlines = chapterOutlineNumbers(outlineFiles);
  const volumeOutlines = volumeOutlineNumbers(outlineFiles);
  const written = chapterNumbers(chapterFiles);

  const lastChapter = tracking?.lastChapter ?? 0;
  const volumeStart = tracking?.volumeStartChapter ?? 1;
  const plannedInVolume = [...chapterOutlines].filter((number) => number >= volumeStart).length;

  const recorded = new Set<number>([...written, ...Object.values(checks.chapters).flat()]);
  for (let number = 1; number <= lastChapter; number += 1) recorded.add(number);
  const chapters: ChapterState[] = [...recorded]
    .sort((left, right) => left - right)
    .map((number) => ({ number, actions: chapterActions(number, written, lastChapter, checks) }));

  const checked = (stepId: string, fallback: boolean): boolean => checks.steps[stepId] ?? fallback;

  return {
    book: {
      interviewDone: checked("book.interview", premiseFiles.length > 0 || synopsisFiles.length > 0),
      coreDone: checked("book.core", synopsisFiles.length > 0),
      outlineDone: checked("book.outline", bookOutlineFiles.length > 0),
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
