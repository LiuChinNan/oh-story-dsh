import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context } from "@deepseek-ai/cordis";
import { FsError, type FsVersion } from "@deepseek-ai/dsh-fs";
import type {} from "@deepseek-ai/dsh-host-webserver";
import type {} from "@deepseek-ai/dsh-typert-registry";
import {
  OH_STORY_API_PREFIX,
  OH_STORY_PLUGIN_NAME,
  WELCOME_GUIDE_DEFAULT,
  WORKBENCH_CSS_API_PATH,
  WORKBENCH_ROUTES,
  WORKBENCH_STYLESHEETS,
  WORKBENCH_STYLESHEET_ID,
  type WorkbenchRoute,
  type WorkspaceFile,
  type WorkspacePayload
} from "./plugin-contract.js";
import { WorkspaceHttpError } from "./workspace-errors.js";
import { mediaMimeTypeForPath, workspaceMediaResponse } from "./workspace-media.js";
import {
  assertCreativePath,
  creativeTarget,
  readVersionedFile,
  requireRegularFile,
  workspaceRealmForSession,
  type WorkspaceRealm
} from "./workspace-fs.js";
import {
  listWorkspaceFiles,
  trackingMetadataError,
  trackingStatePaths
} from "./workspace-listing.js";

export { assertCreativePath, WORKBENCH_CSS_API_PATH };
export type { WorkspaceFile, WorkspacePayload };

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
        const sourceFiles = WORKBENCH_STYLESHEETS.map((file) => resolve(here, "client", file));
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

async function workspaceRealm(context: Context, url: URL, signal?: AbortSignal): Promise<WorkspaceRealm> {
  const rawId = url.searchParams.get("sessionId");
  if (rawId === null) throw new WorkspaceHttpError(400, "缺少 DSH sessionId。");
  return workspaceRealmForSession(context, rawId, signal);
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
  if (mapped === undefined) context.logger(OH_STORY_PLUGIN_NAME).error("workspace route failed", error);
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
  routeName: WorkbenchRoute,
  request: Request,
  options: WorkspaceRouteOptions
): Promise<Response> {
  const signal = request.signal;
  const url = new URL(request.url);
  try {
    if (routeName === WORKBENCH_ROUTES.stylesheet && (request.method === "GET" || request.method === "HEAD")) {
      return await handleStylesheetFetch(request);
    }
    if (routeName === WORKBENCH_ROUTES.config && request.method === "GET") {
      return jsonResponse(200, { welcomeGuide: options.welcomeGuide?.() ?? WELCOME_GUIDE_DEFAULT });
    }
    if (routeName === WORKBENCH_ROUTES.workspace && request.method === "GET") {
      const realm = await workspaceRealm(context, url, signal);
      const { files, truncated } = await listWorkspaceFiles(realm, signal);
      const trackingPaths = trackingStatePaths(files);
      const trackingErrors = await Promise.all(trackingPaths.map((path) => trackingMetadataError(realm, files, path, options.maxBytes, signal)));
      const metadataErrors = trackingErrors.filter((value): value is string => value !== undefined);
      const payload: WorkspacePayload = {
        cwd: realm.cwd,
        files,
        truncated,
        metadataErrors,
        welcomeGuide: options.welcomeGuide?.() ?? WELCOME_GUIDE_DEFAULT
      };
      return jsonResponse(200, payload);
    }
    if (routeName === WORKBENCH_ROUTES.file && request.method === "GET") {
      const realm = await workspaceRealm(context, url, signal);
      const path = url.searchParams.get("path");
      if (path === null) throw new WorkspaceHttpError(400, "缺少文件路径。");
      const file = await readVersionedFile(realm.fs, await creativeTarget(realm, path, "text", signal), options.maxBytes, signal);
      return jsonResponse(200, { path, ...file });
    }
    if (routeName === WORKBENCH_ROUTES.media && (request.method === "GET" || request.method === "HEAD")) {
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
    if (routeName === WORKBENCH_ROUTES.file && request.method === "POST") {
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
      path: `${OH_STORY_API_PREFIX}/${WORKBENCH_ROUTES.config}`,
      methods: ["GET"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, WORKBENCH_ROUTES.config, request, options)
    },
    {
      path: `${OH_STORY_API_PREFIX}/${WORKBENCH_ROUTES.workspace}`,
      methods: ["GET"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, WORKBENCH_ROUTES.workspace, request, options)
    },
    {
      path: `${OH_STORY_API_PREFIX}/${WORKBENCH_ROUTES.file}`,
      methods: ["GET", "POST"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, WORKBENCH_ROUTES.file, request, options)
    },
    {
      path: `${OH_STORY_API_PREFIX}/${WORKBENCH_ROUTES.media}`,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, WORKBENCH_ROUTES.media, request, options)
    },
    {
      path: WORKBENCH_CSS_API_PATH,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => handleApiFetch(context, WORKBENCH_ROUTES.stylesheet, request, options)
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
      const baseHref = WORKBENCH_CSS_API_PATH.replace(/^\//u, "");
      const href = cachedWorkbenchStylesheet !== undefined
        ? `${baseHref}?v=${cachedWorkbenchStylesheet.version}`
        : baseHref;
      table.push({
        kind: "html",
        placement: "head",
        html: `<link id="${WORKBENCH_STYLESHEET_ID}" rel="stylesheet" href="${href}">`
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
