import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath as nodeRealpath, stat as nodeStat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { FsError, type FileSystem, type FsDirEntry, type FsInfo, type FsTarget, type FsVersion } from "@deepseek-ai/dsh-fs";
import type {} from "@deepseek-ai/dsh-host-webserver";
import type { SandboxPolicyService } from "@deepseek-ai/dsh-sandbox-policy";
import { SessionId } from "@deepseek-ai/dsh-session";
import type {} from "@deepseek-ai/dsh-typert-registry";
import {
  CREATIVE_DIRECTORIES,
  creativeRootDirectory,
  editableCreativePath,
  isCreativeRootPath,
  isPublishRootFile,
  MAX_BOOK_PREFIX_DEPTH,
  pathExtension,
  ROOT_FILES,
  safeRelativePath,
  SHORT_STORY_FILES,
  SKIPPED_SCAN_DIRECTORIES,
  STORY_DIRECTORIES
} from "./creative-paths.js";

const MEDIA_TYPES: ReadonlyMap<string, string> = new Map([
  [".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".webp", "image/webp"], [".gif", "image/gif"],
  [".mp4", "video/mp4"], [".webm", "video/webm"], [".mov", "video/quicktime"], [".mkv", "video/x-matroska"],
  [".mp3", "audio/mpeg"], [".wav", "audio/wav"], [".m4a", "audio/mp4"], [".aac", "audio/aac"], [".flac", "audio/flac"]
]);
const MEDIA_MAX_BYTES = 256 * 1_024 * 1_024;
const FILE_LIMIT = 1_000;
const MAX_WALK_DEPTH = 20;

export interface WorkspaceRouteOptions {
  readonly maxBytes: number;
  readonly trustedHosts?: readonly string[];
  readonly welcomeGuide?: () => boolean;
}

/** Structural contract for DSH `@deepseek-ai/dsh-client-connection` exact Fetch routes. */
interface ConnectionFetchRouteSpec {
  readonly path: string;
  readonly methods: readonly ("GET" | "HEAD" | "POST")[];
  readonly requestBody: "buffered" | "streaming";
  readonly fetch: (request: Request) => Promise<Response>;
}

/** Structural contract for DSH's `@deepseek-ai/dsh-client-connection` service. */
interface ConnectionFetchService {
  readonly fetch?: {
    register(route: ConnectionFetchRouteSpec): () => Promise<void> | void;
  } | undefined;
}

export interface WorkspaceFile {
  readonly path: string;
  readonly bytes: number;
  readonly version: string;
  readonly kind: "text" | "media";
  readonly mimeType?: string | undefined;
}

export interface WorkspacePayload {
  readonly cwd: string;
  readonly files: readonly WorkspaceFile[];
  readonly truncated: boolean;
  readonly metadataErrors: readonly string[];
  readonly welcomeGuide: boolean;
}

interface WorkspaceRealm {
  readonly sessionId: string;
  readonly agent: Agent;
  readonly fs: FileSystem;
  readonly sandboxPolicy: SandboxPolicyService;
  readonly cwd: string;
  readonly root: FsTarget;
}

interface ReadFileResult {
  readonly content: string;
  readonly bytes: number;
  readonly version: FsVersion;
}

class WorkspaceHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Canonical DSH `connection.fetch.register` path for the combined workbench CSS asset. */
export const WORKBENCH_CSS_API_PATH = "/api/oh-story/workbench.css";

export interface WorkbenchStylesheetAsset {
  readonly css: string;
  readonly bytes: Buffer;
  readonly version: string;
  readonly etag: string;
}

let cachedWorkbenchStylesheet: WorkbenchStylesheetAsset | undefined;
let workbenchStylesheetInFlight: Promise<WorkbenchStylesheetAsset> | undefined;

/** Reset the cached workbench stylesheet (for recovery and unit tests). */
export function resetWorkbenchStylesheetCache(): void {
  cachedWorkbenchStylesheet = undefined;
  workbenchStylesheetInFlight = undefined;
}

/**
 * Load and cache the combined workbench stylesheet (`lib/workbench.css` in built packages,
 * falling back to concatenating `src/client/*.css` during direct source/test runs).
 * Empty reads are never cached so transient startup/rebuild failures recover automatically.
 */
export async function loadWorkbenchStylesheet(
  readText: (file: string) => Promise<string> = (file) => readFile(file, "utf8")
): Promise<WorkbenchStylesheetAsset> {
  if (cachedWorkbenchStylesheet !== undefined) return cachedWorkbenchStylesheet;
  workbenchStylesheetInFlight ??= (async () => {
    try {
      const here = dirname(fileURLToPath(import.meta.url));
      const candidates = [
        resolve(here, "workbench.css"),
        resolve(here, "../lib/workbench.css")
      ];
      let css: string | undefined;
      for (const candidate of candidates) {
        css = await readText(candidate).catch(() => undefined);
        if (css !== undefined && css.trim() !== "") break;
      }
      if (css === undefined || css.trim() === "") {
        const sourceFiles = [
          resolve(here, "client/plugin.css"),
          resolve(here, "client/tool-card.css")
        ];
        const parts = await Promise.all(sourceFiles.map((file) => readText(file).catch(() => "")));
        css = parts.filter((part) => part.trim() !== "").join("\n");
      }
      const bytes = Buffer.from(css, "utf8");
      const version = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const asset: WorkbenchStylesheetAsset = { css, bytes, version, etag: `"sha256-${version}"` };
      if (css.trim() !== "") {
        cachedWorkbenchStylesheet = asset;
      }
      return asset;
    } finally {
      workbenchStylesheetInFlight = undefined;
    }
  })();
  return workbenchStylesheetInFlight;
}

export interface ByteRange { readonly start: number; readonly end: number }

/**
 * RFC 9110 14.2: a Range this server cannot parse or does not support is ignored (`undefined`, full
 * 200 response); only a well-formed but unsatisfiable range earns a 416 (`null`).
 */
export function parseByteRange(value: string | undefined, size: number): ByteRange | undefined | null {
  const match = value === undefined ? null : /^bytes=(\d*)-(\d*)$/u.exec(value.trim());
  if (match === null) return undefined;
  const left = match[1] ?? "";
  const right = match[2] ?? "";
  if (left === "") {
    const suffix = Number(right);
    if (right === "" || !Number.isSafeInteger(suffix)) return undefined;
    return suffix === 0 || size <= 0 ? null : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(left);
  const requestedEnd = right === "" ? Number.MAX_SAFE_INTEGER : Number(right);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || requestedEnd < start) return undefined;
  return start >= size ? null : { start, end: Math.min(requestedEnd, size - 1) };
}

function mediaHeaders(
  mimeType: string,
  size: number,
  range: ByteRange | undefined,
  extraHeaders: Readonly<Record<string, string | number>> = {}
): Record<string, string | number> {
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  return {
    "content-type": mimeType,
    "content-length": Math.max(0, end - start + 1),
    "cache-control": "private, max-age=60",
    "accept-ranges": "bytes",
    ...(range === undefined ? {} : { "content-range": `bytes ${String(start)}-${String(end)}/${String(size)}` }),
    "x-content-type-options": "nosniff",
    ...extraHeaders
  };
}

function stringifyHeaders(headers: Readonly<Record<string, string | number>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) out[key] = String(value);
  return out;
}

function jsonResponse(status: number, value: unknown): Response {
  const body = `${JSON.stringify(value)}\n`;
  return new Response(body, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-length": String(Buffer.byteLength(body)),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function mediaBytesResponse(
  method: string,
  rangeHeader: string | undefined,
  bytes: Uint8Array,
  mimeType: string,
  extraHeaders: Readonly<Record<string, string | number>> = {}
): Response {
  const range = parseByteRange(rangeHeader, bytes.byteLength);
  if (range === null) {
    return new Response(null, {
      status: 416,
      headers: stringifyHeaders({ "content-range": `bytes */${String(bytes.byteLength)}`, "cache-control": "no-store", ...extraHeaders })
    });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? bytes.byteLength - 1;
  const body = bytes.subarray(start, end + 1);
  return new Response(method === "HEAD" ? null : new Uint8Array(body), {
    status: range === undefined ? 200 : 206,
    headers: stringifyHeaders(mediaHeaders(mimeType, bytes.byteLength, range, extraHeaders))
  });
}

/**
 * Resolve the target to a path this web host may open directly, or `undefined` when it may not.
 * `processPath` is canonical in the backend's execution world, which is not necessarily this
 * process's, so containment is re-checked against the host-visible workspace root: a remote path
 * that happens to exist locally never becomes a stream.
 */
async function hostWorkspaceFile(realm: WorkspaceRealm, target: FsTarget, expectedSize: number): Promise<string | undefined> {
  const [root, path] = await Promise.all([
    nodeRealpath(realm.fs.processPath(realm.root)),
    nodeRealpath(realm.fs.processPath(target))
  ]);
  const inside = relative(root, path);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return undefined;
  const local = await nodeStat(path);
  return local.isFile() && local.size === expectedSize ? path : undefined;
}

async function workspaceMediaResponse(
  method: string,
  rangeHeader: string | undefined,
  realm: WorkspaceRealm,
  target: FsTarget,
  info: FsInfo,
  mimeType: string,
  signal: AbortSignal,
  extraHeaders: Readonly<Record<string, string | number>> = {},
  maxBytes = MEDIA_MAX_BYTES
): Promise<Response> {
  const expectedSize = info.size;
  if (expectedSize !== undefined) {
    const range = parseByteRange(rangeHeader, expectedSize);
    if (range === null) {
      return new Response(null, {
        status: 416,
        headers: stringifyHeaders({ "content-range": `bytes */${String(expectedSize)}`, "cache-control": "no-store", ...extraHeaders })
      });
    }
    // A remote filesystem may expose a process path this web host cannot read; stream locally when
    // host-visible, otherwise fall back to DSH's bounded byte-range / binary API.
    const processPath = await hostWorkspaceFile(realm, target, expectedSize).catch(() => undefined);
    if (processPath !== undefined) {
      const headers = stringifyHeaders(mediaHeaders(mimeType, expectedSize, range, extraHeaders));
      if (method === "HEAD") {
        return new Response(null, { status: range === undefined ? 200 : 206, headers });
      }
      const stream = createReadStream(processPath, range === undefined ? undefined : { start: range.start, end: range.end });
      const onAbort = (): void => { stream.destroy(); };
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
      stream.once("close", () => { signal.removeEventListener("abort", onAbort); });
      return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
        status: range === undefined ? 200 : 206,
        headers
      });
    }
    if (method === "HEAD") {
      return new Response(null, {
        status: range === undefined ? 200 : 206,
        headers: stringifyHeaders(mediaHeaders(mimeType, expectedSize, range, extraHeaders))
      });
    }
    if (range !== undefined && typeof realm.fs.readByteRange === "function") {
      const length = range.end - range.start + 1;
      if (length > maxBytes) throw new WorkspaceHttpError(413, "远程媒体分段超过工作台预览大小限制。");
      const rawChunk = await realm.fs.readByteRange(target, { offset: range.start, length }, signal);
      const chunk = rawChunk.byteLength > length ? rawChunk.subarray(0, length) : rawChunk;
      if (chunk.byteLength === 0) {
        return new Response(null, {
          status: 416,
          headers: stringifyHeaders({ "content-range": "bytes */*", "cache-control": "no-store", ...extraHeaders })
        });
      }
      const actualRange: ByteRange = { start: range.start, end: range.start + chunk.byteLength - 1 };
      const totalSize = chunk.byteLength < length ? actualRange.end + 1 : expectedSize;
      return new Response(new Uint8Array(chunk), {
        status: 206,
        headers: stringifyHeaders(mediaHeaders(mimeType, totalSize, actualRange, extraHeaders))
      });
    }
    if (expectedSize > maxBytes) throw new WorkspaceHttpError(413, "远程媒体超过工作台回退预览大小限制。");
  }
  return mediaBytesResponse(method, rangeHeader, await realm.fs.readBytes(target, signal, maxBytes), mimeType, extraHeaders);
}

async function fetchJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) {
    throw new WorkspaceHttpError(413, "请求内容过大。");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  if (request.body !== null) {
    const reader = request.body.getReader();
    try {
      for (let item = await reader.read(); !item.done; item = await reader.read()) {
        const value = Buffer.from(item.value);
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new WorkspaceHttpError(413, "请求内容过大。");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new WorkspaceHttpError(400, "请求必须是 JSON 对象。");
  }
}

export function assertCreativePath(path: string, kind: "text" | "media"): void {
  if (kind === "text" ? !editableCreativePath(path) : !MEDIA_TYPES.has(pathExtension(path))) {
    throw new WorkspaceHttpError(415, kind === "text" ? "工作台不支持编辑该文件类型。" : "目标不是受支持的短剧媒体文件。");
  }
  if (!safeRelativePath(path) || !isCreativeRootPath(path)) {
    throw new WorkspaceHttpError(403, "文件路径不在创作工作台中。");
  }
}

export function mediaMimeTypeForPath(path: string): string | undefined {
  return MEDIA_TYPES.get(pathExtension(path));
}

async function workspaceRealmForSession(context: Context, rawId: string, signal?: AbortSignal): Promise<WorkspaceRealm> {
  if (rawId === "") throw new WorkspaceHttpError(400, "缺少 DSH sessionId。");
  const lookup = context.typert.lookups.get("agent");
  if (lookup === undefined) throw new WorkspaceHttpError(503, "DSH Agent lookup 当前不可用。");
  let agent: Agent | undefined;
  try {
    agent = await lookup.resolve(SessionId(rawId)) as Agent | undefined;
  } catch {
    throw new WorkspaceHttpError(404, "DSH 会话不可用。");
  }
  if (agent === undefined) throw new WorkspaceHttpError(404, "DSH 会话不可用。");
  if (agent.session.header.parentSession !== undefined || agent.session.header.origin === "subagent") {
    throw new WorkspaceHttpError(403, "子 Agent 会话不开放创作编辑器。");
  }
  const cwd = agent.session.header.cwd;
  if (cwd === undefined) throw new WorkspaceHttpError(409, "当前 DSH 会话没有工作目录。");
  const fs = agent.ctx.get("fs");
  const sandboxPolicy = agent.ctx.get("sandboxPolicy");
  if (fs === undefined || sandboxPolicy === undefined) throw new WorkspaceHttpError(503, "DSH 文件系统当前不可用。");
  return { sessionId: rawId, agent, fs, sandboxPolicy, cwd, root: await fs.resolve(cwd, signal === undefined ? undefined : { signal }) };
}

async function workspaceRealm(context: Context, url: URL, signal?: AbortSignal): Promise<WorkspaceRealm> {
  const rawId = url.searchParams.get("sessionId");
  if (rawId === null) throw new WorkspaceHttpError(400, "缺少 DSH sessionId。");
  return workspaceRealmForSession(context, rawId, signal);
}

async function creativeTarget(realm: WorkspaceRealm, path: string, kind: "text" | "media" = "text", signal?: AbortSignal): Promise<FsTarget> {
  assertCreativePath(path, kind);
  const creativeRootPath = creativeRootDirectory(path);
  if (creativeRootPath === undefined) throw new WorkspaceHttpError(403, "文件路径不在创作工作台中。");
  const resolveOpts = signal === undefined ? { cwd: realm.cwd } : { cwd: realm.cwd, signal };
  const [creativeRoot, target] = await Promise.all([
    creativeRootPath === "" ? Promise.resolve(realm.root) : realm.fs.resolve(creativeRootPath, resolveOpts),
    realm.fs.resolve(path, resolveOpts)
  ]);
  if (!realm.fs.contains(realm.root, creativeRoot) || !realm.fs.contains(creativeRoot, target)) {
    throw new WorkspaceHttpError(403, "文件路径离开了创作工作台目录。");
  }
  return target;
}

function requireRegularFile(info: FsInfo | undefined): FsInfo {
  if (info === undefined) throw new WorkspaceHttpError(404, "文件不存在。");
  if (info.type !== "file") throw new WorkspaceHttpError(415, "目标不是可编辑的普通文件。");
  return info;
}

/** Read bytes and a matching opaque version, retrying if a writer wins the read window. */
async function readVersionedFile(fs: FileSystem, target: FsTarget, maxBytes: number, signal?: AbortSignal): Promise<ReadFileResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const before = requireRegularFile(await fs.stat(target, signal));
    if (before.size !== undefined && before.size > maxBytes) throw new WorkspaceHttpError(413, "文件超过工作台大小限制。");
    const bytes = await fs.readBytes(target, signal, maxBytes);
    const after = requireRegularFile(await fs.stat(target, signal));
    if (before.version !== after.version) continue;
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new WorkspaceHttpError(415, "文件不是有效的 UTF-8 文本。");
    }
    return { content, bytes: bytes.byteLength, version: after.version };
  }
  throw new WorkspaceHttpError(409, "文件正在被修改，请重试。");
}

// Resolve a listed child to a directory target, following symlinks even when the filesystem backend labels listed children by their link type.
async function directoryEntryTarget(realm: WorkspaceRealm, entry: FsDirEntry, signal?: AbortSignal): Promise<FsTarget | undefined> {
  if (entry.type === "directory") return entry.target;
  if (entry.type === "file") return undefined;
  const info = await realm.fs.stat(entry.target, signal).catch(() => undefined);
  return info?.type === "directory" ? entry.target : undefined;
}

async function isNovelBookDirectory(realm: WorkspaceRealm, bookTarget: FsTarget, signal?: AbortSignal): Promise<boolean> {
  const entries = await realm.fs.listDir(bookTarget, signal).catch(() => []);
  const linkedDirs = new Map<string, FsTarget>();
  for (const entry of entries) {
    if (entry.type === "directory" || entry.type === "file") continue;
    const target = await directoryEntryTarget(realm, entry, signal);
    if (target !== undefined) linkedDirs.set(entry.name, target);
  }
  const dirs = new Set(entries.filter((entry) => entry.type === "directory").map((entry) => entry.name));
  for (const name of linkedDirs.keys()) dirs.add(name);
  const files = new Set(entries.filter((entry) => entry.type === "file").map((entry) => entry.name));
  const longDirs = ["chapters", "outline", "tracking", "正文", "大纲", "追蹤", "大綱", "設定"];
  const shortBodies = ["manuscript.md", "正文.md"];
  if (longDirs.some((name) => dirs.has(name)) || shortBodies.some((name) => files.has(name))) return true;
  const shortSettings = ["settings.md", "设定.md", "設定.md"];
  const shortOutlines = ["sections.md", "小节大纲.md", "小節大綱.md"];
  if (shortSettings.some((name) => files.has(name)) && shortOutlines.some((name) => files.has(name))) return true;
  const settingsDir = ["settings", "设定", "設定"].find((name) => dirs.has(name));
  if (settingsDir !== undefined) {
    const settingTarget = entries.find((entry) => entry.type === "directory" && entry.name === settingsDir)?.target;
    if (settingTarget !== undefined) {
      const settingEntries = await realm.fs.listDir(settingTarget, signal).catch(() => []);
      const premises = ["premise.md", "题材定位.md", "題材定位.md"];
      if (settingEntries.some((entry) => entry.type === "file" && premises.includes(entry.name))) return true;
    }
  }
  return false;
}

async function listFiles(realm: WorkspaceRealm, signal?: AbortSignal): Promise<{ readonly files: WorkspaceFile[]; readonly truncated: boolean }> {
  const files: WorkspaceFile[] = [];
  const seenFiles = new Set<string>();
  const visitedDirs = new Set<string>([realm.root.targetKey]);
  let truncated = false;

  const pushFile = (entry: WorkspaceFile): boolean => {
    if (seenFiles.has(entry.path)) return true;
    if (files.length >= FILE_LIMIT) {
      truncated = true;
      return false;
    }
    seenFiles.add(entry.path);
    files.push(entry);
    return true;
  };

  const walk = async (path: string, directory: FsTarget, depth: number): Promise<void> => {
    if (truncated || depth > MAX_WALK_DEPTH || visitedDirs.has(directory.targetKey)) return;
    visitedDirs.add(directory.targetKey);
    const entries = await realm.fs.listDir(directory, signal);
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith(".") || SKIPPED_SCAN_DIRECTORIES.has(entry.name) || !realm.fs.contains(realm.root, entry.target)) continue;
      const childPath = `${path}/${entry.name}`;
      const childDirectory = entry.type === "directory" ? entry.target : await directoryEntryTarget(realm, entry, signal);
      if (childDirectory !== undefined) {
        await walk(childPath, childDirectory, depth + 1);
      } else if (entry.type === "file" && (editableCreativePath(childPath) || MEDIA_TYPES.has(pathExtension(entry.name)))) {
        const info = entry.version === undefined || entry.size === undefined ? await realm.fs.stat(entry.target, signal) : undefined;
        const version = entry.version ?? info?.version;
        const mimeType = MEDIA_TYPES.get(pathExtension(entry.name));
        if (version !== undefined) {
          if (!pushFile({ path: childPath, bytes: entry.size ?? info?.size ?? 0, version, kind: mimeType === undefined ? "text" : "media", mimeType })) {
            return;
          }
        }
      }
    }
  };

  const resolveOpts = signal === undefined ? { cwd: realm.cwd } : { cwd: realm.cwd, signal };
  for (const directory of CREATIVE_DIRECTORIES) {
    if (truncated) break;
    const target = await realm.fs.resolve(directory, resolveOpts);
    if (!realm.fs.contains(realm.root, target)) continue;
    const info = await realm.fs.stat(target, signal);
    if (info?.type === "directory") await walk(directory, target, 1);
  }

  // Discover multi-book novel subdirectories (2nd-level `{书名}/正文/` etc., plus `.active-book` up to depth 4).
  const bookRoots = new Set<string>();
  const creativeDirSet = new Set<string>(CREATIVE_DIRECTORIES);
  const activeBookRaw = await workspaceText(realm, ".active-book", 4_096, signal).catch(() => undefined);
  const activeBookLine = activeBookRaw?.split(/\r?\n/u).map((line) => line.trim()).find((line) => line !== "");
  const activeBook = activeBookLine?.replaceAll("\\", "/").replace(/^(?:\.\/)+/u, "").replace(/\/+$/u, "");
  if (activeBook !== undefined && activeBook !== "" && safeRelativePath(activeBook)) {
    const parts = activeBook.split("/");
    if (
      parts.length <= MAX_BOOK_PREFIX_DEPTH
      && !parts.some((segment) => SKIPPED_SCAN_DIRECTORIES.has(segment) || creativeDirSet.has(segment))
    ) {
      bookRoots.add(activeBook);
    }
  }
  const rootEntries = await realm.fs.listDir(realm.root, signal).catch(() => []);
  for (const entry of rootEntries) {
    if (truncated) break;
    if (entry.name.startsWith(".") || SKIPPED_SCAN_DIRECTORIES.has(entry.name) || !realm.fs.contains(realm.root, entry.target)) continue;
    if (entry.type === "file" && isPublishRootFile(entry.name)) {
      const info = entry.version === undefined || entry.size === undefined ? await realm.fs.stat(entry.target, signal) : undefined;
      const version = entry.version ?? info?.version;
      if (version !== undefined) pushFile({ path: entry.name, bytes: entry.size ?? info?.size ?? 0, version, kind: "text" });
    } else if (!creativeDirSet.has(entry.name)) {
      const bookDirectory = entry.type === "directory" ? entry.target : entry.type === "file" ? undefined : await directoryEntryTarget(realm, entry, signal);
      if (bookDirectory !== undefined && (bookRoots.has(entry.name) || await isNovelBookDirectory(realm, bookDirectory, signal))) {
        bookRoots.add(entry.name);
      }
    }
  }

  for (const book of [...bookRoots].sort((left, right) => left.localeCompare(right, "zh-Hans-CN"))) {
    if (truncated) break;
    const bookTarget = await realm.fs.resolve(book, resolveOpts).catch(() => undefined);
    if (bookTarget === undefined || !realm.fs.contains(realm.root, bookTarget)) continue;
    const bookEntries = await realm.fs.listDir(bookTarget, signal).catch(() => []);
    const storyDirSet = new Set<string>(STORY_DIRECTORIES);
    const shortFileSet = new Set<string>(SHORT_STORY_FILES);
    for (const entry of bookEntries) {
      if (truncated) break;
      if (entry.name.startsWith(".") || SKIPPED_SCAN_DIRECTORIES.has(entry.name) || !realm.fs.contains(realm.root, entry.target)) continue;
      const childPath = `${book}/${entry.name}`;
      const childDirectory = entry.type === "directory" ? entry.target : entry.type === "file" ? undefined : await directoryEntryTarget(realm, entry, signal);
      if (childDirectory !== undefined && storyDirSet.has(entry.name)) {
        await walk(childPath, childDirectory, 2);
      } else if (entry.type === "file" && (shortFileSet.has(entry.name) || isPublishRootFile(entry.name))) {
        const info = entry.version === undefined || entry.size === undefined ? await realm.fs.stat(entry.target, signal) : undefined;
        const version = entry.version ?? info?.version;
        if (version !== undefined) pushFile({ path: childPath, bytes: entry.size ?? info?.size ?? 0, version, kind: "text" });
      }
    }
  }

  for (const path of ROOT_FILES) {
    if (truncated) break;
    const target = await creativeTarget(realm, path, "text", signal).catch(() => undefined);
    if (target === undefined) continue;
    const info = await realm.fs.stat(target, signal);
    if (info?.type === "file") pushFile({ path, bytes: info.size ?? 0, version: info.version, kind: "text" });
  }
  return {
    files: files.sort((left, right) => left.path.localeCompare(right.path, "zh-Hans-CN")),
    truncated
  };
}

async function metadataError(realm: WorkspaceRealm, files: readonly WorkspaceFile[], path: string, maxBytes: number, signal?: AbortSignal): Promise<string | undefined> {
  if (!files.some((file) => file.path === path)) return undefined;
  try {
    const target = await creativeTarget(realm, path, "text", signal);
    JSON.parse((await readVersionedFile(realm.fs, target, maxBytes, signal)).content);
    return undefined;
  } catch (error) {
    return error instanceof SyntaxError ? `${path} 不是有效的 JSON。` : `${path} 暂时无法读取。`;
  }
}

async function workspaceText(realm: WorkspaceRealm, path: string, maxBytes: number, signal?: AbortSignal): Promise<string | undefined> {
  const target = await realm.fs.resolve(path, signal === undefined ? { cwd: realm.cwd } : { cwd: realm.cwd, signal });
  if (!realm.fs.contains(realm.root, target) || (await realm.fs.stat(target, signal))?.type !== "file") return undefined;
  return (await readVersionedFile(realm.fs, target, maxBytes, signal)).content;
}

function mapFsError(error: unknown): WorkspaceHttpError | undefined {
  if (!(error instanceof FsError)) return undefined;
  switch (error.code) {
    case "FS_NOT_FOUND": return new WorkspaceHttpError(404, "文件不存在。");
    case "FS_TOO_LARGE": return new WorkspaceHttpError(413, "文件超过工作台大小限制。");
    case "FS_NOT_TEXT":
    case "FS_NOT_REGULAR_FILE": return new WorkspaceHttpError(415, "目标不是可编辑的文本文件。");
    case "FS_PERMISSION_DENIED":
    case "FS_SANDBOX_DENIED": return new WorkspaceHttpError(403, "当前 DSH 权限不允许修改该文件。");
    case "FS_STALE_VERSION":
    case "FS_NOT_OBSERVED": return new WorkspaceHttpError(412, "文件已在磁盘上更新。请处理冲突后再保存。");
    case "FS_ABORTED": return new WorkspaceHttpError(409, "文件操作已取消。");
    default: return new WorkspaceHttpError(500, "DSH 文件系统操作失败。");
  }
}

function errorToFetchResponse(context: Context, error: unknown): Response {
  const mapped = error instanceof WorkspaceHttpError ? error : mapFsError(error);
  if (mapped === undefined) context.logger("oh-story").error("workspace route failed", error);
  return jsonResponse(mapped?.status ?? 500, { error: mapped?.message ?? "Oh Story workspace operation failed." });
}

async function handleStylesheetFetch(request: Request): Promise<Response> {
  const asset = await loadWorkbenchStylesheet();
  if (asset.bytes.byteLength === 0) {
    return new Response("/* workbench stylesheet unavailable */\n", {
      status: 503,
      headers: {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff"
      }
    });
  }
  const url = new URL(request.url);
  const versionMatched = url.searchParams.get("v") === asset.version;
  const cacheControl = versionMatched ? "private, max-age=31536000, immutable" : "no-cache";
  const baseHeaders: Record<string, string> = {
    "content-type": "text/css; charset=utf-8",
    "cache-control": cacheControl,
    etag: asset.etag,
    "x-content-type-options": "nosniff"
  };
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch !== null && ifNoneMatch.split(",").map((item) => item.trim()).includes(asset.etag)) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }
  return new Response(request.method === "HEAD" ? null : new Uint8Array(asset.bytes), {
    status: 200,
    headers: {
      ...baseHeaders,
      "content-length": String(asset.bytes.byteLength)
    }
  });
}

async function handleApiFetch(
  context: Context,
  routeName: string,
  request: Request,
  options: WorkspaceRouteOptions
): Promise<Response> {
  const signal = request.signal;
  const url = new URL(request.url);
  try {
    if (routeName === "workbench.css" && (request.method === "GET" || request.method === "HEAD")) {
      return await handleStylesheetFetch(request);
    }
    if (routeName === "config" && request.method === "GET") {
      return jsonResponse(200, { welcomeGuide: options.welcomeGuide?.() ?? true });
    }
    if (routeName === "workspace" && request.method === "GET") {
      const realm = await workspaceRealm(context, url, signal);
      const { files, truncated } = await listFiles(realm, signal);
      const trackingPaths = files
        .map((file) => file.path)
        .filter((path) => path === "tracking/_tracking-state.json" || path.endsWith("/tracking/_tracking-state.json")
          || path === "追踪/_tracking-state.json" || path.endsWith("/追踪/_tracking-state.json"));
      const trackingErrors = await Promise.all(trackingPaths.map((path) => metadataError(realm, files, path, options.maxBytes, signal)));
      const metadataErrors = trackingErrors.filter((value): value is string => value !== undefined);
      const payload: WorkspacePayload = {
        cwd: realm.cwd,
        files,
        truncated,
        metadataErrors,
        welcomeGuide: options.welcomeGuide?.() ?? true
      };
      return jsonResponse(200, payload);
    }
    if (routeName === "file" && request.method === "GET") {
      const realm = await workspaceRealm(context, url, signal);
      const path = url.searchParams.get("path");
      if (path === null) throw new WorkspaceHttpError(400, "缺少文件路径。");
      const file = await readVersionedFile(realm.fs, await creativeTarget(realm, path, "text", signal), options.maxBytes, signal);
      return jsonResponse(200, { path, ...file });
    }
    if (routeName === "media" && (request.method === "GET" || request.method === "HEAD")) {
      const realm = await workspaceRealm(context, url, signal);
      const path = url.searchParams.get("path");
      if (path === null) throw new WorkspaceHttpError(400, "缺少媒体文件路径。");
      const target = await creativeTarget(realm, path, "media", signal);
      const info = requireRegularFile(await realm.fs.stat(target, signal));
      return await workspaceMediaResponse(
        request.method,
        request.headers.get("range") ?? undefined,
        realm,
        target,
        info,
        mediaMimeTypeForPath(path)!,
        signal
      );
    }
    if (routeName === "file" && (request.method === "PUT" || request.method === "POST")) {
      const realm = await workspaceRealm(context, url, signal);
      const path = url.searchParams.get("path");
      if (path === null) throw new WorkspaceHttpError(400, "缺少文件路径。");
      const input = await fetchJsonBody(request, options.maxBytes * 6 + 1_024);
      if (typeof input.content !== "string") throw new WorkspaceHttpError(400, "content 必须是字符串。");
      if (typeof input.baseVersion !== "string" || input.baseVersion === "") throw new WorkspaceHttpError(400, "baseVersion 必须是有效版本。");
      if (Buffer.byteLength(input.content) > options.maxBytes) throw new WorkspaceHttpError(413, "文件超过工作台大小限制。");
      const outcome = await realm.fs.writeText(
        await creativeTarget(realm, path, "text", signal),
        input.content,
        { kind: "replaceIfVersion", version: input.baseVersion as FsVersion },
        signal,
        realm.sandboxPolicy.resolve({ session: realm.agent.session })
      );
      return jsonResponse(200, { path, content: outcome.after, bytes: Buffer.byteLength(outcome.after), version: outcome.version });
    }
    return jsonResponse(404, { error: "Oh Story route not found." });
  } catch (error) {
    return errorToFetchResponse(context, error);
  }
}

function buildConnectionFetchRoutes(
  context: Context,
  options: WorkspaceRouteOptions
): readonly ConnectionFetchRouteSpec[] {
  return [
    {
      path: "/api/oh-story/config",
      methods: ["GET"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, "config", request, options)
    },
    {
      path: "/api/oh-story/workspace",
      methods: ["GET"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, "workspace", request, options)
    },
    {
      path: "/api/oh-story/file",
      methods: ["GET", "POST"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, "file", request, options)
    },
    {
      path: "/api/oh-story/media",
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, "media", request, options)
    },
    {
      path: WORKBENCH_CSS_API_PATH,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, "workbench.css", request, options)
    }
  ];
}

/**
 * Mount the Oh Story editor API: JSON/media/CSS endpoints register on DSH
 * `connection.fetch.register` under `/api/oh-story/*` (inheriting DSH's connection auth,
 * remote login, reverse proxies, Electron IPC, and `client-connection.trustedHosts` natively).
 */
export function registerWorkspaceRoute(context: Context, options: WorkspaceRouteOptions): void {
  const fetchRoutes = buildConnectionFetchRoutes(context, options);

  // Pre-warm the static CSS hash so `webserver/index-inject` emits a versioned `<link>` immediately.
  void loadWorkbenchStylesheet().catch(() => undefined);

  const registerFetchRoutesOn = (conn: ConnectionFetchService): (() => Promise<void>) | undefined => {
    const fetchService = conn.fetch;
    if (fetchService === undefined || typeof fetchService.register !== "function") return undefined;
    const disposers = fetchRoutes.map((route) => fetchService.register(route));
    return async () => {
      await Promise.all(disposers.map((dispose) => Promise.resolve(dispose()).catch(() => undefined)));
    };
  };

  if (typeof (context as { inject?: unknown }).inject === "function") {
    void context.inject(["connection"] as never, (connCtx: Context) => {
      const conn = connCtx.get("connection") as ConnectionFetchService | undefined;
      if (conn?.fetch?.register === undefined) return;
      connCtx.effect(() => registerFetchRoutesOn(conn) ?? (() => {}), "oh-story: DSH connection.fetch API");
    });
  }

  if (typeof (context as { on?: unknown }).on === "function") {
    context.on("webserver/index-inject", (table) => {
      const baseHref = "api/oh-story/workbench.css";
      const href = cachedWorkbenchStylesheet !== undefined
        ? `${baseHref}?v=${cachedWorkbenchStylesheet.version}`
        : baseHref;
      table.push({
        kind: "html",
        placement: "head",
        html: `<link id="oh-story-workbench-css" rel="stylesheet" href="${href}">`
      });
    });
  }

  context.effect(() => {
    const directConn = typeof (context as { inject?: unknown }).inject === "function"
      ? undefined
      : context.get("connection") as ConnectionFetchService | undefined;
    const disposeConn = directConn !== undefined ? registerFetchRoutesOn(directConn) : undefined;
    return async () => {
      await disposeConn?.();
    };
  }, "oh-story: DSH-session workspace API");
}
