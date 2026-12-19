/** One family per story directory concept, listing every accepted spelling. */
export const STORY_DIRECTORY_FAMILIES = {
  chapters: ["chapters", "正文"],
  outline: ["outline", "大纲", "大綱"],
  settings: ["settings", "设定", "設定"],
  tracking: ["tracking", "追踪", "追蹤"],
  benchmarks: ["benchmarks", "对标", "對標"],
  references: ["references", "参考资料"],
  deconstructions: ["deconstructions", "拆文库", "拆文庫"],
  scans: ["scans", "扫榜"],
  covers: ["covers", "封面"],
  illustrations: ["illustrations", "插画", "插圖"]
} as const;

export type StoryDirectoryFamily = keyof typeof STORY_DIRECTORY_FAMILIES;

/** Every accepted story directory spelling. */
export const STORY_DIRECTORIES: readonly string[] = Object.values(STORY_DIRECTORY_FAMILIES).flat();
/** Every creative workbench directory; the Story workbench is the only workbench. */
export const CREATIVE_DIRECTORIES = STORY_DIRECTORIES;

/** One family per short-story root file concept, listing every accepted spelling. */
export const SHORT_STORY_FILE_FAMILIES = {
  manuscript: ["manuscript.md", "正文.md"],
  settings: ["settings.md", "设定.md", "設定.md", "题材与大纲.md", "題材與大綱.md"],
  sections: ["sections.md", "小节大纲.md", "小節大綱.md"],
  characters: ["characters.md", "人物表.md"]
} as const;

export type ShortStoryFileFamily = keyof typeof SHORT_STORY_FILE_FAMILIES;

/** Oh Story short fiction keeps one book as three files at the book root (DSH: the workspace root). */
export const SHORT_STORY_FILES: readonly string[] = Object.values(SHORT_STORY_FILE_FAMILIES).flat();
export const SHORT_STORY_FILE_SET: ReadonlySet<string> = new Set<string>(SHORT_STORY_FILES);
export const ROOT_FILES: ReadonlySet<string> = SHORT_STORY_FILE_SET;

/** One family per settings subdirectory concept, listing every accepted spelling. */
export const SETTINGS_SUBDIRECTORY_FAMILIES = {
  characters: ["characters", "角色"],
  factions: ["factions", "势力", "勢力"],
  world: ["world", "世界观", "世界觀"]
} as const;

/** One family per named book file outside the chapter tree, listing every accepted spelling. */
export const BOOK_FILE_FAMILIES = {
  premise: ["premise.md", "题材定位.md", "題材定位.md"],
  synopsis: ["synopsis.md", "全书梗概.md", "全書梗概.md"],
  outline: ["outline.md", "大纲.md", "大綱.md"]
} as const;

/** Files under a settings directory that mark that directory as a book. */
export const SETTINGS_PREMISE_FILES: readonly string[] = BOOK_FILE_FAMILIES.premise;

/** High-volume build/dependency/VCS directories never scanned or surfaced by creative routes. */
export const SKIPPED_SCAN_DIRECTORIES: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  "dist",
  ".next",
  ".vite",
  "__pycache__"
]);

/** Directory families whose presence marks a novel book root. */
export const BOOK_DIRECTORY_FAMILIES = ["chapters", "outline", "tracking", "settings"] as const satisfies readonly StoryDirectoryFamily[];
/** Every spelling of a book-marker directory. */
export const BOOK_MARKER_DIRECTORIES: readonly string[] = BOOK_DIRECTORY_FAMILIES.flatMap((family) => STORY_DIRECTORY_FAMILIES[family]);

const STORY_DIRECTORY_SET: ReadonlySet<string> = new Set<string>(STORY_DIRECTORIES);
const CREATIVE_DIRECTORY_SET: ReadonlySet<string> = STORY_DIRECTORY_SET;

/** The Tracking state file kept at the root of a book's Tracking directory. */
export const TRACKING_STATE_FILE = "_tracking-state.json";
/** Every directory spelling Oh Story accepts for Tracking. */
export const TRACKING_DIRECTORIES = STORY_DIRECTORY_FAMILIES.tracking;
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

/** Every file type the workbench can edit; the host gate and the client preview share it. */
export const EDITABLE_EXTENSIONS = {
  markdown: ".md",
  text: ".txt",
  json: ".json",
  jsonl: ".jsonl"
} as const;
const EDITABLE_EXTENSION_SET = new Set<string>(Object.values(EDITABLE_EXTENSIONS));
const PUBLISH_ROOT_FILE_PATTERN = /^发布资料(?:-[^/]+)?\.md$/u;
export const MAX_BOOK_PREFIX_DEPTH = 4;

/**
 * Final non-empty segment of a path, treating both `/` and `\` as separators.
 * A trailing separator is ignored; a path with no segment returns "".
 */
export function lastPathSegment(path: string): string {
  return path.replaceAll("\\", "/").split("/").filter((part) => part !== "").at(-1) ?? "";
}

export function pathExtension(path: string): string {
  const name = lastPathSegment(path);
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
 * Match a multi-book novel layout `{bookPrefix}/{story directory}/...` or
 * `{bookPrefix}/{short-story root file | publish file}`, allowing nested book roots
 * up to {@link MAX_BOOK_PREFIX_DEPTH} (matching Oh Story `.active-book` discovery).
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

/** Multi-book novel layouts keep books in `{书名}/{story directory}/` or `{书名}/{story root file}`. */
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
  return EDITABLE_EXTENSION_SET.has(pathExtension(path));
}

export function isStoryDirectory(directory: string): boolean {
  return STORY_DIRECTORY_SET.has(directory);
}

/** The directory family of an accepted spelling, if any. */
export function storyDirectoryFamily(name: string): StoryDirectoryFamily | undefined {
  for (const [family, spellings] of Object.entries(STORY_DIRECTORY_FAMILIES) as [StoryDirectoryFamily, readonly string[]][]) {
    if (spellings.includes(name)) return family;
  }
  return undefined;
}

/** The short-story root file family of an accepted spelling, if any. */
export function shortStoryFileFamily(name: string): ShortStoryFileFamily | undefined {
  for (const [family, spellings] of Object.entries(SHORT_STORY_FILE_FAMILIES) as [ShortStoryFileFamily, readonly string[]][]) {
    if (spellings.includes(name)) return family;
  }
  return undefined;
}
