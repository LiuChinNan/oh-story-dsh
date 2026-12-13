import type { WorkbenchMode } from "./file-activity.js";
import type { StoryPane, StoryView } from "./workbench-layout.js";
import type { WorkbenchPreference } from "./workbench-presence.js";

export const EDITOR_MODES = ["preview", "source"] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

export interface FileBuffer {
  readonly content: string;
  readonly saved: string;
  readonly source: "disk" | "human" | "agent";
  readonly version: string;
  readonly saving?: boolean | undefined;
  readonly error?: string | undefined;
  readonly missing?: boolean | undefined;
  readonly conflict?: {
    readonly message: string;
    readonly theirs?: string | undefined;
    readonly theirsVersion?: string | undefined;
  } | undefined;
}

export interface WorkbenchMemory {
  buffers: Record<string, FileBuffer>;
  workbenchPreference: WorkbenchPreference | undefined;
  editorMode: EditorMode;
  storyPane: StoryPane;
  storyFilesOpen: boolean;
  storySidebarCollapsed: boolean;
  /** Main-area view: the flow overview or the file editor. */
  storyView: StoryView;
  expanded: Record<string, boolean>;
  selected: string | undefined;
  workbench: WorkbenchMode;
  /** Latest settled Agent write the workbench has already followed or taken as history. */
  settledMutation: string | undefined;
  /** False only in a Store instance the plugin has not restored this Session's memory into yet. */
  hydrated: boolean;
}

export type Update<T> = T | ((current: T) => T);

export function applyUpdate<T>(current: T, update: Update<T>): T {
  return typeof update === "function" ? (update as (value: T) => T)(current) : update;
}

/**
 * DSH 0.1.7 binds session-scoped Store instances to the Session binding's generation and drops
 * them when that generation is released or rebound, which a Session switch is enough to do, and
 * a mounted slot can be handed a fresh instance. The workbench keeps unsaved drafts, production
 * jobs and layout in its Store, and those lived for the page before, so the plugin holds its own
 * page-lifetime copy and restores it into every fresh instance.
 */
export const MAX_SESSION_MEMORY = 32;
export const workbenchMemoryBySession = new Map<string, WorkbenchMemory>();

export function rememberSessionMemory(sessionId: string, memory: WorkbenchMemory): void {
  workbenchMemoryBySession.delete(sessionId);
  workbenchMemoryBySession.set(sessionId, memory);
  while (workbenchMemoryBySession.size > MAX_SESSION_MEMORY) {
    const oldest = workbenchMemoryBySession.keys().next().value;
    if (oldest === undefined) break;
    workbenchMemoryBySession.delete(oldest);
  }
}
