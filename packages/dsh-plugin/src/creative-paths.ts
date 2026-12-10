export const STORY_DIRECTORIES = [
  "chapters", "outline", "settings", "tracking", "benchmarks", "references", "deconstructions", "scans", "covers", "illustrations",
  "正文", "大纲", "设定", "追踪", "对标", "参考资料", "拆文库", "扫榜", "封面", "插画", "插圖"
] as const;
/** Every creative workbench directory; the Story workbench is the only workbench. */
export const CREATIVE_DIRECTORIES = STORY_DIRECTORIES;
/** Oh Story short fiction keeps one book as three files at the book root (DSH: the workspace root). */
export const SHORT_STORY_FILES = ["manuscript.md", "settings.md", "sections.md", "正文.md", "设定.md", "小节大纲.md"] as const;
export const SHORT_STORY_FILE_SET: ReadonlySet<string> = new Set<string>(SHORT_STORY_FILES);
export const ROOT_FILES: ReadonlySet<string> = SHORT_STORY_FILE_SET;
/** High-volume build/dependency/VCS directories never scanned or surfaced by creative routes. */
export const SKIPPED_SCAN_DIRECTORIES: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  "dist",
  ".next",
  ".vite",
  "__pycache__"
]);

const STORY_DIRECTORY_SET: ReadonlySet<string> = new Set<string>(STORY_DIRECTORIES);
const CREATIVE_DIRECTORY_SET: ReadonlySet<string> = STORY_DIRECTORY_SET;

/** The Tracking state file kept at the root of a book's Tracking directory. */
export const TRACKING_STATE_FILE = "_tracking-state.json";
/** Both directory spellings Oh Story accepts for Tracking. */
export const TRACKING_DIRECTORIES = ["tracking", "追踪"] as const;
const TRACKING_DIRECTORY_SET: ReadonlySet<string> = new Set<string>(TRACKING_DIRECTORIES);

/**
 * Resolve `.`/empty segments and `..` pops over already-split path segments.
 * Returns `undefined` when a `..` would escape the start, so callers can reject
 * traversal instead of silently clamping it.
 */
export function resolveRelativeSegments(parts: readonly string[]): string[] | undefined {
  const resolved: string[] = [];
  for (const segment of parts) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (resolved.length === 0) return undefined;
      resolved.pop();
    } else {
      resolved.push(segment);
    }
  }
  return resolved;
}

/** Whether `path` is a file below a Tracking directory (the directory itself is not). */
export function isTrackingPath(path: string): boolean {
  const parts = path.split("/");
  return parts.slice(0, -1).some((segment) => TRACKING_DIRECTORY_SET.has(segment));
}

/** Whether `path` is `<tracking dir>/_tracking-state.json`, the file DSH reads before writing prose. */
export function isTrackingStatePath(path: string): boolean {
  const parts = path.split("/");
  const parent = parts.at(-2);
  return parts.at(-1) === TRACKING_STATE_FILE && parent !== undefined && TRACKING_DIRECTORY_SET.has(parent);
}

const EDITABLE_EXTENSIONS = new Set([".md", ".txt", ".json", ".jsonl"]);
const PUBLISH_ROOT_FILE_PATTERN = /^发布资料(?:-[^/]+)?\.md$/u;
export const MAX_BOOK_PREFIX_DEPTH = 4;

export function pathExtension(path: string): string {
  const slash = path.lastIndexOf("/");
  const name = slash < 0 ? path : path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

export function isPublishRootFile(name: string): boolean {
  return !name.includes("/") && PUBLISH_ROOT_FILE_PATTERN.test(name);
}

/** Reject empty paths, absolute/backslash paths, traversal, and any dot-prefixed segment. */
export function safeRelativePath(path: string): boolean {
  return path !== ""
    && !path.startsWith("/")
    && !path.includes("\\")
    && !path.split("/").some((segment) => segment === "" || segment.startsWith("."));
}

/**
 * Match a multi-book novel layout `{bookPrefix}/{正文|大纲|设定|追踪|...}/...` or
 * `{bookPrefix}/{正文.md|设定.md|小节大纲.md|发布资料*.md}`, allowing nested book roots
 * up to depth 4 (matching Oh Story v0.11.0 `.active-book` discovery).
 */
function multiBookCreativeRoot(path: string): string | undefined {
  const parts = path.split("/");
  if (parts.length < 2) return undefined;
  const maxPrefix = Math.min(MAX_BOOK_PREFIX_DEPTH, parts.length - 1);
  for (let bookDepth = 1; bookDepth <= maxPrefix; bookDepth += 1) {
    const prefix = parts.slice(0, bookDepth);
    if (prefix.some((segment) => segment === "" || SKIPPED_SCAN_DIRECTORIES.has(segment) || CREATIVE_DIRECTORY_SET.has(segment))) {
      return undefined;
    }
    const child = parts[bookDepth]!;
    if (parts.length >= bookDepth + 2 && STORY_DIRECTORY_SET.has(child)) {
      return `${prefix.join("/")}/${child}`;
    }
    if (parts.length === bookDepth + 1 && (SHORT_STORY_FILE_SET.has(child) || isPublishRootFile(child))) {
      return prefix.join("/");
    }
  }
  return undefined;
}

/** Multi-book novel layouts keep books in `{书名}/{正文|大纲|设定|追踪|...}/` or `{书名}/正文.md` (up to depth 4). */
export function isMultiBookStoryPath(path: string): boolean {
  return multiBookCreativeRoot(path) !== undefined;
}

/**
 * The creative root that owns `path`: the first story directory, the workspace
 * root (`""`) for a root-level story file, or a multi-book book prefix. This is
 * the one matching rule; callers that accept untrusted paths also require
 * {@link safeRelativePath}.
 */
export function creativeRootForPath(path: string): string | undefined {
  if (ROOT_FILES.has(path) || isPublishRootFile(path)) return "";
  const first = path.split("/", 1)[0];
  if (first !== undefined && CREATIVE_DIRECTORY_SET.has(first)) return first;
  return multiBookCreativeRoot(path);
}

export function isCreativeRootPath(path: string): boolean {
  return creativeRootForPath(path) !== undefined;
}

/**
 * The authoritative creative root directory that must contain `path` after resolution.
 * Returns `""` for workspace-root creative files (such as `正文.md` or `发布资料*.md`),
 * which are confined to the workspace root itself.
 */
export function creativeRootDirectory(path: string): string | undefined {
  return safeRelativePath(path) ? creativeRootForPath(path) : undefined;
}

export function editableCreativePath(path: string): boolean {
  return EDITABLE_EXTENSIONS.has(pathExtension(path));
}

export function isStoryDirectory(directory: string): boolean {
  return STORY_DIRECTORY_SET.has(directory);
}
