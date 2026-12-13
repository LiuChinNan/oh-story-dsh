import type { Context as ClientContext } from "@deepseek-ai/cordis";
import type { ISessions } from "@deepseek-ai/dsh-api-session-controller/client";
import { defineStore } from "@deepseek-ai/dsh-client-store";
import type { PartialAssistant, RunningToolCall } from "@deepseek-ai/dsh-client-ui-conversation/client";
import type {} from "@deepseek-ai/dsh-client-ui-chat/client";
import type {} from "@deepseek-ai/dsh-client-ui-layout/client";
import type {} from "@deepseek-ai/dsh-client-ui-renderer/client";
import type {} from "@deepseek-ai/dsh-client-ui-session/client";
import type { PropsRenderSlots, PropsRuntime, PropsStore } from "@deepseek-ai/dsh-client-ui-slots";
import type { ToolCallViewProps } from "@deepseek-ai/dsh-client-ui-tool/client";
import { Component, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isPublishRootFile, isTrackingPath, resolveRelativeSegments } from "../creative-paths.js";
import type { FlowStep } from "../story-flow.js";
import { OH_STORY_PACKAGE_ID, OH_STORY_PLUGIN_NAME, WORKBENCH_ROUTES, WORKBENCH_STYLESHEET_ID, type WorkspaceFile, type WorkspaceFilePayload, type WorkspacePayload } from "../plugin-contract.js";
import {
  adjacentStoryChapters,
  creativeRelativePath,
  DEFAULT_WORKBENCH_MODE,
  fileActivityLabel,
  fileMutations,
  filePreviewKind,
  latestSettledMutation,
  latestSettledMutationTurn,
  mutatingCallIds,
  openTurn,
  parsedArgs,
  preferredWorkbenchFile,
  previewMutation,
  sameUndispatchedCalls,
  SHORT_STORY_FILES,
  streamingAssistant,
  undispatchedCalls,
  workbenchLabel,
  workbenchModeForPath,
  type UndispatchedCall,
  type WorkbenchMode
} from "./file-activity.js";
import { buildFileTree, type FileTreeNode } from "./file-tree.js";
import { ConfirmButton } from "./confirm-button.js";
import { JsonlPreview } from "./jsonl-preview.js";
import { MarkdownPreview } from "./markdown-preview.js";
import {
  hasCreativeProject,
  readWorkbenchPreference,
  resolveWelcomeGuideEnabled,
  resolveWorkbenchOpen,
  workbenchPreferenceStorage,
  writeWorkbenchPreference,
  type WorkbenchPreference
} from "./workbench-presence.js";
import {
  OhStoryPluginConfig,
  WelcomeGuide,
  WelcomeGuideController,
  type WelcomeConfigForm
} from "./welcome-guide.js";
import { focusChatContext } from "./chat-context.js";
import { WorkbenchModeTabs } from "./workbench-mode-tabs.js";
import { createWorkbenchModesStore, resolveVisibleWorkbench } from "./workbench-settings.js";
import { WorkbenchSettingsButton, WorkbenchSettingsPanel } from "./workbench-settings-panel.js";
import { setLayoutAttribute, STORY_PANES, WORKBENCH_LAYOUT_ATTRIBUTES, type StoryPane, type StoryView } from "./workbench-layout.js";
import { storyGroupRank } from "./workbench-catalog.js";
import { StoryOverview } from "./story-overview.js";
import {
  DEFAULT_FLOW_SETTINGS,
  promptForAction,
  readFlowSettings,
  withPreset,
  withStepEnabled,
  writeFlowSettings,
  type FlowPresetId,
  type FlowSettings
} from "./story-flow-preset.js";
import {
  activeBookRoot,
  deriveFlowProjectState,
  EMPTY_FLOW_CHECKS,
  isShortStoryBook,
  progressSource,
  readFlowChecks,
  toggleChapterCheck,
  toggleStepCheck,
  writeFlowChecks,
  type FlowChecks
} from "./story-flow-state.js";
import { endpoint, handleTabKey, ohStoryEndpointUrl } from "./workbench-ui.js";

const workbenchModesStore = createWorkbenchModesStore(workbenchPreferenceStorage());
const MAX_STYLESHEET_RETRIES = 3;

function scheduleWorkbenchStylesheetRetry(doc: Document, failedLink: HTMLLinkElement, attempt: number): void {
  if (attempt >= MAX_STYLESHEET_RETRIES || failedLink.dataset.ohStoryCssRetrying === "1") return;
  failedLink.dataset.ohStoryCssRetrying = "1";
  const baseUrl = ohStoryEndpointUrl(WORKBENCH_ROUTES.stylesheet);
  globalThis.setTimeout(() => {
    if (doc.head == null) return;
    const current = doc.getElementById(WORKBENCH_STYLESHEET_ID);
    if (current !== null && current !== failedLink) return;
    if (current !== null) current.remove();
    const nextAttempt = attempt + 1;
    const next = doc.createElement("link");
    next.id = WORKBENCH_STYLESHEET_ID;
    next.rel = "stylesheet";
    next.dataset.ohStoryCssRetries = String(nextAttempt);
    const retryUrl = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}retry=${String(nextAttempt)}`;
    next.href = retryUrl;
    attachWorkbenchStylesheetListeners(doc, next, nextAttempt);
    doc.head.appendChild(next);
  }, 600 * (attempt + 1));
}

function attachWorkbenchStylesheetListeners(doc: Document, link: HTMLLinkElement, attempt: number): void {
  if (link.dataset.ohStoryCssObserved === "1") return;
  link.dataset.ohStoryCssObserved = "1";
  link.addEventListener("load", () => {
    link.dataset.ohStoryCssState = "loaded";
  }, { once: true });
  link.addEventListener("error", () => {
    link.dataset.ohStoryCssState = "error";
    scheduleWorkbenchStylesheetRetry(doc, link, attempt);
  }, { once: true });
}

/**
 * Ensure the shared external workbench stylesheet is linked once in `<head>`.
 * DSH's `webserver/index-inject` injects `#oh-story-workbench-css` on initial HTML load;
 * this fallback handles dynamic plugin reloads, non-injected hosts, and transient 401/503 retries
 * without bundling CSS into JS.
 */
function ensureWorkbenchStylesheet(doc: Document | null | undefined): void {
  if (doc?.head == null || typeof doc.getElementById !== "function" || typeof doc.createElement !== "function") return;
  const existing = doc.getElementById(WORKBENCH_STYLESHEET_ID);
  if (existing !== null) {
    if (existing instanceof HTMLLinkElement) {
      if (existing.dataset.ohStoryCssState === "loaded" || existing.sheet !== null) {
        existing.dataset.ohStoryCssState = "loaded";
        return;
      }
      const retries = Number.parseInt(existing.dataset.ohStoryCssRetries ?? "0", 10) || 0;
      if (existing.dataset.ohStoryCssState === "error") {
        scheduleWorkbenchStylesheetRetry(doc, existing, retries);
        return;
      }
      attachWorkbenchStylesheetListeners(doc, existing, retries);
      const perf = typeof globalThis.performance === "object" && typeof globalThis.performance.getEntriesByName === "function"
        ? globalThis.performance.getEntriesByName(existing.href)
        : [];
      if (doc.readyState === "complete" && existing.sheet === null && perf.length > 0) {
        existing.dataset.ohStoryCssState = "error";
        scheduleWorkbenchStylesheetRetry(doc, existing, retries);
      }
    }
    return;
  }
  const link = doc.createElement("link");
  link.id = WORKBENCH_STYLESHEET_ID;
  link.rel = "stylesheet";
  link.dataset.ohStoryCssRetries = "0";
  link.href = ohStoryEndpointUrl(WORKBENCH_ROUTES.stylesheet);
  attachWorkbenchStylesheetListeners(doc, link, 0);
  doc.head.appendChild(link);
}

function useWorkbenchStylesheet(doc?: Document | null): void {
  useLayoutEffect(() => {
    ensureWorkbenchStylesheet(doc ?? (typeof globalThis.document === "object" ? globalThis.document : undefined));
  }, [doc]);
}

function OnceWorkbenchStylesheet() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    ensureWorkbenchStylesheet(ref.current?.ownerDocument ?? (typeof globalThis.document === "object" ? globalThis.document : undefined));
  }, []);
  return <span ref={ref} className="oh-story-bridge-marker" aria-hidden />;
}

interface SessionHeroWelcomeEntry {
  readonly suppress: boolean;
  readonly workspaceWelcomeGuide?: boolean | undefined;
  readonly focusChat?: ((prompt: string) => boolean) | undefined;
}

const sessionHeroWelcomeState = new Map<string, SessionHeroWelcomeEntry>();
const heroWelcomeListeners = new Set<() => void>();
let heroWelcomeSnapshot: SessionHeroWelcomeEntry = { suppress: false };

function publishHeroWelcomeSnapshot(): void {
  let suppress = false;
  let workspaceWelcomeGuide: boolean | undefined;
  let focusChat: ((prompt: string) => boolean) | undefined;
  for (const entry of sessionHeroWelcomeState.values()) {
    if (entry.suppress) suppress = true;
    if (entry.workspaceWelcomeGuide !== undefined) workspaceWelcomeGuide = entry.workspaceWelcomeGuide;
    if (entry.focusChat !== undefined) focusChat = entry.focusChat;
  }
  if (
    heroWelcomeSnapshot.suppress === suppress
    && heroWelcomeSnapshot.workspaceWelcomeGuide === workspaceWelcomeGuide
    && heroWelcomeSnapshot.focusChat === focusChat
  ) return;
  heroWelcomeSnapshot = { suppress, workspaceWelcomeGuide, focusChat };
  for (const listener of heroWelcomeListeners) listener();
}

function subscribeHeroWelcome(listener: () => void): () => void {
  heroWelcomeListeners.add(listener);
  return () => { heroWelcomeListeners.delete(listener); };
}

function getHeroWelcomeSnapshot(): SessionHeroWelcomeEntry {
  return heroWelcomeSnapshot;
}

function countCreativeWords(text: string): number {
  const cjk = text.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/gu)?.length ?? 0;
  const latin = text.replace(/[\u4E00-\u9FFF\u3400-\u4DBF]/gu, " ").match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/gu)?.length ?? 0;
  return cjk + latin;
}

function normalizeRelativeWorkspacePath(baseFilePath: string | undefined, rawSrc: string): string | undefined {
  const stripped = rawSrc.trim().split(/[?#]/u, 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(stripped);
  } catch {
    decoded = stripped;
  }
  const cleaned = decoded.replaceAll("\\", "/");
  if (cleaned === "" || cleaned.startsWith("/") || /^[a-z][a-z0-9+.-]*:/iu.test(cleaned)) return undefined;
  const baseSegments = baseFilePath === undefined ? [] : baseFilePath.split("/").slice(0, -1);
  const resolved = resolveRelativeSegments([...baseSegments, ...cleaned.split("/")]);
  return resolved === undefined || resolved.length === 0 ? undefined : resolved.join("/");
}

class WorkbenchErrorBoundary extends Component<
  { readonly children: ReactNode; readonly label?: string; readonly onCollapse?: () => void },
  { readonly error?: Error | undefined }
> {
  override state: { readonly error?: Error | undefined } = {};
  static getDerivedStateFromError(error: Error): { readonly error: Error } { return { error }; }
  override render(): ReactNode {
    if (this.state.error === undefined) return this.props.children;
    return <div className="oh-story-error-boundary" role="alert">
      <strong>{this.props.label ?? "创作工作台"}渲染遇到问题</strong>
      <p>{this.state.error.message || "发生了意外的界面错误。"}</p>
      <div>
        <button type="button" onClick={() => { this.setState({ error: undefined }); }}>重新加载视图</button>
        {this.props.onCollapse !== undefined && <button type="button" onClick={() => { this.setState({ error: undefined }); this.props.onCollapse?.(); }}>收起工作台</button>}
      </div>
    </div>;
  }
}

export const name = OH_STORY_PLUGIN_NAME;
export const inject = ["slots", "sessions", "conversation"];

declare module "@deepseek-ai/dsh-client-ui-slots" {
  interface SlotMap {
    "oh-story.workspace": { kind: "single"; scope: "session" };
    "plugins.bundle.config": { kind: "keyed"; scope: "root"; owner: { readonly view: "summary" | "page" } };
  }
}

interface ConfigFormsService {
  get(entryId: string): WelcomeConfigForm;
}

let activeWelcomeGuideController = new WelcomeGuideController();

interface FileBuffer {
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

interface WorkbenchMemory {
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

type Update<T> = T | ((current: T) => T);

function applyUpdate<T>(current: T, update: Update<T>): T {
  return typeof update === "function" ? (update as (value: T) => T)(current) : update;
}

/**
 * DSH 0.1.7 binds session-scoped Store instances to the Session binding's generation and drops
 * them when that generation is released or rebound, which a Session switch is enough to do, and
 * a mounted slot can be handed a fresh instance. The workbench keeps unsaved drafts, production
 * jobs and layout in its Store, and those lived for the page before, so the plugin holds its own
 * page-lifetime copy and restores it into every fresh instance.
 */
const MAX_SESSION_MEMORY = 32;
const workbenchMemoryBySession = new Map<string, WorkbenchMemory>();

function rememberSessionMemory(sessionId: string, memory: WorkbenchMemory): void {
  workbenchMemoryBySession.delete(sessionId);
  workbenchMemoryBySession.set(sessionId, memory);
  while (workbenchMemoryBySession.size > MAX_SESSION_MEMORY) {
    const oldest = workbenchMemoryBySession.keys().next().value;
    if (oldest === undefined) break;
    workbenchMemoryBySession.delete(oldest);
  }
}

const NO_UNDISPATCHED_CALLS: readonly UndispatchedCall[] = [];

function createWorkbenchStore() {
  return defineStore({
    init: (): WorkbenchMemory => ({
      buffers: {},
      workbenchPreference: undefined,
      editorMode: "preview",
      storyPane: "studio",
      storyFilesOpen: false,
      storySidebarCollapsed: false,
      storyView: "overview",
      expanded: {},
      selected: undefined,
      workbench: DEFAULT_WORKBENCH_MODE,
      settledMutation: undefined,
      hydrated: false
    }),
    actions: {
      restore: (draft, memory: WorkbenchMemory | undefined) => {
        if (memory !== undefined) {
          Object.assign(draft, memory);
          // A save in flight belonged to the dropped instance; its completion never lands here.
          draft.buffers = Object.fromEntries(Object.entries(memory.buffers).map(([path, buffer]) => [path, { ...buffer, saving: undefined }]));
        }
        draft.hydrated = true;
      },
      setSettledMutation: (draft, value: string | undefined) => {
        draft.settledMutation = value;
      },
      setBuffers: (draft, update: Update<Record<string, FileBuffer>>) => {
        draft.buffers = applyUpdate(draft.buffers, update);
      },
      setWorkbenchPreference: (draft, update: Update<WorkbenchPreference | undefined>) => {
        draft.workbenchPreference = applyUpdate(draft.workbenchPreference, update);
      },
      setEditorMode: (draft, update: Update<WorkbenchMemory["editorMode"]>) => {
        draft.editorMode = applyUpdate(draft.editorMode, update);
      },
      setStoryPane: (draft, pane: WorkbenchMemory["storyPane"]) => { draft.storyPane = pane; },
      setStoryFilesOpen: (draft, open: boolean) => { draft.storyFilesOpen = open; },
      setStorySidebarCollapsed: (draft, collapsed: boolean) => { draft.storySidebarCollapsed = collapsed; },
      setStoryView: (draft, view: WorkbenchMemory["storyView"]) => { draft.storyView = view; },
      setExpanded: (draft, update: Update<Record<string, boolean>>) => {
        draft.expanded = applyUpdate(draft.expanded, update);
      },
      setSelected: (draft, update: Update<string | undefined>) => {
        draft.selected = applyUpdate(draft.selected, update);
      },
      setWorkbench: (draft, update: Update<WorkbenchMode>) => {
        draft.workbench = applyUpdate(draft.workbench, update);
      },
    }
  });
}

class WorkspaceRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const EDITOR_MODES = ["preview", "source"] as const;
type EditorMode = (typeof EDITOR_MODES)[number];

function groupForPath(path: string): string {
  if (SHORT_STORY_FILES.has(path)) return "短篇";
  if (isPublishRootFile(path)) return "发布资料";
  return path.split("/", 1)[0] ?? "其他";
}

async function json<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.toLocaleLowerCase().includes("application/json");
  if (!response.ok) {
    if (isJson) {
      const parsed = await response.json().catch(() => undefined) as { readonly error?: unknown } | undefined;
      if (typeof parsed?.error === "string" && parsed.error.trim() !== "") {
        throw new WorkspaceRequestError(response.status, parsed.error);
      }
    }
    throw new WorkspaceRequestError(response.status, `请求失败（HTTP ${String(response.status)}）`);
  }
  if (!isJson) {
    throw new WorkspaceRequestError(response.status, `响应不是有效的 JSON（${contentType || "unknown"}）`);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new WorkspaceRequestError(response.status, "无法解析服务端返回的 JSON 数据。");
  }
}

function FileTreeNodes({
  nodes,
  depth,
  expanded,
  selected,
  activityPath,
  dirtyPaths,
  missingPaths,
  onToggle,
  onSelect
}: {
  readonly nodes: readonly FileTreeNode[];
  readonly depth: number;
  readonly expanded: Readonly<Record<string, boolean>>;
  readonly selected: string | undefined;
  readonly activityPath: string | undefined;
  readonly dirtyPaths: ReadonlySet<string>;
  readonly missingPaths: ReadonlySet<string>;
  readonly onToggle: (path: string, open: boolean) => void;
  readonly onSelect: (path: string) => void;
}) {
  return <>{nodes.map((node) => {
    if (node.kind === "file") {
      const isDirty = dirtyPaths.has(node.path);
      const isMissing = missingPaths.has(node.path);
      return <button
        type="button"
        key={node.path}
        style={{ "--oh-story-indent": `${String(depth * 14)}px` } as CSSProperties}
        title={isMissing ? `${node.path}（已从工作区移除 · 本地草稿）` : isDirty ? `${node.path}（未保存）` : node.path}
        aria-label={node.path}
        data-file-path={node.path}
        data-agent-target={node.path === activityPath || undefined}
        data-dirty={isDirty || undefined}
        data-missing={isMissing || undefined}
        aria-current={node.path === selected ? "page" : undefined}
        onClick={() => { onSelect(node.path); }}
      ><span>{node.name}{isMissing ? "（已删除）" : ""}</span>{isDirty && <i className="oh-story-dirty-dot" title="尚未保存" aria-hidden />}</button>;
    }
    const open = selected?.startsWith(`${node.path}/`) === true || expanded[node.path] === true;
    return <details className="oh-story-file-folder" key={node.path} open={open} onToggle={(event) => { onToggle(node.path, event.currentTarget.open); }}>
      <summary style={{ "--oh-story-indent": `${String(depth * 14)}px` } as CSSProperties} title={node.path}>{node.name}<span>{node.fileCount}</span></summary>
      <FileTreeNodes
        nodes={node.children}
        depth={depth + 1}
        expanded={expanded}
        selected={selected}
        activityPath={activityPath}
        dirtyPaths={dirtyPaths}
        missingPaths={missingPaths}
        onToggle={onToggle}
        onSelect={onSelect}
      />
    </details>;
  })}</>;
}

/** How often the workspace is re-listed while the Session runs; see {@link useWorkspace}. */
const LIVE_WORKSPACE_REFRESH_MS = 4_000;

function useWorkspace(sessionId: string, live: boolean): {
  readonly workspace: WorkspacePayload | undefined;
  readonly error: string | undefined;
  readonly loading: boolean;
  readonly reload: () => void;
} {
  const [version, setVersion] = useState(0);
  const [workspace, setWorkspace] = useState<WorkspacePayload>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const listed = useRef<string | undefined>(undefined);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const reload = useCallback(() => {
    setLoading(true);
    setVersion((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    inFlight.current = controller;
    void fetch(endpoint(WORKBENCH_ROUTES.workspace, sessionId), { signal: controller.signal })
      .then((response) => json<WorkspacePayload>(response))
      .then((payload) => {
        // Cleared only on success: a quiet refresh that fails again must not blink the error away.
        setError(undefined);
        // An unchanged listing keeps the same object, so a quiet refresh re-renders nothing.
        const text = JSON.stringify(payload);
        if (text === listed.current) return;
        listed.current = text;
        setWorkspace(payload);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        // An aborted request settles after its successor started; only the owner clears the flag.
        if (inFlight.current === controller) inFlight.current = undefined;
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => { controller.abort(); };
  }, [sessionId, version]);
  // Writes by Role subagents, background jobs and scripts happen outside this Session's own tool
  // calls, so nothing here settles until the whole run ends (a Role can write for ten minutes).
  // While the Session runs, re-list the workspace quietly so new files reach the tree.
  useEffect(() => {
    if (!live) return;
    const timer = globalThis.setInterval(() => {
      if (inFlight.current !== undefined || globalThis.document.visibilityState === "hidden") return;
      setVersion((value) => value + 1);
    }, LIVE_WORKSPACE_REFRESH_MS);
    return () => { globalThis.clearInterval(timer); };
  }, [live]);
  useEffect(() => {
    const onVisibilityChange = (): void => {
      if (globalThis.document.visibilityState === "visible" && inFlight.current === undefined) {
        setVersion((value) => value + 1);
      }
    };
    globalThis.document?.addEventListener("visibilitychange", onVisibilityChange);
    return () => { globalThis.document?.removeEventListener("visibilitychange", onVisibilityChange); };
  }, []);
  return { workspace, error, loading, reload };
}

function CreativeWorkbench({
  sessionId,
  runningCalls,
  partial,
  undispatched,
  settledMutation,
  settledMutationTurn,
  liveTurn,
  sessionRunning,
  focusProductionChat,
  workspace,
  workbench,
  workbenchModes,
  error,
  workspaceLoading,
  reload,
  open,
  compactLayout,
  creativeProject,
  useStore,
  actions
}: {
  readonly sessionId: string;
  readonly runningCalls: readonly RunningToolCall[];
  readonly partial: PartialAssistant | null;
  readonly undispatched: readonly UndispatchedCall[];
  readonly settledMutation: string | undefined;
  /** Turn of {@link settledMutation}; only a write from a Turn this mount saw open is followed. */
  readonly settledMutationTurn: number | undefined;
  /** The Session's last Turn while it is open. */
  readonly liveTurn: number | undefined;
  readonly sessionRunning: boolean;
  readonly workspace: WorkspacePayload | undefined;
  readonly workbench: WorkbenchMode;
  readonly workbenchModes: readonly WorkbenchMode[];
  readonly error: string | undefined;
  readonly workspaceLoading: boolean;
  readonly reload: () => void;
  readonly open: boolean;
  readonly compactLayout: boolean;
  readonly creativeProject: boolean;
} & Pick<WorkbenchSlotProps, "useStore" | "actions" | "focusProductionChat">) {
  const activities = useMemo(
    () => fileMutations(runningCalls, partial, undispatched),
    [partial, runningCalls, undispatched]
  );
  const normalizedActivities = useMemo(() => activities.flatMap((activity) => {
    const path = creativeRelativePath(activity.path, workspace?.cwd);
    return path === undefined ? [] : [{ activity, path }];
  }), [activities, workspace?.cwd]);
  const primaryActivity = normalizedActivities.at(-1);
  const activityPaths = useMemo(() => new Set(normalizedActivities.map((value) => value.path)), [normalizedActivities]);
  const latestActivityPaths = useRef(activityPaths);
  latestActivityPaths.current = activityPaths;
  const settledPath = settledMutation === undefined
    ? undefined
    : creativeRelativePath(settledMutation.slice(settledMutation.indexOf("\0") + 1), workspace?.cwd);
  const activity = primaryActivity?.activity;
  const activityPath = primaryActivity?.path;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const setWorkbench = actions.setWorkbench;
  const storyPane = useStore((memory) => memory.storyPane);
  const storyFilesOpen = useStore((memory) => memory.storyFilesOpen);
  const storySidebarCollapsed = useStore((memory) => memory.storySidebarCollapsed);
  const storyView = useStore((memory) => memory.storyView);
  const setStoryView = actions.setStoryView;
  const selected = useStore((memory) => memory.selected);
  const setSelected = actions.setSelected;
  const buffers = useStore((memory) => memory.buffers);
  const setBuffers = actions.setBuffers;
  const buffersRef = useRef<Record<string, FileBuffer>>({});
  const expanded = useStore((memory) => memory.expanded);
  const setExpanded = actions.setExpanded;
  const [manualChatContext, setManualChatContext] = useState<string>();
  const [contextCopyStatus, setContextCopyStatus] = useState<string>();
  const [missingCopyStatus, setMissingCopyStatus] = useState<string>();
  const [savedPathNotice, setSavedPathNotice] = useState<string>();
  const savedNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [unlockedTracking, setUnlockedTracking] = useState<Readonly<Record<string, boolean>>>({});
  const [, setCreativeLoadAttempt] = useState(0);
  const [fileReadAttempts, setFileReadAttempts] = useState<Readonly<Record<string, number>>>({});
  const [fileReadErrors, setFileReadErrors] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => { setMissingCopyStatus(undefined); }, [selected]);
  useEffect(() => () => { if (savedNoticeTimer.current !== undefined) globalThis.clearTimeout(savedNoticeTimer.current); }, []);
  const retryReadFile = useCallback((path: string): void => {
    setFileReadErrors((current) => {
      if (!(path in current)) return current;
      const next = { ...current };
      delete next[path];
      return next;
    });
    setFileReadAttempts((current) => ({ ...current, [path]: (current[path] ?? 0) + 1 }));
  }, []);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const followWorkbenchTabFocus = useRef(false);
  useLayoutEffect(() => {
    if (!followWorkbenchTabFocus.current) return;
    followWorkbenchTabFocus.current = false;
    // Switching the workbench tab re-mounts the selected tab; keep keyboard focus there.
    const tabs = surfaceRef.current?.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="创作工作台"] [role="tab"][aria-selected="true"]');
    Array.from(tabs ?? []).find((tab) => tab.getClientRects().length > 0)?.focus();
  }, [workbench]);
  const setWorkbenchPreference = actions.setWorkbenchPreference;
  const applyWorkbenchPreference = useCallback((preference: WorkbenchPreference): void => {
    setWorkbenchPreference(preference);
    // Opening the workbench before any creative work exists is a one-off visit: remembering it
    // would decide the layout of the creator's first real project in this workspace. A choice
    // the workspace already remembers stays the creator's to change.
    const storage = workbenchPreferenceStorage();
    if (creativeProject || readWorkbenchPreference(storage, workspace?.cwd) !== undefined) {
      writeWorkbenchPreference(storage, workspace?.cwd, preference);
    }
  }, [creativeProject, setWorkbenchPreference, workspace?.cwd]);
  const compactTabsId = useId();
  const compactStoryId = `${compactTabsId}-story-panel`;
  const compactChatId = `${compactTabsId}-chat-panel`;
  const navRef = useRef<HTMLElement>(null);
  const activityBases = useRef(new Map<string, { readonly path: string; readonly base: string }>());
  const previousSignals = useRef<ReadonlySet<string>>(new Set());
  // The consumed signal lives in the Store so it survives a remount: DSH 0.1.7 reloads a Session's
  // Chat after a switch, and replaying its history must not look like a fresh Agent write.
  const consumedSettledMutation = useStore((memory) => memory.settledMutation);
  // A reloaded Session shows its history as closed Turns; only a Turn seen open is live work.
  const liveTurns = useRef(new Set<number>());
  if (liveTurn !== undefined) liveTurns.current.add(liveTurn);
  const saveLocks = useRef(new Set<string>());
  const buffer = selected === undefined ? undefined : buffers[selected];
  const selectedFile = workspace?.files.find((file) => file.path === selected);
  const selectedDiskVersion = selectedFile?.version;
  const selectedMedia = selectedFile?.kind === "media";
  const selectedInActivity = selected !== undefined && activityPaths.has(selected);
  const selectedReadAttempt = selected === undefined ? 0 : fileReadAttempts[selected] ?? 0;
  const selectedReadError = selected === undefined ? undefined : fileReadErrors[selected];
  const trackingFile = selected !== undefined && isTrackingPath(selected);
  const trackingLocked = trackingFile && unlockedTracking[selected] !== true;
  const dirtyPaths = useMemo(
    () => new Set(Object.entries(buffers).filter(([, value]) => value.source === "human" && value.content !== value.saved).map(([path]) => path)),
    [buffers]
  );
  const missingPaths = useMemo(
    () => new Set(Object.entries(buffers).filter(([, value]) => value.missing === true).map(([path]) => path)),
    [buffers]
  );
  const resolveImageSrc = useCallback((rawSrc: string, basePath?: string): string | undefined => {
    const trimmed = rawSrc.trim();
    if (trimmed === "") return undefined;
    if (/^https?:\/\//iu.test(trimmed)) return trimmed;
    if (trimmed.startsWith("/")) return trimmed;
    const effectiveBase = basePath ?? selected;
    const relativeResolved = normalizeRelativeWorkspacePath(effectiveBase, trimmed);
    const rootResolved = normalizeRelativeWorkspacePath(undefined, trimmed);
    const matched = (relativeResolved === undefined ? undefined : workspace?.files.find((file) => file.path === relativeResolved))
      ?? (rootResolved === undefined ? undefined : workspace?.files.find((file) => file.path === rootResolved));
    if (matched !== undefined) return endpoint(WORKBENCH_ROUTES.media, sessionId, matched.path, matched.version);
    const targetPath = relativeResolved ?? rootResolved;
    return targetPath === undefined ? undefined : endpoint(WORKBENCH_ROUTES.media, sessionId, targetPath);
  }, [selected, sessionId, workspace?.files]);
  const dirty = buffer?.source === "human" && buffer.content !== buffer.saved;
  const saving = buffer?.saving === true;
  const fileError = buffer?.error;
  const conflict = buffer?.conflict;
  const { markdown, structured, previewable } = filePreviewKind(selected);
  const editorMode = useStore((memory) => memory.editorMode);
  const setEditorMode = actions.setEditorMode;
  const modeSelection = useRef(selected);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorPositions = useRef(new Map<string, { readonly scrollTop: number; readonly selectionStart: number; readonly selectionEnd: number }>());
  const editorReady = buffer !== undefined && buffer.missing !== true;
  useEffect(() => { buffersRef.current = buffers; }, [buffers]);

  const rememberEditorPosition = useCallback((): void => {
    const element = textareaRef.current;
    if (element === null || selected === undefined || element.getAttribute("aria-label") !== selected) return;
    editorPositions.current.set(selected, {
      scrollTop: element.scrollTop,
      selectionStart: element.selectionStart,
      selectionEnd: element.selectionEnd
    });
  }, [selected]);

  useLayoutEffect(() => {
    if (editorMode !== "source" || selected === undefined || !editorReady) return;
    const element = textareaRef.current;
    const position = editorPositions.current.get(selected);
    if (element === null || position === undefined) return;
    const end = Math.min(position.selectionEnd, element.value.length);
    element.setSelectionRange(Math.min(position.selectionStart, end), end);
    element.scrollTop = position.scrollTop;
  }, [editorMode, editorReady, selected]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (!Object.values(buffersRef.current).some((value) => value.source === "human" && value.content !== value.saved)) return;
      event.preventDefault();
    };
    globalThis.addEventListener("beforeunload", warn);
    return () => { globalThis.removeEventListener("beforeunload", warn); };
  }, []);

  const expandPath = useCallback((path: string): void => {
    const segments = path.split("/");
    const ancestors = [groupForPath(path)];
    for (let index = 1; index < segments.length - 1; index += 1) ancestors.push(segments.slice(0, index + 1).join("/"));
    setExpanded((current) => {
      const next = { ...current };
      for (const ancestor of ancestors) next[ancestor] = true;
      return next;
    });
  }, []);

  const revealPath = useCallback((path: string): void => {
    const nextWorkbench = workbenchModeForPath(path) ?? DEFAULT_WORKBENCH_MODE;
    if (!workbenchModes.includes(nextWorkbench)) return;
    rememberEditorPosition();
    setWorkbench(nextWorkbench);
    setStoryView("files");
    setSelected(path);
    expandPath(path);
  }, [expandPath, rememberEditorPosition, setStoryView, setWorkbench]);

  const followAgentPath = useCallback((path: string): void => {
    expandPath(path);
    const current = selected === undefined ? undefined : buffersRef.current[selected];
    const preserveUnsavedDraft = path !== selected
      && current?.source === "human"
      && current.content !== current.saved;
    if (preserveUnsavedDraft) return;
    revealPath(path);
  }, [expandPath, revealPath, selected]);

  useEffect(() => {
    if (activityPath !== undefined && activityPath === selected && !selectedMedia) setEditorMode("source");
  }, [activityPath, selected, selectedMedia]);

  useEffect(() => {
    if (modeSelection.current === selected) return;
    modeSelection.current = selected;
    setEditorMode(selected !== undefined && activityPaths.has(selected) ? "source" : selectedMedia || previewable ? "preview" : "source");
  }, [activityPaths, previewable, selected, selectedMedia]);

  useEffect(() => {
    if (workspaceLoading) return;
    if (activityPath !== undefined) return;
    const matchesWorkbench = selected !== undefined
      && ((workspace?.files.some((file) => file.path === selected) ?? false) || buffers[selected] !== undefined)
      && workbenchModeForPath(selected) === workbench;
    if (matchesWorkbench) return;
    setSelected(workspace === undefined ? undefined : preferredWorkbenchFile(workspace?.files ?? [], workbench));
  }, [activityPath, buffers, selected, workbench, workspace, workspaceLoading]);

  useEffect(() => {
    if (workspace === undefined || workspaceLoading) return;
    const paths = new Set(workspace.files.map((file) => file.path));
    setBuffers((current) => {
      let changed = false;
      const next = { ...current };
      for (const [path, value] of Object.entries(current)) {
        if (paths.has(path) || activityPaths.has(path)) continue;
        // A write that just settled is on disk before the workspace reload lists it; keep its
        // preview (and so the selection) until then. A denied write never settles and is pruned.
        if (value.source === "agent" && sessionRunning && path === settledPath) continue;
        if (value.source === "human" && value.content !== value.saved) {
          if (value.missing !== true) {
            next[path] = { ...value, missing: true, error: "文件已从工作区移除。本地草稿仍保留，可复制后放弃草稿。" };
            changed = true;
          }
        } else {
          delete next[path];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [activityPaths, sessionRunning, settledPath, workspace, workspaceLoading]);

  useEffect(() => {
    if (selected === undefined || selectedMedia || selectedDiskVersion === undefined || selectedInActivity) return;
    const controller = new AbortController();
    setFileReadErrors((current) => {
      if (!(selected in current)) return current;
      const next = { ...current };
      delete next[selected];
      return next;
    });
    setBuffers((current) => {
      const existing = current[selected];
      return existing === undefined ? current : { ...current, [selected]: { ...existing, error: undefined } };
    });
    void fetch(endpoint(WORKBENCH_ROUTES.file, sessionId, selected), { signal: controller.signal })
      .then((response) => json<WorkspaceFilePayload>(response))
      .then((file) => {
        setFileReadErrors((current) => {
          if (!(file.path in current)) return current;
          const next = { ...current };
          delete next[file.path];
          return next;
        });
        setBuffers((current) => {
          const existing = current[file.path];
          if (existing?.source === "human" && existing.content !== existing.saved) {
            if (existing.version === file.version) {
              return { ...current, [file.path]: { ...existing, missing: false, error: undefined, conflict: undefined } };
            }
            return {
              ...current,
              [file.path]: {
                ...existing,
                missing: false,
                error: undefined,
                conflict: {
                  message: `${file.path} 已在磁盘上更新；你的本地草稿没有被覆盖。`,
                  theirs: file.content,
                  theirsVersion: file.version
                }
              }
            };
          }
          return {
            ...current,
            [file.path]: { content: file.content, saved: file.content, source: "disk", version: file.version }
          };
        });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const message = reason instanceof Error ? reason.message : String(reason);
        setFileReadErrors((current) => ({ ...current, [selected]: message }));
        setBuffers((current) => {
          const existing = current[selected];
          return existing === undefined ? current : {
            ...current,
            [selected]: { ...existing, error: message }
          };
        });
      });
    return () => { controller.abort(); };
  }, [selected, selectedDiskVersion, selectedInActivity, selectedMedia, selectedReadAttempt, sessionId, setBuffers]);

  useEffect(() => {
    if (normalizedActivities.length === 0) return;
    for (const { path } of normalizedActivities) expandPath(path);
    if (activityPath !== undefined) followAgentPath(activityPath);
    setBuffers((current) => {
      let next = current;
      for (const { activity: currentActivity, path } of normalizedActivities) {
        const existing = next[path];
        if (existing?.source === "human" && existing.content !== existing.saved) {
          next = {
            ...next,
            [path]: {
              ...existing,
              conflict: { message: `${path} 正由 Agent 修改；你的本地草稿已锁定，不会被覆盖。` }
            }
          };
          continue;
        }
        let basis = activityBases.current.get(currentActivity.callId);
        if (basis === undefined || basis.path !== path) {
          basis = { path, base: existing?.content ?? "" };
          activityBases.current.set(currentActivity.callId, basis);
        }
        const preview = previewMutation(currentActivity, basis.base);
        if (preview === undefined || (existing?.source === "agent" && existing.content === preview)) continue;
        next = {
          ...next,
          [path]: {
            content: preview,
            saved: existing?.saved ?? "",
            source: "agent",
            version: existing?.version ?? ""
          }
        };
      }
      return next;
    });
  }, [activityPath, expandPath, followAgentPath, normalizedActivities]);

  useEffect(() => {
    const signals = new Set(mutatingCallIds(runningCalls));
    for (const { activity: currentActivity } of normalizedActivities) signals.add(currentActivity.callId.split(":", 1)[0] ?? currentActivity.callId);
    const settled = [...previousSignals.current].some((callId) => !signals.has(callId));
    for (const callId of activityBases.current.keys()) {
      if (!signals.has(callId.split(":", 1)[0] ?? callId)) activityBases.current.delete(callId);
    }
    previousSignals.current = signals;
    if (!settled) return;
    reload();
  }, [normalizedActivities, reload, runningCalls]);

  useEffect(() => {
    if (settledMutation === undefined || settledMutation === consumedSettledMutation) return;
    // History replayed after a reload or a Session switch is not a fresh Agent write.
    if (settledMutationTurn === undefined || !liveTurns.current.has(settledMutationTurn)) {
      actions.setSettledMutation(settledMutation);
      return;
    }
    // The signal carries an absolute path, so creativeRelativePath cannot resolve it until the
    // workspace (and its cwd) has loaded. Consuming the signal first would burn it: the effect
    // re-runs when cwd arrives, but the guard above then short-circuits and the agent's file is
    // never selected. Wait for cwd instead of dropping the follow.
    if (workspace?.cwd === undefined) return;
    actions.setSettledMutation(settledMutation);
    const path = creativeRelativePath(settledMutation.slice(settledMutation.indexOf("\0") + 1), workspace.cwd);
    if (path !== undefined) followAgentPath(path);
    reload();
  }, [actions, consumedSettledMutation, followAgentPath, reload, settledMutation, settledMutationTurn, workspace?.cwd]);

  useEffect(() => {
    if (selected === undefined) return;
    for (const button of navRef.current?.querySelectorAll<HTMLButtonElement>("button[data-file-path]") ?? []) {
      if (button.dataset.filePath === selected) {
        button.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  }, [selected]);

  useEffect(() => {
    if (!open || normalizedActivities.length > 0 || workspace === undefined) return;
    const sessionSurface = surfaceRef.current?.parentElement;
    if (sessionSurface === undefined || sessionSurface === null) return;
    const knownPaths = new Set(workspace.files.map((file) => file.path));
    const followOfficialFileLink = (event: MouseEvent): void => {
      const origin = event.target;
      if (!(origin instanceof Element)) return;
      const control = origin.closest<HTMLElement>("button, a");
      if (control === null || control.closest(".oh-story-split-surface") !== null) return;
      const candidates = [control.title, control.getAttribute("aria-label"), control.textContent];
      for (const candidate of candidates) {
        const path = creativeRelativePath(candidate?.trim().replace(/^(?:Open|打开)\s+/u, ""), workspace.cwd);
        if (path === undefined || !knownPaths.has(path)) continue;
        event.preventDefault();
        event.stopPropagation();
        revealPath(path);
        break;
      }
    };
    sessionSurface.addEventListener("click", followOfficialFileLink, true);
    return () => { sessionSurface.removeEventListener("click", followOfficialFileLink, true); };
  }, [actions, normalizedActivities.length, open, revealPath, workspace]);

  useEffect(() => {
    const surface = surfaceRef.current;
    const sessionSurface = surface?.parentElement;
    const chat = Array.from(sessionSurface?.children ?? []).find((child) => child !== surface && child instanceof HTMLElement);
    if (!(chat instanceof HTMLElement)) return;
    const previous = {
      id: chat.id,
      role: chat.getAttribute("role"),
      labelledBy: chat.getAttribute("aria-labelledby")
    };
    chat.id = compactChatId;
    chat.setAttribute("role", "tabpanel");
    chat.setAttribute("aria-labelledby", `${compactTabsId}-chat-tab`);
    return () => {
      chat.id = previous.id;
      if (previous.role === null) chat.removeAttribute("role");
      else chat.setAttribute("role", previous.role);
      if (previous.labelledBy === null) chat.removeAttribute("aria-labelledby");
      else chat.setAttribute("aria-labelledby", previous.labelledBy);
    };
  }, [compactChatId, compactTabsId, workbench]);

  const savePath = useCallback(async (path: string) => {
    if (saveLocks.current.has(path)) return;
    const submitted = buffersRef.current[path];
    if (submitted === undefined || submitted.missing === true || submitted.content === submitted.saved) return;
    saveLocks.current.add(path);
    setBuffers((current) => {
      const existing = current[path];
      return existing === undefined ? current : { ...current, [path]: { ...existing, saving: true, error: undefined } };
    });
    try {
      const file = await json<WorkspaceFilePayload>(await fetch(endpoint(WORKBENCH_ROUTES.file, sessionId, path), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: submitted.content, baseVersion: submitted.version })
      }));
      setBuffers((current) => {
        const latest = current[path];
        if (latest === undefined) return current;
        const unchanged = latest.content === submitted.content;
        return {
          ...current,
          [path]: {
            content: unchanged ? file.content : latest.content,
            saved: file.content,
            source: unchanged ? "disk" : "human",
            version: file.version,
            saving: false
          }
        };
      });
      if (savedNoticeTimer.current !== undefined) globalThis.clearTimeout(savedNoticeTimer.current);
      setSavedPathNotice(path);
      savedNoticeTimer.current = globalThis.setTimeout(() => {
        setSavedPathNotice((current) => current === path ? undefined : current);
      }, 1800);
      reload();
    } catch (reason) {
      if (reason instanceof WorkspaceRequestError && reason.status === 412) {
        try {
          const theirs = await json<WorkspaceFilePayload>(await fetch(endpoint(WORKBENCH_ROUTES.file, sessionId, path)));
          setBuffers((current) => {
            const latest = current[path];
            if (latest === undefined) return current;
            return {
              ...current,
              [path]: {
                ...latest,
                saving: false,
                conflict: {
                  message: `${path} 已在磁盘上更新；请选择保留哪一版。`,
                  theirs: theirs.content,
                  theirsVersion: theirs.version
                }
              }
            };
          });
        } catch (refreshError) {
          setBuffers((current) => {
            const existing = current[path];
            return existing === undefined ? current : {
              ...current,
              [path]: { ...existing, saving: false, error: refreshError instanceof Error ? refreshError.message : String(refreshError) }
            };
          });
        }
      } else {
        setBuffers((current) => {
          const existing = current[path];
          return existing === undefined ? current : {
            ...current,
            [path]: { ...existing, saving: false, error: reason instanceof Error ? reason.message : String(reason) }
          };
        });
      }
    } finally {
      saveLocks.current.delete(path);
    }
  }, [reload, sessionId]);

  useEffect(() => {
    if (!open) return;
    const saveShortcut = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "s") return;
      if (event.target instanceof Element && event.target.closest("[data-composer-seat]") !== null) return;
      if (selected === undefined) return;
      const activeBuffer = buffersRef.current[selected];
      if (activeBuffer === undefined || activeBuffer.missing === true || activeBuffer.content === activeBuffer.saved) return;
      event.preventDefault();
      void savePath(selected);
    };
    globalThis.addEventListener("keydown", saveShortcut);
    return () => { globalThis.removeEventListener("keydown", saveShortcut); };
  }, [editorMode, open, savePath, selected, workbench]);

  const groups = useMemo(() => {
    const value = new Map<string, WorkspaceFile[]>();
    const all = [...(workspace?.files ?? [])].filter((file) => workbenchModeForPath(file.path) === workbench);
    const seen = new Set(all.map((file) => file.path));
    if (activityPath !== undefined && workbenchModeForPath(activityPath) === workbench && !seen.has(activityPath)) {
      all.push({ path: activityPath, bytes: 0, version: "", kind: "text" });
      seen.add(activityPath);
    }
    for (const [path, entry] of Object.entries(buffers)) {
      if (entry.missing === true && workbenchModeForPath(path) === workbench && !seen.has(path)) {
        all.push({ path, bytes: entry.content.length, version: entry.version, kind: "text" });
        seen.add(path);
      }
    }
    all.sort((left, right) => left.path.localeCompare(right.path, "zh-Hans-CN"));
    for (const file of all) {
      const directory = groupForPath(file.path);
      const files = value.get(directory) ?? [];
      files.push(file);
      value.set(directory, files);
    }
    return [...value.entries()].sort(([left], [right]) => (
      storyGroupRank(left) - storyGroupRank(right) || left.localeCompare(right, "zh-Hans-CN")
    ));
  }, [activityPath, buffers, workbench, workspace]);

  useEffect(() => {
    if (!compactLayout || workbench !== "story" || !storyFilesOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      actions.setStoryFilesOpen(false);
      globalThis.requestAnimationFrame(() => {
        surfaceRef.current?.querySelector<HTMLButtonElement>(".oh-story-files-toggle")?.focus();
      });
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".oh-story-tree") !== null || target.closest(".oh-story-files-toggle") !== null) return;
      actions.setStoryFilesOpen(false);
    };
    globalThis.addEventListener("keydown", onKeyDown);
    globalThis.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      globalThis.removeEventListener("keydown", onKeyDown);
      globalThis.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [actions, compactLayout, storyFilesOpen, workbench]);

  const selectWorkbench = (next: WorkbenchMode): void => {
    if (!workbenchModes.includes(next)) return;
    const focused = surfaceRef.current?.ownerDocument.activeElement;
    followWorkbenchTabFocus.current = focused?.closest('[role="tablist"][aria-label="创作工作台"]') !== null && focused?.closest('[role="tablist"][aria-label="创作工作台"]') !== undefined;
    setWorkbench(next);
    const target = workspace === undefined ? undefined : preferredWorkbenchFile(workspace.files, next);
    if (target === undefined) setSelected(undefined);
    else revealPath(target);
  };
  const changeWorkbenchModes = (modes: readonly WorkbenchMode[]): void => {
    workbenchModesStore.set(workspace?.cwd, modes);
    const next = resolveVisibleWorkbench(workbench, modes);
    if (next !== workbench) selectWorkbench(next);
  };
  const closeWorkbenchSettings = (): void => {
    setSettingsOpen(false);
    globalThis.requestAnimationFrame(() => {
      const buttons = surfaceRef.current?.querySelectorAll<HTMLButtonElement>(".oh-workbench-settings-toggle");
      Array.from(buttons ?? []).find((button) => button.getClientRects().length > 0)?.focus();
    });
  };
  const selectEditorMode = (next: WorkbenchMemory["editorMode"]): void => {
    if (next === "preview") rememberEditorPosition();
    setEditorMode(next);
  };
  const focusContextInChat = (prompt?: string): void => {
    globalThis.setTimeout(() => {
      const applied = focusProductionChat(prompt);
      if (prompt !== undefined) { setManualChatContext(applied ? undefined : prompt); setContextCopyStatus(undefined); }
    }, 0);
  };
  const openStoryDocument = (path: string): void => {
    if (workbenchModeForPath(path) === "story") actions.setStoryFilesOpen(false);
    revealPath(path);
  };
  const continueStoryInChat = (prompt: string): void => {
    actions.setStoryPane("chat");
    focusContextInChat(prompt);
  };
  const resolveConflict = (keepLocal: boolean): void => {
    if (selected === undefined || conflict?.theirs === undefined || conflict.theirsVersion === undefined) return;
    const theirs = conflict.theirs;
    const theirsVersion = conflict.theirsVersion;
    setBuffers((current) => {
      const existing = current[selected];
      if (existing === undefined) return current;
      return {
        ...current,
        [selected]: keepLocal
          ? { ...existing, saved: theirs, version: theirsVersion, source: "human", conflict: undefined }
          : { content: theirs, saved: theirs, source: "disk", version: theirsVersion }
      };
    });
  };
  const refreshCreative = (): void => {
    setCreativeLoadAttempt((current) => current + 1);
    if (selected !== undefined) retryReadFile(selected);
    reload();
  };

  // Story flow overview: workspace-derived state plus per-workspace UI presets.
  const [flowSettings, setFlowSettings] = useState<FlowSettings>(DEFAULT_FLOW_SETTINGS);
  const [flowChecks, setFlowChecks] = useState<FlowChecks>(EMPTY_FLOW_CHECKS);
  const [trackingText, setTrackingText] = useState<string>();
  useEffect(() => {
    const storage = workbenchPreferenceStorage();
    setFlowSettings(readFlowSettings(storage, workspace?.cwd));
    setFlowChecks(readFlowChecks(storage, workspace?.cwd));
  }, [workspace?.cwd]);
  const updateFlowSettings = useCallback((next: FlowSettings): void => {
    setFlowSettings(next);
    writeFlowSettings(workbenchPreferenceStorage(), workspace?.cwd, next);
  }, [workspace?.cwd]);
  const updateFlowChecks = useCallback((next: FlowChecks): void => {
    setFlowChecks(next);
    writeFlowChecks(workbenchPreferenceStorage(), workspace?.cwd, next);
  }, [workspace?.cwd]);
  const flowBookRoot = useMemo(() => activeBookRoot(workspace?.files ?? [], selected), [selected, workspace?.files]);
  const progress = useMemo(() => progressSource(workspace?.files ?? [], flowBookRoot), [flowBookRoot, workspace?.files]);
  const trackingPath = progress?.path;
  const trackingVersion = workspace?.files.find((file) => file.path === trackingPath)?.version;
  useEffect(() => {
    setTrackingText(undefined);
    if (trackingPath === undefined) return;
    const controller = new AbortController();
    void fetch(endpoint(WORKBENCH_ROUTES.file, sessionId, trackingPath), { signal: controller.signal })
      .then((response) => json<WorkspaceFilePayload>(response))
      .then((file) => { setTrackingText(file.content); })
      .catch(() => { /* The overview still shows file-derived progress without Tracking. */ });
    return () => { controller.abort(); };
  }, [sessionId, trackingPath, trackingVersion]);
  const tracking = useMemo(() => trackingText === undefined ? undefined : progress?.parse(trackingText), [progress, trackingText]);
  const flowState = useMemo(() => deriveFlowProjectState({
    files: workspace?.files ?? [],
    bookRoot: flowBookRoot,
    tracking,
    checks: flowChecks
  }), [flowBookRoot, flowChecks, tracking, workspace?.files]);
  const shortStoryFlow = useMemo(() => isShortStoryBook(workspace?.files ?? [], flowBookRoot), [flowBookRoot, workspace?.files]);
  const runFlowStep = (step: FlowStep): void => {
    const prompt = promptForAction(step.action);
    if (prompt !== undefined) continueStoryInChat(prompt);
  };
  const changeFlowPreset = (id: FlowPresetId): void => { updateFlowSettings(withPreset(flowSettings, id)); };
  const toggleFlowStep = (stepId: string, enabled: boolean): void => { updateFlowSettings(withStepEnabled(flowSettings, stepId, enabled)); };
  const toggleFlowCheck = (stepId: string, chapter?: number): void => {
    updateFlowChecks(chapter === undefined ? toggleStepCheck(flowChecks, stepId) : toggleChapterCheck(flowChecks, stepId, chapter));
  };
  const flowTrackingError = trackingText !== undefined && tracking === undefined
    ? "狀態追蹤檔案無法解析；章節進度按 0 計算。"
    : undefined;

  const selectedLabel = selected ?? `在当前工作区中选择${workbenchLabel(workbench)}文件`;
  const selectedBasename = selected?.split("/").at(-1) ?? selectedLabel;
  const selectedDirname = selected !== undefined && selected.includes("/") ? selected.slice(0, selected.lastIndexOf("/") + 1) : undefined;
  const selectedGroup = selected === undefined ? undefined : groupForPath(selected);
  const storyWordCount = workbench === "story" && markdown && editorReady ? countCreativeWords(buffer.content) : undefined;
  const chapterNav = useMemo(
    () => workbench === "story" ? adjacentStoryChapters(workspace?.files ?? [], selected) : {},
    [selected, workbench, workspace?.files]
  );
  const hasChapterNav = workbench === "story" && (chapterNav.prev !== undefined || chapterNav.next !== undefined);
  const justSavedSelected = !dirty && !saving && savedPathNotice !== undefined && savedPathNotice === selected;
  const toggleGroup = (key: string, open: boolean): void => {
    setExpanded((current) => ({ ...current, [key]: open }));
  };

  if (!open) {
    // Without creative work there is nothing to reveal, so the plugin leaves the
    // official conversation exactly as DSH renders it. A failed workspace request
    // still offers the way in, because that error is only readable inside the workbench.
    if (!creativeProject && error === undefined) {
      return null;
    }
    return <div ref={surfaceRef} className="oh-story-split-surface" data-open="false">
      <OnceWorkbenchStylesheet />
      <button className="oh-story-launcher" type="button" title={error ?? "打开创作工作台"} aria-label="打开创作工作台" onClick={() => { applyWorkbenchPreference("open"); }}>
        <span aria-hidden>✦</span><b>创作工作台</b>
      </button>
    </div>;
  }

  const compactPane = storyPane;
  const selectCompactPane = (pane: StoryPane): void => {
    actions.setStoryPane(pane);
    if (pane === "chat") actions.setStoryFilesOpen(false);
  };

  return <div ref={surfaceRef} className="oh-story-split-surface" data-open="true" data-workbench={workbench} data-story-files={storyFilesOpen ? "open" : "closed"}>
    <OnceWorkbenchStylesheet />
    {settingsOpen && <WorkbenchSettingsPanel modes={workbenchModes} onChange={changeWorkbenchModes} onClose={closeWorkbenchSettings} />}
    {manualChatContext !== undefined && <aside className="oh-story-context-fallback" aria-live="polite" aria-label="带到 Chat 的讨论内容">
      <header><strong>讨论内容已保留</strong><button type="button" aria-label="关闭讨论内容" onClick={() => { setManualChatContext(undefined); }}>×</button></header>
      <p>讨论内容未自动填入 Chat，已有输入保持原样。你可以在这里查看或复制选中内容。</p>
      <button type="button" onClick={() => { void navigator.clipboard.writeText(manualChatContext).then(() => { setContextCopyStatus("已复制，可贴入 Chat 继续讨论。"); }).catch(() => { setContextCopyStatus("复制暂不可用，可展开选中内容手动复制。"); }); }}>复制讨论内容</button>
      {contextCopyStatus !== undefined && <p role="status">{contextCopyStatus}</p>}
      <details><summary>查看选中内容</summary><pre>{manualChatContext}</pre></details>
    </aside>}
    <div className="oh-story-mobile-switcher" role="tablist" aria-label="窄屏小说工作台">
      {STORY_PANES.map((pane) => <button
        type="button"
        role="tab"
        key={pane}
        id={`${compactTabsId}-${pane}-tab`}
        aria-controls={pane === "chat" ? compactChatId : compactStoryId}
        aria-selected={compactPane === pane}
        tabIndex={compactPane === pane ? 0 : -1}
        onKeyDown={(event) => { handleTabKey(event, STORY_PANES, compactPane, selectCompactPane); }}
        onClick={() => { selectCompactPane(pane); }}
      >{pane === "studio" ? "文稿" : "对话"}</button>)}
    </div>
    <aside className="oh-story-tree" aria-hidden={workbench === "story" && (compactLayout ? !storyFilesOpen : storySidebarCollapsed) || undefined}>
      <div className="oh-story-brand">
        <span className="oh-story-brand-cluster"><strong>✦ <span>Oh Story</span></strong><span className="oh-story-kind">小说</span></span>
        <span className="oh-story-brand-actions">
          <button type="button" onClick={refreshCreative} title="刷新" aria-label="刷新项目文件">↻</button>
          <button type="button" onClick={() => { applyWorkbenchPreference("closed"); }} title="收起创作工作台" aria-label="收起创作工作台">×</button>
        </span>
      </div>
      {workspace !== undefined && <div className="oh-story-workbench-nav"><WorkbenchModeTabs className="oh-story-mode-tabs" current={workbench} modes={workbenchModes} onSelect={selectWorkbench} /><WorkbenchSettingsButton onClick={() => { setSettingsOpen(true); }} /></div>}
      <button type="button" className="oh-story-overview-link" aria-current={storyView === "overview" ? "page" : undefined} onClick={() => { setStoryView("overview"); }}>
        <span aria-hidden>▤</span> 總覽
      </button>
      {error !== undefined && <div className="oh-story-error" role="alert"><span>{error}</span><button type="button" onClick={refreshCreative}>重试</button></div>}
      {workspace?.metadataErrors.map((message) => <div className="oh-story-warning" key={message}>{message}</div>)}
      <nav ref={navRef} aria-label="小说项目文件">
        {groups.map(([directory, files]) => {
          const groupOpen = selectedGroup === directory || expanded[directory] === true;
          return <details className="oh-story-file-group" key={directory} open={groupOpen} onToggle={(event) => { toggleGroup(directory, event.currentTarget.open); }}>
            <summary>{directory}<span>{files.length}</span></summary>
            <FileTreeNodes
              nodes={buildFileTree(files, directory)}
              depth={1}
              expanded={expanded}
              selected={selected}
              activityPath={activityPath}
              dirtyPaths={dirtyPaths}
              missingPaths={missingPaths}
              onToggle={toggleGroup}
              onSelect={openStoryDocument}
            />
          </details>;
        })}
      </nav>
    </aside>
    <main
      id={compactStoryId}
      role={compactLayout ? "tabpanel" : undefined}
      aria-labelledby={compactLayout ? `${compactTabsId}-studio-tab` : undefined}
      className="oh-story-editor"
    >
      <div className="oh-story-compact-bar">
        <WorkbenchModeTabs className="oh-story-mode-tabs" current={workbench} modes={workbenchModes} onSelect={selectWorkbench} />
        <WorkbenchSettingsButton onClick={() => { setSettingsOpen(true); }} />
        <button type="button" className="oh-story-files-toggle" aria-label={storyFilesOpen ? "收起小说目录" : "展开小说目录"} aria-expanded={storyFilesOpen} onClick={() => { actions.setStoryFilesOpen(!storyFilesOpen); }}>目录</button>
      </div>
      <header>
        <button
          type="button"
          className="oh-story-sidebar-toggle"
          title={storySidebarCollapsed ? "展开文件目录" : "收起文件目录"}
          aria-label={storySidebarCollapsed ? "展开文件目录" : "收起文件目录"}
          aria-expanded={!storySidebarCollapsed}
          onClick={() => { actions.setStorySidebarCollapsed(!storySidebarCollapsed); }}
        >{storySidebarCollapsed ? "☰" : "◧"}</button>
        {storySidebarCollapsed && !compactLayout && <div className="oh-story-collapsed-nav">
          <WorkbenchModeTabs className="oh-story-mode-tabs" current={workbench} modes={workbenchModes} onSelect={selectWorkbench} />
          <WorkbenchSettingsButton onClick={() => { setSettingsOpen(true); }} />
          <button type="button" onClick={refreshCreative} title="刷新" aria-label="刷新项目文件">↻</button>
          <button type="button" onClick={() => { applyWorkbenchPreference("closed"); }} title="收起创作工作台" aria-label="收起创作工作台">×</button>
        </div>}
        {storyView === "overview"
          ? <span className="oh-story-editor-path"><b className="oh-story-editor-filename">工作台總覽</b></span>
          : <span className="oh-story-editor-path" title={selected}>
              <span>{selectedDirname !== undefined && <em className="oh-story-editor-breadcrumb">{selectedDirname}</em>}<b className="oh-story-editor-filename">{selectedBasename}</b></span>
              <strong>{selectedBasename}</strong>
            </span>}
        {storyView === "files" && <div className="oh-story-editor-actions">
          {hasChapterNav && <div className="oh-story-chapter-steps" role="group" aria-label="快捷切换章节">
            <button type="button" className="oh-story-chapter-step" disabled={chapterNav.prev === undefined} title={chapterNav.prev === undefined ? "已是第一章" : `上一章：${chapterNav.prev}`} onClick={() => { if (chapterNav.prev !== undefined) revealPath(chapterNav.prev); }}>← 上一章</button>
            <button type="button" className="oh-story-chapter-step" disabled={chapterNav.next === undefined} title={chapterNav.next === undefined ? "已是最新章" : `下一章：${chapterNav.next}`} onClick={() => { if (chapterNav.next !== undefined) revealPath(chapterNav.next); }}>下一章 →</button>
          </div>}
          {storyWordCount !== undefined && <span className="oh-story-word-count" aria-label={`正文 ${String(storyWordCount)} 字`}>{storyWordCount.toLocaleString("zh-Hans-CN")} 字</span>}
          {justSavedSelected && <span className="oh-story-saved-pill" role="status">✓ 已保存</span>}
          {previewable && !selectedMedia && buffer?.missing !== true && <div className="oh-story-editor-tabs" role="tablist" aria-label={markdown ? "Markdown 查看方式" : "JSONL 查看方式"}>
            {EDITOR_MODES.map((mode) => <button
              type="button"
              role="tab"
              key={mode}
              tabIndex={editorMode === mode ? 0 : -1}
              aria-selected={editorMode === mode}
              onKeyDown={(event) => { handleTabKey(event, EDITOR_MODES, editorMode, selectEditorMode); }}
              onClick={() => { selectEditorMode(mode); }}
            >{mode === "preview" ? "预览" : "源码"}</button>)}
          </div>}
          {(dirty || saving) && selected !== undefined && buffer?.missing !== true && <button className="oh-story-save" data-dirty={dirty || undefined} title="保存（⌘S / Ctrl+S）" type="button" disabled={saving} onClick={() => { void savePath(selected); }}>
            {saving ? "保存中…" : "保存"}
          </button>}
        </div>}
      </header>
      {(compactLayout ? !storyFilesOpen : storySidebarCollapsed) && error !== undefined && <div className="oh-story-error" role="alert"><span>{error}</span><button type="button" onClick={refreshCreative}>重试</button></div>}
      {(compactLayout ? !storyFilesOpen : storySidebarCollapsed) && workspace?.metadataErrors.map((message) => <div className="oh-story-warning" key={message} role="status">{message}</div>)}
      {workspace?.truncated === true && <div className="oh-story-warning oh-story-truncated-banner" role="status">工作区文件数已达上限，部分文件未列出；请清理临时目录或刷新。</div>}
      {activity !== undefined && activityPath !== undefined && activityPath === selected && <div className="oh-story-stream" data-stage={activity.stage} role="status" aria-live="polite">● {activity.stage === "running" ? `Agent 正在更新${fileActivityLabel(activityPath) ?? "文件"}` : `Agent 正在生成${fileActivityLabel(activityPath) ?? "文件"}`}</div>}
      {conflict !== undefined && <div className="oh-story-conflict" role="alert">
        <span>{conflict.message}</span>
        {conflict.theirs !== undefined && conflict.theirsVersion !== undefined && selected !== undefined && <div>
          <ConfirmButton label="载入磁盘版本" confirmLabel="确认覆盖本地草稿" onConfirm={() => { resolveConflict(false); }} />
          <button type="button" onClick={() => { resolveConflict(true); }}>保留本地草稿</button>
        </div>}
      </div>}
      {fileError !== undefined && buffer?.missing !== true && <div className="oh-story-error">{fileError}</div>}
      {trackingFile && editorMode === "source" && editorReady && selected !== undefined && <div className="oh-story-warning oh-story-tracking-guard" role="note">
        <span>追踪文件由脚本维护，直接手改可能导致状态漂移；通常只需浏览。</span>
        <button type="button" onClick={() => { setUnlockedTracking((current) => ({ ...current, [selected]: !current[selected] })); }}>{trackingLocked ? "仍然解锁编辑" : "恢复只读"}</button>
      </div>}
      {storyView === "overview"
        ? <StoryOverview
            bookTitle={flowBookRoot === "" ? (workspace?.cwd.split("/").at(-1) ?? "本书") : flowBookRoot}
            volumeLabel={tracking?.volumeLabel}
            state={flowState}
            settings={flowSettings}
            checks={flowChecks}
            trackingError={flowTrackingError}
            shortStory={shortStoryFlow}
            onPresetChange={changeFlowPreset}
            onStepToggle={toggleFlowStep}
            onManualToggle={toggleFlowCheck}
            onRunStep={runFlowStep}
          />
        : selected === undefined
        ? <div className="oh-story-empty">
            <p>当前工作区还没有小说文件。可在 Chat 中运行 <code>/story</code>，或直接选一个起点开始。</p>
            <div className="oh-story-empty-actions">
              <button type="button" onClick={() => { continueStoryInChat("我想开一本长篇网文，请先和我讨论题材、核心卖点和开书方向。"); }}>写长篇</button>
              <button type="button" onClick={() => { continueStoryInChat("我想写一篇短篇故事，请先和我讨论核心反转和情绪线。"); }}>写短篇</button>
              <button type="button" onClick={() => { continueStoryInChat("我想拆解一本小说，请告诉我怎么提供原文并开始拆书。"); }}>拆书</button>
            </div>
          </div>
        : selectedMedia && selectedFile !== undefined
          ? <div className="oh-story-media-document">{selectedFile.mimeType?.startsWith("image/") === true
              ? <img src={endpoint(WORKBENCH_ROUTES.media, sessionId, selectedFile.path, selectedFile.version)} alt={selectedFile.path} />
              : selectedFile.mimeType?.startsWith("audio/") === true
                ? <audio src={endpoint(WORKBENCH_ROUTES.media, sessionId, selectedFile.path, selectedFile.version)} controls />
                : <video src={endpoint(WORKBENCH_ROUTES.media, sessionId, selectedFile.path, selectedFile.version)} controls preload="metadata" />}</div>
        : buffer === undefined
          ? selectedReadError !== undefined
            ? <div className="oh-story-empty" role="alert"><p>暂时无法读取 {selected}：{selectedReadError}</p><button type="button" onClick={() => { retryReadFile(selected); }}>重新读取</button></div>
            : <div className="oh-story-empty oh-loading-state" role="status">正在加载 {selected}…</div>
        : buffer.missing === true
          ? <div className="oh-story-missing-draft-panel">
              <div className="oh-story-warning" role="alert">
                <span>文件已从工作区移除，本地草稿仍保留。请先复制需要的内容，再放弃草稿。</span>
                <div className="oh-story-missing-draft-actions">
                  <button type="button" onClick={() => {
                    void navigator.clipboard.writeText(buffer.content)
                      .then(() => { setMissingCopyStatus("已复制本地草稿。"); })
                      .catch(() => { setMissingCopyStatus("复制暂不可用，请在下方文本框全选复制。"); });
                  }}>复制草稿</button>
                  <ConfirmButton
                    label="放弃本地草稿"
                    confirmLabel="确认放弃"
                    onConfirm={() => {
                      setMissingCopyStatus(undefined);
                      setBuffers((current) => {
                        const next = { ...current };
                        delete next[selected];
                        return next;
                      });
                      setSelected(workspace === undefined ? undefined : preferredWorkbenchFile(workspace.files, workbench));
                    }}
                  />
                </div>
                {missingCopyStatus !== undefined && <p role="status">{missingCopyStatus}</p>}
              </div>
              <textarea className="oh-story-missing-draft" aria-label={`${selected} 本地草稿`} value={buffer.content} readOnly />
            </div>
        : previewable && editorMode === "preview"
          ? markdown
            ? <>
                <MarkdownPreview content={buffer.content} label={selected} resolveImageSrc={resolveImageSrc} />
                {hasChapterNav && <nav className="oh-story-chapter-nav" aria-label="章节切换">
                  <button type="button" disabled={chapterNav.prev === undefined} onClick={() => { if (chapterNav.prev !== undefined) revealPath(chapterNav.prev); }}>← 上一章</button>
                  {chapterNav.index !== undefined && chapterNav.total !== undefined && <span>第 {chapterNav.index + 1} / {chapterNav.total} 章</span>}
                  <button type="button" disabled={chapterNav.next === undefined} onClick={() => { if (chapterNav.next !== undefined) revealPath(chapterNav.next); }}>下一章 →</button>
                </nav>}
              </>
            : <JsonlPreview content={buffer.content} label={selected} />
          : <textarea
            ref={textareaRef}
            value={buffer.content}
            readOnly={trackingLocked}
            data-format={structured ? "structured" : "prose"}
            onBlur={rememberEditorPosition}
            onScroll={rememberEditorPosition}
            onSelect={rememberEditorPosition}
            onChange={(event) => {
              if (trackingLocked) return;
              const content = event.target.value;
              setBuffers((current) => ({
                ...current,
                [selected]: {
                  content,
                  saved: current[selected]?.saved ?? "",
                  source: "human",
                  version: current[selected]?.version ?? "",
                  conflict: current[selected]?.conflict,
                  saving: current[selected]?.saving
                }
              }));
            }}
            spellCheck={!structured}
            aria-label={selected}
          />}
    </main>
  </div>;
}

interface ProductionConversationFace {
  readonly focusProductionChat: (context?: string) => boolean;
}

type WorkbenchSlotProps = PropsRuntime<"oh-story.workspace"> & PropsStore<ReturnType<typeof createWorkbenchStore>> & ProductionConversationFace;

/**
 * DSH 0.1.7's SessionProvider stopped keying its subtree by Session, so switching Sessions
 * would carry one Session's selection, drafts and dedup guards into the next. Keep the
 * one-mount-per-Session contract the workbench was written against.
 */
function CreativeSplitBridge(props: WorkbenchSlotProps) {
  return <WorkbenchErrorBoundary label="创作工作台"><SessionWorkbenchMemory key={props.sessionId} {...props} /></WorkbenchErrorBoundary>;
}

/** Restore this Session's workbench memory into a fresh Store before anything reads it. */
function SessionWorkbenchMemory(props: WorkbenchSlotProps) {
  const { sessionId, useStore, actions } = props;
  const hydrated = useStore((state) => state.hydrated);
  // Nothing renders from a fresh instance: its initial state would be mirrored over the saved
  // copy, and the workbench's own effects would act on an empty selection.
  useLayoutEffect(() => {
    if (!hydrated) actions.restore(workbenchMemoryBySession.get(sessionId));
  }, [actions, hydrated, sessionId]);
  return hydrated ? <>
    <WorkbenchMemoryMirror sessionId={sessionId} useStore={useStore} />
    <SessionWorkbenchBridge {...props} />
  </> : null;
}

/** Keeps the page-lifetime copy current without re-rendering the workbench on every edit. */
function WorkbenchMemoryMirror({ sessionId, useStore }: Pick<WorkbenchSlotProps, "sessionId" | "useStore">) {
  const memory = useStore((state) => state);
  useEffect(() => {
    rememberSessionMemory(sessionId, memory);
  }, [memory, sessionId]);
  return null;
}

/** Mount beside the official conversation without replacing Chat or Composer. */
function SessionWorkbenchBridge({ sessionId, useSession, useSessions, useChat, useStore, actions, focusProductionChat }: WorkbenchSlotProps) {
  const marker = useRef<HTMLSpanElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const [target, setTarget] = useState<HTMLElement>();
  const runningCalls = useChat((snapshot) => snapshot.legacy.runningCalls);
  const partial = useChat((snapshot) => streamingAssistant(snapshot.timeline));
  const undispatched = useChat((snapshot) => undispatchedCalls(snapshot), sameUndispatchedCalls);
  const settledMutation = useChat((snapshot) => latestSettledMutation(snapshot));
  const settledMutationTurn = useChat((snapshot) => latestSettledMutationTurn(snapshot));
  const liveTurn = useChat((snapshot) => openTurn(snapshot));
  const selectedWorkbench = useStore((memory) => memory.workbench);
  const storyPane = useStore((memory) => memory.storyPane);
  const storyFilesOpen = useStore((memory) => memory.storyFilesOpen);
  const storySidebarCollapsed = useStore((memory) => memory.storySidebarCollapsed);
  const sessionRunning = useSession((snapshot) => snapshot.running);
  const { workspace, error, loading: workspaceLoading, reload } = useWorkspace(sessionId, sessionRunning);
  const subscribeModes = useCallback((notify: () => void) => workbenchModesStore.subscribe(workspace?.cwd, notify), [workspace?.cwd]);
  const getModes = useCallback(() => workbenchModesStore.get(workspace?.cwd), [workspace?.cwd]);
  const workbenchModes = useSyncExternalStore(subscribeModes, getModes);
  const workbench = resolveVisibleWorkbench(selectedWorkbench, workbenchModes);
  useLayoutEffect(() => {
    if (selectedWorkbench !== workbench) actions.setWorkbench(workbench);
  }, [actions, selectedWorkbench, workbench]);
  const chosenPreference = useStore((memory) => memory.workbenchPreference);
  const creativeProject = hasCreativeProject(workspace);
  const welcomeController = activeWelcomeGuideController;
  // DSH 0.1.7 opens a fresh home straight into a blank Session in its default workspace, so
  // "no Session yet" no longer marks a first launch. A blank Session without creative work does.
  const sessionBlank = useSessions((state) => state.byId[sessionId]?.blank === true);
  useEffect(() => {
    if (sessionBlank && workspace !== undefined && !creativeProject && workspace.welcomeGuide === undefined) {
      welcomeController.ensureFallbackHostConfig();
    }
  }, [creativeProject, sessionBlank, welcomeController, workspace]);
  // The Session Store holds this Session's choice; localStorage carries the workspace's
  // last choice across restarts. Reading it here keeps the decision in the same render
  // that learns the workspace, so a collapsed workbench never flashes the layout open.
  const storedPreference = useMemo(
    () => readWorkbenchPreference(workbenchPreferenceStorage(), workspace?.cwd),
    [workspace?.cwd]
  );
  const preference = chosenPreference ?? storedPreference;
  const open = resolveWorkbenchOpen(preference, creativeProject);
  const [compactLayout, setCompactLayout] = useState(false);
  const startWelcomePrompt = useCallback((prompt: string): boolean => focusProductionChat(prompt), [focusProductionChat]);
  useLayoutEffect(() => {
    const suppress = !sessionBlank || workspaceLoading || workspace === undefined || creativeProject || open;
    sessionHeroWelcomeState.set(sessionId, {
      suppress,
      workspaceWelcomeGuide: workspace?.welcomeGuide,
      focusChat: startWelcomePrompt
    });
    publishHeroWelcomeSnapshot();
    return () => {
      sessionHeroWelcomeState.delete(sessionId);
      publishHeroWelcomeSnapshot();
    };
  }, [creativeProject, open, sessionBlank, sessionId, startWelcomePrompt, workspace, workspaceLoading]);
  useLayoutEffect(() => {
    const doc = marker.current?.ownerDocument;
    if (doc === undefined) return;
    anchorRef.current = null;
    let bodyObserver: MutationObserver | undefined;
    let detachObserver: MutationObserver | undefined;
    // DSH 0.1.7 renders the same conversation content inside the right sidebar's subagent
    // chats, so only this Session's main column is a valid seat. DSH 0.2.2-rc.2 wraps the
    // scroll container in the conversation.hero.frame slot, so it is a descendant, not a child.
    const selector = `[data-conversation-content][data-conversation-session="${CSS.escape(sessionId)}"]:not([data-sidebar-chat] *) [data-conversation-scroll] > [data-slot='conversation.session']`;
    const watchForDetach = (anchor: HTMLElement): void => {
      detachObserver?.disconnect();
      detachObserver = new MutationObserver(() => {
        if (anchorRef.current?.isConnected === true) return;
        detachObserver?.disconnect();
        detachObserver = undefined;
        anchorRef.current = null;
        setTarget(undefined);
        startBodyScan();
      });
      for (let parent = anchor.parentElement; parent !== null; parent = parent.parentElement) {
        detachObserver.observe(parent, { childList: true });
        if (parent === doc.body) break;
      }
    };
    const locate = (): void => {
      if (anchorRef.current?.isConnected === true) return;
      const anchor = doc.querySelector<HTMLElement>(selector);
      if (anchor === null) return;
      anchorRef.current = anchor;
      bodyObserver?.disconnect();
      bodyObserver = undefined;
      setTarget((current) => current === anchor ? current : anchor);
      watchForDetach(anchor);
    };
    const startBodyScan = (): void => {
      locate();
      if (anchorRef.current?.isConnected === true) return;
      bodyObserver?.disconnect();
      bodyObserver = new MutationObserver(locate);
      bodyObserver.observe(doc.body, { childList: true, subtree: true });
    };
    startBodyScan();
    return () => {
      bodyObserver?.disconnect();
      detachObserver?.disconnect();
    };
  }, [sessionId]);
  useLayoutEffect(() => {
    const scroller = target?.parentElement;
    if (scroller === undefined || scroller === null) return;
    if (!open) {
      setCompactLayout(false);
      // A collapsed workbench returns the conversation to DSH untouched, so the only
      // measurement left is where that column sits: the launcher floats over its corner.
      const publishSeam = (): void => {
        const box = scroller.getBoundingClientRect();
        scroller.style.setProperty("--oh-story-seam-top", `${String(box.top)}px`);
        scroller.style.setProperty("--oh-story-seam-right", `${String(scroller.ownerDocument.documentElement.clientWidth - box.right)}px`);
      };
      publishSeam();
      const seams = new ResizeObserver(publishSeam);
      seams.observe(scroller);
      const view = scroller.ownerDocument.defaultView;
      view?.addEventListener("resize", publishSeam);
      return () => {
        seams.disconnect();
        view?.removeEventListener("resize", publishSeam);
        scroller.style.removeProperty("--oh-story-seam-top");
        scroller.style.removeProperty("--oh-story-seam-right");
      };
    }
    const composerSeat = (): HTMLElement | null => scroller.querySelector(":scope > [data-composer-seat]");
    // The seat overlaps the Chat column here, so a reader parked at the tail has
    // to be carried across every layout pass; losing the tail does not merely
    // scroll it out of sight, it leaves the last lines behind the Composer.
    // Being parked cannot be read inside the pass — a reflow moves the tail
    // before the observer runs — and it cannot be read from scroll events alone
    // either: the Chat settles over several frames after a resize and every one
    // of those frames scrolls without the reader asking. So only a scroll the
    // reader actually drove releases the tail; reaching the bottom always
    // reclaims it.
    const parkedAtTail = (): boolean => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 8;
    let parked = parkedAtTail();
    let drivenAt = 0;
    const markDriven = (event: Event): void => {
      if (event.target instanceof Node && composerSeat()?.contains(event.target) === true) return;
      // A button click (for example switching the editor preview) is not a
      // scrollbar drag. Its subsequent reflow must not release the Chat tail.
      if (event.type === "pointerdown" && event.target !== scroller) return;
      drivenAt = performance.now();
    };
    const trackParked = (): void => {
      if (parkedAtTail()) parked = true;
      else if (performance.now() - drivenAt < 400) parked = false;
    };
    const publishLayout = (): void => {
      scroller.style.setProperty("--oh-story-scroll-height", `${String(scroller.clientHeight)}px`);
      const storyCompactBarHeight = scroller.querySelector(".oh-story-compact-bar")?.getBoundingClientRect().height;
      if (storyCompactBarHeight !== undefined && storyCompactBarHeight > 0) {
        scroller.style.setProperty("--oh-story-compact-bar-height", `${String(Math.ceil(storyCompactBarHeight))}px`);
      } else {
        scroller.style.removeProperty("--oh-story-compact-bar-height");
      }
      // DSH 0.1.2 grows the seat with the streaming Todo panel while
      // --dsh-composer-height keeps reporting the bare input height. Publish the
      // measurement beside it rather than over it: the CSS takes the larger, so
      // writing the variable DSH also owns can never turn into a resize duel.
      scroller.style.setProperty("--oh-story-composer-height", `${String(composerSeat()?.getBoundingClientRect().height ?? 0)}px`);
      setLayoutAttribute(scroller, "workbench", workbench);
      setLayoutAttribute(scroller, "files", storyFilesOpen ? "open" : "closed");
      setLayoutAttribute(scroller, "sidebar", storySidebarCollapsed ? "collapsed" : "open");
      setLayoutAttribute(scroller, "studioPane", storyPane);
      const compactAt = 620;
      const mediumAt = 900;
      const layout = scroller.clientWidth < compactAt ? "compact" : scroller.clientWidth < mediumAt ? "medium" : "wide";
      if (scroller.getAttribute(WORKBENCH_LAYOUT_ATTRIBUTES.layout.attribute) !== layout) setLayoutAttribute(scroller, "layout", layout);
      setCompactLayout((current) => current === (layout === "compact") ? current : layout === "compact");
      if (parked) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
    };
    const observer = new ResizeObserver(publishLayout);
    const observed = new WeakSet<Element>();
    // The official seat and Chat flow mount and remount independently of this
    // bridge. The flow is observed because a resized Chat keeps re-wrapping for
    // several frames afterwards: pinning once against the height the first frame
    // reports leaves the reader behind the Composer again once it settles.
    let flowObserved = false;
    const observePanes = (): void => {
      const flow = scroller.querySelector("[data-chat-flow]:not([data-step-process-content])");
      flowObserved = flow !== null;
      const storyCompactBar = scroller.querySelector(".oh-story-compact-bar");
      for (const pane of [composerSeat(), flow, storyCompactBar]) {
        if (pane === null || observed.has(pane)) continue;
        observed.add(pane);
        observer.observe(pane);
      }
    };
    publishLayout();
    scroller.addEventListener("scroll", trackParked, { passive: true });
    for (const driven of ["wheel", "touchmove", "pointerdown", "keydown"]) {
      scroller.addEventListener(driven, markDriven, { passive: true });
    }
    observer.observe(scroller);
    observePanes();
    const seats = new MutationObserver(() => { observePanes(); publishLayout(); });
    seats.observe(scroller, { childList: true });
    // The flow mounts below the seat's level, and streaming mutates it token by
    // token: watch the subtree only until it has been found once.
    const panes = new MutationObserver(() => { if (!flowObserved) observePanes(); });
    panes.observe(scroller, { childList: true, subtree: true });
    return () => {
      panes.disconnect();
      scroller.removeEventListener("scroll", trackParked);
      for (const driven of ["wheel", "touchmove", "pointerdown", "keydown"]) {
        scroller.removeEventListener(driven, markDriven);
      }
      observer.disconnect();
      seats.disconnect();
      scroller.style.removeProperty("--oh-story-scroll-height");
      scroller.style.removeProperty("--oh-story-compact-bar-height");
      scroller.style.removeProperty("--oh-story-composer-height");
      for (const { attribute } of Object.values(WORKBENCH_LAYOUT_ATTRIBUTES)) scroller.removeAttribute(attribute);
    };
  }, [open, storyFilesOpen, storyPane, storySidebarCollapsed, target, workbench]);
  return <>
    <span ref={marker} className="oh-story-bridge-marker" aria-hidden />
    {target === undefined ? null : createPortal(<CreativeWorkbench
      sessionId={sessionId}
      runningCalls={runningCalls}
      partial={partial}
      undispatched={sessionRunning ? undispatched : NO_UNDISPATCHED_CALLS}
      settledMutation={settledMutation}
      settledMutationTurn={settledMutationTurn}
      liveTurn={liveTurn}
      sessionRunning={sessionRunning}
      workspace={workspace}
      workbench={workbench}
      workbenchModes={workbenchModes}
      error={error}
      workspaceLoading={workspaceLoading}
      reload={reload}
      open={open}
      compactLayout={compactLayout}
      creativeProject={creativeProject}
      focusProductionChat={focusProductionChat}
      useStore={useStore}
      actions={actions}
    />, target)}
  </>;
}

type WorkbenchSeatProps = PropsRuntime<"shell.overlay"> & PropsRenderSlots<"oh-story.workspace">;

/**
 * Official DSH `conversation.hero.frame` HOC layer: renders WelcomeGuide directly inside
 * the standalone blank-home conversation without any `document.body` MutationObserver or portal,
 * keeping `[data-conversation-scroll]` a direct flex child of `.body`.
 */
function HeroWelcomeFrame({ hero, children }: { readonly hero: boolean; readonly children?: ReactNode }) {
  useWorkbenchStylesheet();
  const welcomeController = activeWelcomeGuideController;
  const welcomeSnapshot = useSyncExternalStore(welcomeController.subscribe, welcomeController.getSnapshot, welcomeController.getSnapshot);
  const sessionHero = useSyncExternalStore(subscribeHeroWelcome, getHeroWelcomeSnapshot, getHeroWelcomeSnapshot);
  useEffect(() => {
    if (hero) welcomeController.ensureFallbackHostConfig();
  }, [hero, welcomeController]);
  const welcomeEnabled = resolveWelcomeGuideEnabled({
    formStatus: welcomeSnapshot.formStatus,
    hostValue: welcomeSnapshot.hostValue,
    writable: welcomeSnapshot.writable,
    optimisticValue: welcomeSnapshot.optimisticValue,
    localPreference: welcomeSnapshot.localPreference,
    workspaceWelcomeGuide: sessionHero.workspaceWelcomeGuide ?? welcomeSnapshot.fallbackHostValue
  });
  const showWelcome = hero && !sessionHero.suppress && welcomeEnabled;
  return <>
    {showWelcome && <WelcomeGuide
      dismissing={welcomeSnapshot.saving}
      error={welcomeSnapshot.error}
      onDismiss={() => { void welcomeController.setEnabled(false); }}
      onStartPrompt={sessionHero.focusChat}
    />}
    {children}
  </>;
}

function WorkbenchSeat({ SessionProvider, renderSlot }: WorkbenchSeatProps) {
  return <SessionProvider>{renderSlot("oh-story.workspace", {})}</SessionProvider>;
}

function argsOf(block: ToolCallViewProps["block"]): Record<string, unknown> {
  const raw = ("kind" in block ? block.call?.argsRaw : block.phase === "start" ? block.argsRaw : undefined) ?? "{}";
  return parsedArgs(raw) ?? {};
}

function resultOf(block: ToolCallViewProps["block"]): string | undefined {
  if (!("kind" in block)) return undefined;
  return block.content.map((item) => item.type === "text" ? item.text : JSON.stringify(item, null, 2)).join("\n");
}

function RoleToolView({ block, inspect }: ToolCallViewProps) {
  const args = argsOf(block);
  const role = typeof args.role === "string" ? args.role : "story-role";
  const output = resultOf(block);
  const state = !("kind" in block) ? "running" : block.isError ? "error" : "done";
  return <details className="oh-story-role" data-state={state}>
    <OnceWorkbenchStylesheet />
    <summary><span>✦ Role</span><strong>{role}</strong><em>{state === "running" ? "运行中" : state === "error" ? "失败" : "完成"}</em></summary>
    {output !== undefined && <pre>{output}</pre>}
    {inspect !== undefined && <button type="button" onClick={inspect}>在轨迹中检查</button>}
  </details>;
}

/** Register only official DSH surfaces; the split bridge never replaces Chat. */
export function apply(context: ClientContext): void {
  const controller = new WelcomeGuideController();
  activeWelcomeGuideController = controller;
  void context.inject(["configForms"], (child) => {
    const configForms = child.get("configForms") as ConfigFormsService | undefined;
    if (configForms === undefined) return;
    const form = configForms.get(OH_STORY_PLUGIN_NAME);
    child.effect(() => controller.connectForm(form));
  });
  context.slots.inject("plugins.bundle.config", () => context.slots.register({
    name: "plugins.bundle.config",
    key: OH_STORY_PACKAGE_ID
  }, ({ view }) => <><OnceWorkbenchStylesheet /><OhStoryPluginConfig view={view} controller={controller} /></>));
  context.slots.inject("conversation.hero.frame", () => context.slots.register({
    name: "conversation.hero.frame",
    id: "oh-story-welcome"
  }, HeroWelcomeFrame));
  context.slots.inject("shell.overlay", () => {
    const disposeSeat = context.slots.register({
      name: "shell.overlay",
      id: "oh-story-workspace",
      order: -100,
      children: { "oh-story.workspace": { kind: "single", scope: "session" } }
    }, WorkbenchSeat);
    const disposeWorkbench = context.slots.register({
      name: "oh-story.workspace",
      store: createWorkbenchStore,
      inject: (sessionId) => {
        const binding = (context.sessions as unknown as ISessions).binding(sessionId);
        const conversation = binding?.ctx.get("conversation");
        if (binding === undefined || conversation === undefined) {
          return { focusProductionChat: () => false };
        }
        return {
          focusProductionChat: (prompt?: string) => {
            return focusChatContext(conversation.input, binding, prompt);
          }
        };
      }
    }, CreativeSplitBridge);
    return [disposeSeat, disposeWorkbench];
  });
  context.slots.inject("tool.call.toolview", () => context.slots.register({
    name: "tool.call.toolview",
    key: "oh_story_role"
  }, RoleToolView));
}

export default { name, inject, apply };
