import type { AssistantChatData, ChatSnapshot } from "@deepseek-ai/dsh-client-ui-chat/client";
import type {
  ConversationTimelineSnapshot,
  PartialAssistant,
  RunningToolCall,
  ToolCallBlock
} from "@deepseek-ai/dsh-client-ui-conversation/client";
import {
  creativeRootForPath,
  EDITABLE_EXTENSIONS,
  editableCreativePath,
  isCreativeRootPath,
  isMultiBookStoryPath,
  isPublishRootFile,
  pathExtension,
  safeRelativePath,
  SHORT_STORY_FILE_FAMILIES,
  SHORT_STORY_FILE_SET,
  STORY_DIRECTORY_FAMILIES
} from "../creative-paths.js";
import { FILE_MUTATION_TOOLS } from "../plugin-contract.js";
import { directoryLabel, shortFileLabel } from "./workbench-catalog.js";

export type MutationToolName = "write" | "edit" | "str_replace_editor";

export interface FileMutationActivity {
  readonly callId: string;
  readonly name: MutationToolName;
  readonly argsRaw: string;
  readonly stage: "streaming" | "running";
  readonly path: string | undefined;
  readonly operation: "replace-file" | "replace-text" | "insert-text" | undefined;
  readonly oldText: string | undefined;
  readonly newText: string | undefined;
  readonly replaceAll: boolean;
}

interface JsonStringPrefix {
  readonly value: string;
  readonly complete: boolean;
}

/** Every workbench mode in navigation order; the union and the label map derive from it. */
export const WORKBENCH_MODES = ["story"] as const;
export type WorkbenchMode = (typeof WORKBENCH_MODES)[number];
export const DEFAULT_WORKBENCH_MODE: WorkbenchMode = WORKBENCH_MODES[0];

const WORKBENCH_LABELS: Readonly<Record<WorkbenchMode, string>> = {
  story: "小说"
};

export function workbenchLabel(mode: WorkbenchMode): string {
  return WORKBENCH_LABELS[mode];
}

export interface WorkspaceFilePath {
  readonly path: string;
}

/** Oh Story short fiction: one book as three files at the workspace root. */
export const SHORT_STORY_FILES: ReadonlySet<string> = SHORT_STORY_FILE_SET;
const MUTATING_CALLS = new Set<string>([...FILE_MUTATION_TOOLS, "bash", "run_code", "oh_story_role"]);

/** Read the latest running Assistant step, including tool-only steps hidden from the Chat list. */
export function streamingAssistant(timeline: ConversationTimelineSnapshot): PartialAssistant | null {
  for (const turnNumber of timeline.turnOrder.toReversed()) {
    const turn = timeline.turns.get(turnNumber);
    if (turn === undefined) continue;
    for (const step of turn.steps.toReversed()) {
      const assistant: AssistantChatData | undefined = step.data.get("assistant-step");
      if (assistant?.status === "running") return assistant;
    }
  }
  return null;
}

function decodeEscape(character: string): string | undefined {
  switch (character) {
    case "\"": return "\"";
    case "\\": return "\\";
    case "/": return "/";
    case "b": return "\b";
    case "f": return "\f";
    case "n": return "\n";
    case "r": return "\r";
    case "t": return "\t";
    default: return undefined;
  }
}

/** Read a JSON string even while the model is still streaming its closing quote. */
export function jsonStringPrefix(raw: string, key: string): JsonStringPrefix | undefined {
  const match = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}"\\s*:\\s*"`, "u").exec(raw);
  if (match === null) return undefined;
  let value = "";
  for (let index = match.index + match[0].length; index < raw.length; index += 1) {
    const character = raw[index] ?? "";
    if (character === "\"") return { value, complete: true };
    if (character !== "\\") { value += character; continue; }
    const escape = raw[index + 1];
    if (escape === undefined) return { value, complete: false };
    if (escape === "u") {
      const hex = raw.slice(index + 2, index + 6);
      if (!/^[\da-f]{4}$/iu.test(hex)) return { value, complete: false };
      value += String.fromCharCode(Number.parseInt(hex, 16));
      index += 5;
      continue;
    }
    const decoded = decodeEscape(escape);
    if (decoded === undefined) return { value, complete: false };
    value += decoded;
    index += 1;
  }
  return { value, complete: false };
}

function completedString(raw: string, key: string): string | undefined {
  const value = jsonStringPrefix(raw, key);
  return value?.complete === true ? value.value : undefined;
}

export function parsedArgs(raw: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}

function mutationFromArgs(name: string, callId: string, argsRaw: string, stage: FileMutationActivity["stage"], argumentsComplete?: boolean): FileMutationActivity | undefined {
  const complete = parsedArgs(argsRaw);
  if (name === "write") {
    return {
      callId, name, argsRaw, stage,
      path: jsonStringPrefix(argsRaw, "file_path")?.value,
      operation: "replace-file",
      oldText: undefined,
      newText: jsonStringPrefix(argsRaw, "content")?.value,
      replaceAll: false
    };
  }
  if (name === "edit") {
    return {
      callId, name, argsRaw, stage,
      path: jsonStringPrefix(argsRaw, "file_path")?.value,
      operation: "replace-text",
      oldText: completedString(argsRaw, "old_string"),
      newText: jsonStringPrefix(argsRaw, "new_string")?.value,
      replaceAll: complete?.replace_all === true
    };
  }
  if (name !== "str_replace_editor") return undefined;
  const command = completedString(argsRaw, "command");
  if (command === "view") return undefined;
  const path = jsonStringPrefix(argsRaw, "path")?.value;
  if (command === "create") {
    return {
      callId, name, argsRaw, stage, path,
      operation: "replace-file",
      oldText: undefined,
      newText: jsonStringPrefix(argsRaw, "file_text")?.value,
      replaceAll: false
    };
  }
  if (command === "str_replace") {
    return {
      callId, name, argsRaw, stage, path,
      operation: "replace-text",
      oldText: completedString(argsRaw, "old_str"),
      newText: jsonStringPrefix(argsRaw, "new_str")?.value ?? ((argumentsComplete ?? complete !== undefined) ? "" : undefined),
      replaceAll: complete?.replace_all === true
    };
  }
  if (command === "insert") {
    return {
      callId, name, argsRaw, stage, path,
      operation: "insert-text",
      oldText: undefined,
      newText: jsonStringPrefix(argsRaw, "new_str")?.value,
      replaceAll: false
    };
  }
  return { callId, name, argsRaw, stage, path, operation: undefined, oldText: undefined, newText: undefined, replaceAll: false };
}

function visitRunning(blocks: readonly ToolCallBlock[], visit: (call: RunningToolCall) => void): void {
  for (const block of blocks) {
    if (!("kind" in block)) visit(block);
    visitRunning(block.subCalls, visit);
  }
}

/** A call a finished Assistant step issued that DSH has not settled yet. */
export interface UndispatchedCall {
  readonly callId: string;
  readonly name: string;
  readonly argsRaw: string;
}

/**
 * Calls of the open Turn whose Assistant step has finished streaming but that have no result yet.
 * DSH 0.1.7 hides such a call's tool row until its durable `tool/call` event — through pre-execute
 * hooks and any approval — so it is in neither `partial` nor the running calls, and a call it does
 * list on rc.2 stays `preparing` without arguments. The step's own tool-call block still holds them.
 */
export function undispatchedCalls(chat: ChatSnapshot): UndispatchedCall[] {
  const turnNumber = chat.timeline.turnOrder.at(-1);
  const turn = turnNumber === undefined ? undefined : chat.timeline.turns.get(turnNumber);
  // Only a closed Turn is finished: a Turn whose start fell outside the loaded history window
  // reports `unknown` while it still runs. Callers pass the result only while the Session runs.
  if (turn === undefined || turn.status === "closed") return [];
  const calls: UndispatchedCall[] = [];
  for (const step of turn.steps) {
    const assistant: AssistantChatData | undefined = step.data.get("assistant-step");
    if (assistant?.status !== "settled") continue;
    for (const block of assistant.blocks) {
      if (block.kind === "tool-call") calls.push({ callId: block.callId, name: block.name, argsRaw: block.argsRaw });
    }
  }
  if (calls.length === 0) return calls;
  const settled = new Set<string>();
  for (const node of chat.legacy.nodes as readonly unknown[]) {
    const value = node as { readonly kind?: unknown; readonly callId?: unknown };
    if (value.kind === "tool-result" && typeof value.callId === "string") settled.add(value.callId);
  }
  return calls.filter((call) => !settled.has(call.callId));
}

export function sameUndispatchedCalls(left: readonly UndispatchedCall[], right: readonly UndispatchedCall[]): boolean {
  return left.length === right.length && left.every((call, index) => (
    call.callId === right[index]?.callId && call.argsRaw === right[index].argsRaw
  ));
}

/** Return every active file mutation in official DSH dispatch order, including nested Code Mode calls. */
export function fileMutations(
  runningCalls: readonly RunningToolCall[],
  partial: PartialAssistant | null = null,
  undispatched: readonly UndispatchedCall[] = []
): FileMutationActivity[] {
  const values: FileMutationActivity[] = [];
  visitRunning(runningCalls, (call) => {
    if (call.phase === "start") {
      const mutation = mutationFromArgs(call.name, call.callId, call.argsRaw, "running");
      if (mutation !== undefined) values.push(mutation);
      return;
    }
    // Alpha publishes lazy arguments while preparing; rc.2 still relies on the
    // Assistant block below. Read on every projection, since args grows in place.
    if (call.args === undefined || !["write", "edit", "str_replace_editor"].includes(call.name)) return;
    const fields: Record<string, unknown> = {};
    for (const key of ["file_path", "path", "content", "file_text", "new_string", "new_str", "old_string", "old_str", "command", "insert_line", "replace_all"]) {
      if (["old_string", "old_str", "command"].includes(key) && !call.args.complete(key)) continue;
      const value = call.args.text(key) ?? call.args.value(key);
      if (value !== undefined) fields[key] = value;
    }
    if (Object.keys(fields).length === 0) return;
    const mutation = mutationFromArgs(call.name, call.callId, JSON.stringify(fields), "streaming", call.args.closed());
    if (mutation !== undefined) values.push(mutation);
  });
  for (const call of undispatched) {
    if (values.some((candidate) => candidate.callId === call.callId)) continue;
    const mutation = mutationFromArgs(call.name, call.callId, call.argsRaw, "running");
    if (mutation !== undefined) values.push(mutation);
  }
  for (const block of partial?.blocks ?? []) {
    if (block.kind !== "tool-call") continue;
    const value = mutationFromArgs(block.name, block.callId, block.argsRaw, "streaming");
    if (value !== undefined && !values.some((candidate) => candidate.callId === value.callId)) values.push(value);
  }
  return values;
}

/** Running calls whose settlement may have changed creative files. */
export function mutatingCallIds(runningCalls: readonly RunningToolCall[]): ReadonlySet<string> {
  const ids = new Set<string>();
  visitRunning(runningCalls, (call) => { if (MUTATING_CALLS.has(call.name)) ids.add(call.callId); });
  return ids;
}

function settledMutationSignals(block: ToolCallBlock): string[] {
  const nested = block.subCalls.flatMap(settledMutationSignals);
  if (!("kind" in block) || block.isError) return nested;
  if (block.call === null) return nested;
  const mutation = mutationFromArgs(block.call.name, block.callId, block.call.argsRaw, "running");
  return mutation?.path === undefined ? nested : [`${block.callId}\0${mutation.path}`, ...nested];
}

function latestSettledWrite(chat: ChatSnapshot): { readonly signal: string; readonly turn: number | undefined } | undefined {
  for (const key of chat.order.toReversed()) {
    const node = chat.nodes.get(key);
    if (node?.kind !== "tool-call") continue;
    const root = (node.data as { readonly root?: ToolCallBlock }).root;
    const signal = root === undefined ? undefined : settledMutationSignals(root).at(-1);
    if (signal === undefined) continue;
    const location = node.location;
    return { signal, turn: location.kind === "turn" || location.kind === "step" ? location.turn.turn : undefined };
  }
  return undefined;
}

/** Latest durable successful mutation, used when a fast call skips the live render window. */
export function latestSettledMutation(chat: ChatSnapshot): string | undefined {
  return latestSettledWrite(chat)?.signal;
}

/** The Turn that produced {@link latestSettledMutation}, when the Chat still locates it. */
export function latestSettledMutationTurn(chat: ChatSnapshot): number | undefined {
  return latestSettledWrite(chat)?.turn;
}

/** The last Turn while it is open. A reloaded Session shows history Turns as closed. */
export function openTurn(chat: ChatSnapshot): number | undefined {
  const turnNumber = chat.timeline.turnOrder.at(-1);
  if (turnNumber === undefined) return undefined;
  return chat.timeline.turns.get(turnNumber)?.status === "open" ? turnNumber : undefined;
}

/** Convert a DSH tool path to the creative-relative path accepted by the narrow route. */
export function creativeRelativePath(path: string | undefined, cwd: string | undefined): string | undefined {
  if (path === undefined || path === "") return undefined;
  const normalized = path.replaceAll("\\", "/");
  const root = cwd?.replaceAll("\\", "/").replace(/\/$/u, "");
  const insideRoot = root !== undefined && normalized.startsWith(`${root}/`);
  if ((normalized.startsWith("/") || /^[a-z]:\//iu.test(normalized) || normalized.startsWith("file:")) && !insideRoot) return undefined;
  const relative = insideRoot ? normalized.slice(root.length + 1) : normalized.replace(/^\.\//u, "");
  if (!safeRelativePath(relative) || !isCreativeRootPath(relative) || !editableCreativePath(relative)) return undefined;
  return relative;
}

export function workbenchModeForPath(path: string | undefined): WorkbenchMode | undefined {
  if (path === undefined || path === "") return undefined;
  return creativeRootForPath(path) === undefined ? undefined : "story";
}

/** How the workbench previews a selected file, decided from the shared editable-extension table. */
export interface FilePreviewKind {
  readonly markdown: boolean;
  readonly jsonl: boolean;
  readonly structured: boolean;
  readonly previewable: boolean;
}

export function filePreviewKind(path: string | undefined): FilePreviewKind {
  const extension = path === undefined ? undefined : pathExtension(path);
  const markdown = extension === EDITABLE_EXTENSIONS.markdown;
  const jsonl = extension === EDITABLE_EXTENSIONS.jsonl;
  const structured = jsonl || extension === EDITABLE_EXTENSIONS.json;
  return { markdown, jsonl, structured, previewable: markdown || jsonl };
}

/** Human-facing Chinese label for a creative workspace file activity (Story v0.11.0). */
export function fileActivityLabel(path: string | undefined): string | undefined {
  if (path === undefined || path === "") return undefined;
  const normalized = path.replaceAll("\\", "/");
  const parts = normalized.split("/");
  const name = parts.at(-1) ?? "";
  const mode = workbenchModeForPath(normalized);

  if (mode === "story") {
    if (isPublishRootFile(name)) return "发布资料";
    const section = isMultiBookStoryPath(normalized) ? parts[1] : parts[0];
    if (section === undefined) return "小说文件";
    return shortFileLabel(section) ?? directoryLabel(section) ?? "小说文件";
  }

  return undefined;
}

/** Choose the first useful document when a creative workbench opens. */
export function preferredWorkbenchFile(
  files: readonly WorkspaceFilePath[],
  mode: WorkbenchMode
): string | undefined {
  const matching = files.filter((file) => workbenchModeForPath(file.path) === mode);
  const preferences: readonly ((path: string) => boolean)[] = mode === "story"
    ? [
        storyPreference("chapters", /\.md$/u),
        storyPreference("manuscript"),
        storyPreference("sections"),
        storyPreference("outline", /\.md$/u),
        isPublishRootFile,
        storyPreference("deconstructions", /\.md$/u),
        storyPreference("scans", /\.md$/u),
        storyPreference("covers", /\.md$/u),
        (path) => /\.md$/u.test(path)
      ]
    : [];
  for (const matches of preferences) {
    const match = matching.find((file) => matches(file.path));
    if (match !== undefined) return match.path;
  }
  return matching[0]?.path;
}

/** Match a directory or short-file family at the root or under one book prefix. */
function storyPreference(family: keyof typeof STORY_DIRECTORY_FAMILIES | keyof typeof SHORT_STORY_FILE_FAMILIES, suffix?: RegExp): (path: string) => boolean {
  const isDirectory = family in STORY_DIRECTORY_FAMILIES;
  const names: readonly string[] = isDirectory
    ? STORY_DIRECTORY_FAMILIES[family as keyof typeof STORY_DIRECTORY_FAMILIES]
    : SHORT_STORY_FILE_FAMILIES[family as keyof typeof SHORT_STORY_FILE_FAMILIES];
  const alternation = names.map(escapeRegExp).join("|");
  const middle = isDirectory ? "/.*" : "";
  const tail = suffix === undefined ? "" : suffix.source;
  const pattern = new RegExp(`^(?:[^/]+/)?(?:${alternation})${middle}${tail}$`, "u");
  return (path: string) => pattern.test(path);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

export interface AdjacentStoryChapters {
  readonly prev?: string | undefined;
  readonly next?: string | undefined;
  readonly index?: number | undefined;
  readonly total?: number | undefined;
}

function compareChapterPaths(left: string, right: string): number {
  const leftParts = left.split("/");
  const rightParts = right.split("/");
  const shared = Math.min(leftParts.length, rightParts.length);
  for (let index = 0; index < shared; index += 1) {
    const diff = (leftParts[index] ?? "").localeCompare(rightParts[index] ?? "", "zh-Hans-CN", { numeric: true });
    if (diff !== 0) return diff;
  }
  return leftParts.length - rightParts.length;
}

/**
 * Find the previous and next `.md` chapter inside the same story chapters directory
 * (`chapters/` or the legacy `正文/`, at the root or under one book prefix), sorted
 * with Chinese natural order.
 */
const CHAPTER_DIRECTORY_PATTERN = new RegExp(
  `^((?:[^/]+/)?(?:${STORY_DIRECTORY_FAMILIES.chapters.map(escapeRegExp).join("|")})/).+\\.md$`,
  "iu"
);

export function adjacentStoryChapters(
  files: readonly WorkspaceFilePath[],
  selected?: string
): AdjacentStoryChapters {
  if (selected === undefined || selected === "" || workbenchModeForPath(selected) !== "story") return {};
  const match = CHAPTER_DIRECTORY_PATTERN.exec(selected);
  if (match === null) return {};
  const prefix = match[1]!;
  const unique = new Set<string>();
  for (const file of files) {
    if (file.path.startsWith(prefix) && /\.md$/iu.test(file.path) && workbenchModeForPath(file.path) === "story") {
      unique.add(file.path);
    }
  }
  const chapters = [...unique].sort((left, right) =>
    compareChapterPaths(left.slice(prefix.length), right.slice(prefix.length))
  );
  const index = chapters.indexOf(selected);
  if (index < 0) return {};
  const prev = index > 0 ? chapters[index - 1] : undefined;
  const next = index + 1 < chapters.length ? chapters[index + 1] : undefined;
  return {
    ...(prev === undefined ? {} : { prev }),
    ...(next === undefined ? {} : { next }),
    index,
    total: chapters.length
  };
}

/** Project one streamed mutation over its immediate predecessor. */
export function previewMutation(activity: FileMutationActivity, base: string): string | undefined {
  if (activity.operation === "replace-file") return activity.newText;
  if (activity.operation === "replace-text") {
    if (activity.oldText === undefined || activity.newText === undefined || activity.oldText === "") return undefined;
    if (activity.replaceAll) return base.includes(activity.oldText) ? base.split(activity.oldText).join(activity.newText) : undefined;
    const at = base.indexOf(activity.oldText);
    return at < 0 ? undefined : `${base.slice(0, at)}${activity.newText}${base.slice(at + activity.oldText.length)}`;
  }
  if (activity.operation === "insert-text") {
    if (activity.newText === undefined) return undefined;
    const rawLine = /"insert_line"\s*:\s*(\d+)/u.exec(activity.argsRaw)?.[1];
    if (rawLine === undefined) return undefined;
    const line = Number.parseInt(rawLine, 10);
    const parts = base.split("\n");
    const at = Math.max(0, Math.min(parts.length, line));
    parts.splice(at, 0, activity.newText);
    return parts.join("\n");
  }
  return undefined;
}
