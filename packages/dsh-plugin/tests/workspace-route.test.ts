import { EventEmitter } from "node:events";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { Context } from "@deepseek-ai/cordis";
import type { FileSystem, FsDirEntry, FsInfo, FsPathInfo, FsTarget, FsVersion } from "@deepseek-ai/dsh-fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadWorkbenchStylesheet,
  registerWorkspaceRoute,
  resetWorkbenchStylesheetCache,
  WORKBENCH_CSS_API_PATH,
  type WorkspacePayload
} from "../src/workspace-route.js";
import { BOOK_MARKER_DIRECTORIES, SHORT_STORY_FILE_FAMILIES } from "../src/creative-paths.js";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

interface MockResponse {
  readonly status: number;
  readonly headers: Record<string, string | number>;
  readonly body: Buffer;
}

function makeLocalFs(rootDir: string, options: { readonly remote?: boolean; readonly readByteRangeSpy?: ReturnType<typeof vi.fn> } = {}): FileSystem {
  const resolveTarget = async (path: string, opts?: { readonly cwd?: string }): Promise<FsTarget> => {
    const joined = isAbsolute(path) ? resolve(path) : resolve(opts?.cwd ?? rootDir, path);
    const canonical = await realpath(joined).catch(() => joined);
    return { targetKey: canonical as FsTarget["targetKey"], displayPath: canonical };
  };
  const readByteRange = options.readByteRangeSpy ?? vi.fn(async (target: FsTarget, range: { offset: number; length: number }) => {
    const all = await readFile(target.displayPath);
    return all.subarray(range.offset, range.offset + range.length);
  });
  return {
    resolve: vi.fn(resolveTarget),
    processPath: (target: FsTarget) => options.remote === true ? `/nonexistent-remote-world${target.displayPath}` : target.displayPath,
    contains: (parent: FsTarget, child: FsTarget) => {
      const rel = relative(parent.displayPath, child.displayPath);
      return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
    },
    stat: vi.fn(async (target: FsTarget): Promise<FsInfo | undefined> => stat(target.displayPath).then((info) => ({
      version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion,
      type: info.isFile() ? "file" : info.isDirectory() ? "directory" : "other",
      size: info.size
    }), () => undefined)),
    lstat: vi.fn(async (path: string, opts?: { readonly cwd?: string }): Promise<FsPathInfo | undefined> => {
      const joined = isAbsolute(path) ? resolve(path) : resolve(opts?.cwd ?? rootDir, path);
      return lstat(joined).then((info) => ({
        version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion,
        type: info.isSymbolicLink() ? "symlink" : info.isFile() ? "file" : info.isDirectory() ? "directory" : "other",
        size: info.size
      }), () => undefined);
    }),
    listDir: vi.fn(async (target: FsTarget): Promise<FsDirEntry[]> => {
      const items = await readdir(target.displayPath, { withFileTypes: true });
      return Promise.all(items.map(async (entry): Promise<FsDirEntry> => {
        const childTarget = await resolveTarget(entry.name, { cwd: target.displayPath });
        const info = await stat(childTarget.displayPath).catch(() => undefined);
        return {
          name: entry.name,
          type: info?.isFile() ? "file" : info?.isDirectory() ? "directory" : "other",
          target: childTarget,
          ...(info === undefined ? {} : { size: info.size, version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion })
        };
      }));
    }),
    readBytes: vi.fn(async (target: FsTarget) => readFile(target.displayPath)),
    readByteRange
  } as unknown as FileSystem;
}

interface RegisteredFetchRoute {
  readonly path: string;
  readonly methods: readonly string[];
  readonly requestBody: "buffered" | "streaming";
  readonly fetch: (request: Request) => Promise<Response>;
}

function createHarness(cwd: string, fs: FileSystem) {
  let handler: ((request: IncomingMessage, response: ServerResponse) => Promise<void>) | undefined;
  const disposeSpy = vi.fn();
  const fetchRoutes = new Map<string, RegisteredFetchRoute>();
  const indexInjectListeners: Array<(table: unknown[]) => void> = [];
  const connection = {
    fetch: {
      register: vi.fn((route: RegisteredFetchRoute) => {
        fetchRoutes.set(route.path, route);
        return async () => { fetchRoutes.delete(route.path); };
      })
    }
  };
  const agent = {
    session: { header: { cwd } },
    ctx: {
      get: (key: string) => key === "fs" ? fs : key === "sandboxPolicy" ? { resolve: () => ({ mode: "workspace-write" }) } : undefined
    }
  };
  const context = {
    effect: (fn: () => (() => void | Promise<void>) | void) => {
      const cleanup = fn();
      if (cleanup !== undefined) disposeSpy.mockImplementation(cleanup);
    },
    on: (event: string, listener: (...args: unknown[]) => unknown) => {
      if (event === "webserver/index-inject") indexInjectListeners.push(listener as (table: unknown[]) => void);
      return () => {};
    },
    get: (key: string) => key === "connection" ? connection : undefined,
    logger: () => ({ error: vi.fn() }),
    typert: {
      lookups: new Map([["agent", { resolve: vi.fn(async (id: string) => id === "sess-1" ? agent : undefined) }]])
    },
    webServer: {
      register: (route: { readonly handler: typeof handler }) => {
        handler = route.handler;
        return vi.fn();
      }
    }
  } as unknown as Context;
  registerWorkspaceRoute(context, { maxBytes: 1_048_576 });

  async function invoke(method: string, url: string, headers: Record<string, string> = {}): Promise<MockResponse> {
    if (handler === undefined) {
      return { status: 404, headers: {}, body: Buffer.from(JSON.stringify({ error: "Not found" })) };
    }
    const request = Object.assign(new EventEmitter(), {
      method,
      url,
      headers: { host: "127.0.0.1:3080", ...headers }
    }) as unknown as IncomingMessage;
    let status = 200;
    let responseHeaders: Record<string, string | number> = {};
    const chunks: Buffer[] = [];
    let resolveDone!: () => void;
    const done = new Promise<void>((accept) => { resolveDone = accept; });
    const emitter = new EventEmitter();
    const response = Object.assign(emitter, {
      writableEnded: false,
      destroyed: false,
      headersSent: false,
      writeHead(code: number, hdrs: Record<string, string | number> = {}) {
        status = code;
        responseHeaders = hdrs;
        this.headersSent = true;
        return this;
      },
      write(chunk: Buffer | string) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        this.writableEnded = true;
        emitter.emit("finish");
        emitter.emit("close");
        resolveDone();
        return this;
      }
    }) as unknown as ServerResponse;
    await handler(request, response);
    await done;
    return { status, headers: responseHeaders, body: Buffer.concat(chunks) };
  }

  async function invokeApi(method: string, url: string, headers: Record<string, string> = {}): Promise<MockResponse> {
    const parsed = new URL(url, "http://127.0.0.1:3080");
    const route = fetchRoutes.get(parsed.pathname);
    if (route === undefined) {
      return { status: 404, headers: {}, body: Buffer.from(JSON.stringify({ error: "Not found" })) };
    }
    const reqHeaders = new Headers({ host: "127.0.0.1:3080", ...headers });
    const res = await route.fetch(new Request(parsed.toString(), { method, headers: reqHeaders }));
    const responseHeaders: Record<string, string> = {};
    res.headers.forEach((value, key) => { responseHeaders[key] = value; });
    const body = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: responseHeaders, body };
  }

  return { invoke, invokeApi, connection, fetchRoutes, indexInjectListeners, dispose: disposeSpy };
}

describe("workspace route security, media, scanning, and preflight", () => {
  it("mounts oh-story endpoints exclusively on DSH connection.fetch and rejects legacy webServer paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-auth-"));
    tempDirs.push(root);
    await mkdir(join(root, "正文"));
    await writeFile(join(root, "正文", "第001章.md"), "# 第一章\n");

    const harness = createHarness(root, makeLocalFs(root));

    // Legacy /oh-story/* paths are no longer served on webServer.register.
    const legacyWorkspace = await harness.invoke("GET", "/oh-story/workspace?sessionId=sess-1");
    expect(legacyWorkspace.status).toBe(404);
    const legacyConfig = await harness.invoke("GET", "/oh-story/config");
    expect(legacyConfig.status).toBe(404);

    // Canonical /api/oh-story/* routes run through connection.fetch.register.
    const apiWorkspace = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    expect(apiWorkspace.status).toBe(200);
    const payload = JSON.parse(apiWorkspace.body.toString("utf8")) as WorkspacePayload;
    expect(payload.truncated).toBe(false);
    expect(payload.files.map((file) => file.path)).toEqual(["正文/第001章.md"]);
  });

  it("lists a file for every book marker alias it detects", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-aliases-"));
    tempDirs.push(root);
    const required = new Map<string, string>();
    let index = 0;
    for (const marker of BOOK_MARKER_DIRECTORIES) {
      const book = `book-${String(index++)}`;
      const tracking = marker === "tracking" || marker === "追踪" || marker === "追蹤";
      const file = tracking ? "_tracking-state.json" : "sample.md";
      await mkdir(join(root, book, marker), { recursive: true });
      await writeFile(join(root, book, marker, file), tracking
        ? `${JSON.stringify({ schema_version: 4, state_revision: 1, last_committed_chapter: 1 })}\n`
        : "# sample\n");
      required.set(book, `${book}/${marker}/${file}`);
    }
    for (const marker of SHORT_STORY_FILE_FAMILIES.manuscript) {
      const book = `book-${String(index++)}`;
      await mkdir(join(root, book), { recursive: true });
      await writeFile(join(root, book, marker), "# short\n");
      required.set(book, `${book}/${marker}`);
    }
    for (const marker of SHORT_STORY_FILE_FAMILIES.settings) {
      const book = `book-${String(index++)}`;
      await mkdir(join(root, book), { recursive: true });
      await writeFile(join(root, book, marker), "# settings\n");
      await writeFile(join(root, book, SHORT_STORY_FILE_FAMILIES.sections[0]), "# sections\n");
      required.set(book, `${book}/${marker}`);
    }
    for (const marker of SHORT_STORY_FILE_FAMILIES.sections) {
      const book = `book-${String(index++)}`;
      await mkdir(join(root, book), { recursive: true });
      await writeFile(join(root, book, marker), "# sections\n");
      await writeFile(join(root, book, SHORT_STORY_FILE_FAMILIES.settings[0]), "# settings\n");
      required.set(book, `${book}/${marker}`);
    }

    const harness = createHarness(root, makeLocalFs(root));
    const res = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    expect(res.status).toBe(200);
    const payload = JSON.parse(res.body.toString("utf8")) as WorkspacePayload;
    for (const [book, marker] of required) {
      expect(payload.files.some((file) => file.path.startsWith(`${book}/`)), book).toBe(true);
      expect(payload.files.map((file) => file.path), marker).toContain(marker);
    }
  });

  it("rejects symlinks and dotfiles in creativeTarget and uses readByteRange for remote media ranges", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-fs-"));
    tempDirs.push(root);
    await mkdir(join(root, "正文"));
    await writeFile(join(root, "secrets.json"), "{\"token\":\"nope\"}");
    await symlink(join(root, "secrets.json"), join(root, "正文", "leak.json"));
    await writeFile(join(root, "正文", ".hidden.md"), "hidden");
    await writeFile(join(root, "正文", "clip.mp4"), Buffer.from("abcdefghijklmnop"));

    const readByteRangeSpy = vi.fn(async (target: FsTarget, range: { offset: number; length: number }) => {
      const data = await readFile(target.displayPath);
      return data.subarray(range.offset, range.offset + range.length);
    });
    const fs = makeLocalFs(root, { remote: true, readByteRangeSpy });
    const harness = createHarness(root, fs);

    const symlinkRead = await harness.invokeApi("GET", "/api/oh-story/file?sessionId=sess-1&path=正文%2Fleak.json");
    expect(symlinkRead.status).toBe(403);

    const hiddenRead = await harness.invokeApi("GET", "/api/oh-story/file?sessionId=sess-1&path=正文%2F.hidden.md");
    expect(hiddenRead.status).toBe(403);

    const rangeMedia = await harness.invokeApi(
      "GET",
      `/api/oh-story/media?sessionId=sess-1&path=${encodeURIComponent("正文/clip.mp4")}`,
      { range: "bytes=2-6" }
    );
    expect(rangeMedia.status).toBe(206);
    expect(rangeMedia.body.toString("utf8")).toBe("cdefg");
    expect(readByteRangeSpy).toHaveBeenCalledTimes(1);
    expect(readByteRangeSpy).toHaveBeenCalledWith(expect.anything(), { offset: 2, length: 5 }, expect.any(AbortSignal));
    expect(fs.readBytes).not.toHaveBeenCalled();
  });

  it("rejects a non-media path on the media route with a workbench-neutral message", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-media-415-"));
    tempDirs.push(root);
    await mkdir(join(root, "正文"));
    await writeFile(join(root, "正文", "第001章.md"), "# 第一章\n");

    const harness = createHarness(root, makeLocalFs(root));
    const res = await harness.invokeApi("GET", `/api/oh-story/media?sessionId=sess-1&path=${encodeURIComponent("正文/第001章.md")}`);
    expect(res.status).toBe(415);
    const body = JSON.parse(res.body.toString("utf8")) as { error: string };
    expect(body.error).toBe("目标不是受支持的媒体文件。");
    expect(body.error).not.toContain("短剧");
  });

  it("skips node_modules, avoids symlink cycles, and discovers v0.11.0 story directories and multi-book workspaces", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-scan-"));
    tempDirs.push(root);
    await mkdir(join(root, "拆文库", "样本书", "node_modules", "pkg"), { recursive: true });
    await writeFile(join(root, "拆文库", "样本书", "报告.md"), "# 拆文\n");
    await writeFile(join(root, "拆文库", "样本书", "node_modules", "pkg", "index.js"), "x");
    await mkdir(join(root, "正文"));
    await writeFile(join(root, "正文", "第001章.md"), "# 1\n");
    await symlink(join(root, "正文"), join(root, "正文", "loop"));
    await mkdir(join(root, "扫榜", "20261122"), { recursive: true });
    await writeFile(join(root, "扫榜", "20261122", "选题决策.md"), "# 选题\n");
    await mkdir(join(root, "封面"), { recursive: true });
    await writeFile(join(root, "封面", "cover.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await writeFile(join(root, "发布资料-番茄.md"), "# 发布\n");
    await mkdir(join(root, "第二本书", "正文"), { recursive: true });
    await writeFile(join(root, "第二本书", "正文", "第001章.md"), "# 第二本书\n");

    const harness = createHarness(root, makeLocalFs(root));
    const res = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    expect(res.status).toBe(200);
    const payload = JSON.parse(res.body.toString("utf8")) as WorkspacePayload;
    const paths = payload.files.map((file) => file.path);
    expect(paths.some((path) => path.includes("node_modules"))).toBe(false);
    expect(paths).toEqual(expect.arrayContaining([
      "正文/第001章.md",
      "拆文库/样本书/报告.md",
      "扫榜/20261122/选题决策.md",
      "封面/cover.png",
      "发布资料-番茄.md",
      "第二本书/正文/第001章.md"
    ]));
    expect(payload.truncated).toBe(false);
  });

  it("mounts oh-story endpoints on DSH 0.2.2-rc.5 connection.fetch.register, serves static CSS, and avoids duplicate trustedHosts fence", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-conn-fetch-"));
    tempDirs.push(root);
    await mkdir(join(root, "系列", "第一部", "追踪"), { recursive: true });
    await writeFile(join(root, ".active-book"), "系列/第一部\n");
    await writeFile(join(root, "系列", "第一部", "追踪", "_tracking-state.json"), "{broken json");
    await writeFile(join(root, "发布资料.md"), "# 平台发布资料\n");

    const fs = makeLocalFs(root);
    const harness = createHarness(root, fs);

    // All 5 endpoints register on connection.fetch under /api/oh-story/*
    expect([...harness.fetchRoutes.keys()].sort()).toEqual([
      "/api/oh-story/config",
      "/api/oh-story/file",
      "/api/oh-story/media",
      WORKBENCH_CSS_API_PATH,
      "/api/oh-story/workspace"
    ].sort());
    // /api/oh-story/file strictly obeys DSH ConnectionFetchMethod ('GET' | 'HEAD' | 'POST').
    expect(harness.fetchRoutes.get("/api/oh-story/file")?.methods).toEqual(["GET", "POST"]);
    const putFile = await harness.fetchRoutes.get("/api/oh-story/file")!.fetch(
      new Request("http://dsh.internal/api/oh-story/file?sessionId=sess-1&path=%E6%AD%A3%E6%96%87%2F%E7%AC%AC001%E7%AB%A0.md", { method: "PUT" })
    );
    expect(putFile.status).toBe(404);

    // Static CSS route returns minified CSS with ETag, 304, immutable cache when versioned,
    // and no-cache when unversioned or stale-versioned so upgrades never serve stale CSS.
    const cssAsset = await loadWorkbenchStylesheet();
    expect(cssAsset.bytes.byteLength).toBeGreaterThan(1_000);
    const cssRoute = harness.fetchRoutes.get(WORKBENCH_CSS_API_PATH)!;
    const cssRes = await cssRoute.fetch(new Request(`http://dsh.internal${WORKBENCH_CSS_API_PATH}?v=${cssAsset.version}`));
    expect(cssRes.status).toBe(200);
    expect(cssRes.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(cssRes.headers.get("cache-control")).toContain("immutable");
    expect(cssRes.headers.get("etag")).toBe(cssAsset.etag);
    const unversionedCssRes = await cssRoute.fetch(new Request(`http://dsh.internal${WORKBENCH_CSS_API_PATH}`));
    expect(unversionedCssRes.status).toBe(200);
    expect(unversionedCssRes.headers.get("cache-control")).toBe("no-cache");
    expect(unversionedCssRes.headers.get("etag")).toBe(cssAsset.etag);
    const staleVersionCssRes = await cssRoute.fetch(new Request(`http://dsh.internal${WORKBENCH_CSS_API_PATH}?v=stale`));
    expect(staleVersionCssRes.status).toBe(200);
    expect(staleVersionCssRes.headers.get("cache-control")).toBe("no-cache");
    const css304 = await cssRoute.fetch(new Request(`http://dsh.internal${WORKBENCH_CSS_API_PATH}`, {
      headers: { "if-none-match": cssAsset.etag }
    }));
    expect(css304.status).toBe(304);
    expect(css304.headers.get("cache-control")).toBe("no-cache");

    // Index injection emits a document-relative <link id="oh-story-workbench-css"> to api/oh-story/workbench.css.
    const injected: unknown[] = [];
    for (const listener of harness.indexInjectListeners) listener(injected);
    expect(injected).toContainEqual(expect.objectContaining({
      kind: "html",
      placement: "head",
      html: expect.stringContaining(`id="oh-story-workbench-css" rel="stylesheet" href="api/oh-story/workbench.css`)
    }));

    // Remote host admitted by connection.admit succeeds WITHOUT oh-story.trustedHosts duplication,
    // discovers depth-2 .active-book, bare 发布资料.md, and flags multi-book broken _tracking-state.json!
    const wsRoute = harness.fetchRoutes.get("/api/oh-story/workspace")!;
    const remoteWs = await wsRoute.fetch(new Request("http://dsh.internal/api/oh-story/workspace?sessionId=sess-1", {
      headers: { host: "studio.example.com" }
    }));
    expect(remoteWs.status).toBe(200);
    const wsPayload = await remoteWs.json() as WorkspacePayload;
    expect(wsPayload.files.map((f) => f.path)).toEqual(expect.arrayContaining([
      "发布资料.md",
      "系列/第一部/追踪/_tracking-state.json"
    ]));
    expect(wsPayload.metadataErrors).toContain("系列/第一部/追踪/_tracking-state.json 不是有效的 JSON。");
  });

  it("derives Content-Length and Content-Range from actual readByteRange length on short reads and returns 416 on 0 bytes", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-short-range-"));
    tempDirs.push(root);
    await mkdir(join(root, "正文"), { recursive: true });
    await writeFile(join(root, "正文", "clip.mp4"), Buffer.from("0123456789abcdef"));

    // Simulate file shrinking after stat (16B reported by stat, only 3 bytes left at offset 10).
    const shortReadSpy = vi.fn(async () => Buffer.from("abc"));
    const fsShort = makeLocalFs(root, { remote: true, readByteRangeSpy: shortReadSpy });
    const harnessShort = createHarness(root, fsShort);
    const shortRes = await harnessShort.invokeApi(
      "GET",
      `/api/oh-story/media?sessionId=sess-1&path=${encodeURIComponent("正文/clip.mp4")}`,
      { range: "bytes=10-15" }
    );
    expect(shortRes.status).toBe(206);
    expect(shortRes.body.toString("utf8")).toBe("abc");
    expect(String(shortRes.headers["content-length"])).toBe("3");
    expect(shortRes.headers["content-range"]).toBe("bytes 10-12/13");

    // Simulate 0-byte readByteRange return -> 416 Range Not Satisfiable.
    const emptyReadSpy = vi.fn(async () => new Uint8Array(0));
    const fsEmpty = makeLocalFs(root, { remote: true, readByteRangeSpy: emptyReadSpy });
    const harnessEmpty = createHarness(root, fsEmpty);
    const emptyRes = await harnessEmpty.invokeApi(
      "GET",
      `/api/oh-story/media?sessionId=sess-1&path=${encodeURIComponent("正文/clip.mp4")}`,
      { range: "bytes=10-15" }
    );
    expect(emptyRes.status).toBe(416);
  });

  it("sets truncated: true in WorkspacePayload when creative files exceed FILE_LIMIT", async () => {
    const root = "/synthetic-workspace";
    const rootTarget: FsTarget = { targetKey: root as FsTarget["targetKey"], displayPath: root };
    const proseDir: FsTarget = { targetKey: `${root}/正文` as FsTarget["targetKey"], displayPath: `${root}/正文` };
    const entries: FsDirEntry[] = Array.from({ length: 1_005 }, (_, idx) => {
      const name = `第${String(idx + 1).padStart(4, "0")}章.md`;
      const full = `${root}/正文/${name}`;
      return {
        name,
        type: "file",
        target: { targetKey: full as FsTarget["targetKey"], displayPath: full },
        size: 10,
        version: `v${String(idx)}` as FsVersion
      };
    });
    const syntheticFs = {
      resolve: vi.fn(async (path: string, opts?: { readonly cwd?: string }): Promise<FsTarget> => {
        const full = path === root ? root : `${opts?.cwd ?? root}/${path}`;
        return { targetKey: full as FsTarget["targetKey"], displayPath: full };
      }),
      processPath: (t: FsTarget) => t.displayPath,
      contains: (parent: FsTarget, child: FsTarget) => child.displayPath === parent.displayPath || child.displayPath.startsWith(`${parent.displayPath}/`),
      stat: vi.fn(async (t: FsTarget): Promise<FsInfo | undefined> => t.displayPath === proseDir.displayPath
        ? { type: "directory", version: "dir" as FsVersion }
        : undefined),
      lstat: vi.fn(async () => undefined),
      listDir: vi.fn(async (t: FsTarget): Promise<FsDirEntry[]> => t.displayPath === proseDir.displayPath ? entries : []),
      readBytes: vi.fn(async () => new Uint8Array()),
      readByteRange: vi.fn(async () => new Uint8Array())
    } as unknown as FileSystem;

    const harness = createHarness(root, syntheticFs);
    const res = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    expect(res.status).toBe(200);
    const payload = JSON.parse(res.body.toString("utf8")) as WorkspacePayload;
    expect(payload.files).toHaveLength(1_000);
    expect(payload.truncated).toBe(true);
    void rootTarget;
  });

  it("always injects api/oh-story CSS and refuses to cache empty CSS", async () => {
    const root = await mkdtemp(join(tmpdir(), "oh-story-route-hardening-"));
    tempDirs.push(root);

    const harness = createHarness(root, makeLocalFs(root));

    // index-inject always emits canonical api/oh-story/workbench.css.
    const injected: unknown[] = [];
    for (const listener of harness.indexInjectListeners) listener(injected);
    expect(injected).toContainEqual(expect.objectContaining({
      html: expect.stringContaining(`href="api/oh-story/workbench.css`)
    }));

    // loadWorkbenchStylesheet() refuses to cache empty CSS and recovers on the next call.
    resetWorkbenchStylesheetCache();
    try {
      const emptyAsset = await loadWorkbenchStylesheet(async () => "");
      expect(emptyAsset.bytes.byteLength).toBe(0);
      const recoveredAsset = await loadWorkbenchStylesheet();
      expect(recoveredAsset.bytes.byteLength).toBeGreaterThan(1_000);
    } finally {
      resetWorkbenchStylesheetCache();
    }
  });
});

describe("workspace listing matches real fs-local symlink semantics", () => {
  it("lists a symlinked settings folder because fs-local reports the resolved type", async () => {
    const root = await mkdtemp(join(tmpdir(), "dsh-ws-real-"));
    tempDirs.push(root);
    await mkdir(join(root, "wiki-root/raw/book/settings"), { recursive: true });
    await mkdir(join(root, "book"), { recursive: true });
    await writeFile(join(root, "wiki-root/raw/book/settings/premise.md"), "# premise", "utf8");
    await symlink("../wiki-root/raw/book/settings", join(root, "book/settings"), "dir");

    const fs = {
      resolve: vi.fn(async (path: string, opts?: { readonly cwd?: string }): Promise<FsTarget> => {
        const joined = isAbsolute(path) ? resolve(path) : resolve(opts?.cwd ?? root, path);
        const canonical = await realpath(joined).catch(() => joined);
        return { targetKey: canonical as FsTarget["targetKey"], displayPath: canonical };
      }),
      processPath: (target: FsTarget) => target.displayPath,
      contains: (parent: FsTarget, child: FsTarget) => {
        const rel = relative(parent.displayPath, child.displayPath);
        return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
      },
      stat: vi.fn(async (target: FsTarget): Promise<FsInfo | undefined> => stat(target.displayPath).then((info) => ({
        version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion,
        type: info.isFile() ? "file" : info.isDirectory() ? "directory" : "other",
        size: info.size
      }), () => undefined)),
      listDir: vi.fn(async (target: FsTarget): Promise<FsDirEntry[]> => {
        const items = await readdir(target.displayPath, { withFileTypes: true });
        return Promise.all(items.map(async (entry): Promise<FsDirEntry> => {
          const childPath = join(target.displayPath, entry.name);
          const canonical = await realpath(childPath).catch(() => childPath);
          const info = await stat(canonical).catch(() => undefined);
          const type = info?.isFile() ? "file" : info?.isDirectory() ? "directory" : "other";
          return {
            name: entry.name,
            type,
            target: { targetKey: canonical as FsTarget["targetKey"], displayPath: childPath },
            ...(info === undefined ? {} : { size: info.size, version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion })
          };
        }));
      }),
      readBytes: vi.fn(async (target: FsTarget) => readFile(target.displayPath)),
      readByteRange: vi.fn(async (target: FsTarget, range: { offset: number; length: number }) => {
        const all = await readFile(target.displayPath);
        return all.subarray(range.offset, range.offset + range.length);
      })
    } as unknown as FileSystem;

    const harness = createHarness(root, fs);
    const res = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    const payload = JSON.parse(res.body.toString("utf8")) as WorkspacePayload;
    expect(payload.files.map((file) => file.path)).toContain("book/settings/premise.md");
  });
});

describe("workspace book detection accepts traditional-script spec filenames", () => {
  it("detects a book whose settings folder only holds 題材定位.md behind a symlink", async () => {
    const root = await mkdtemp(join(tmpdir(), "dsh-ws-trad-"));
    tempDirs.push(root);
    await mkdir(join(root, "wiki-root/raw/book/settings"), { recursive: true });
    await mkdir(join(root, "book"), { recursive: true });
    await writeFile(join(root, "wiki-root/raw/book/settings/題材定位.md"), "# 題材定位", "utf8");
    await symlink("../wiki-root/raw/book/settings", join(root, "book/settings"), "dir");

    const fs = {
      resolve: vi.fn(async (path: string, opts?: { readonly cwd?: string }): Promise<FsTarget> => {
        const joined = isAbsolute(path) ? resolve(path) : resolve(opts?.cwd ?? root, path);
        const canonical = await realpath(joined).catch(() => joined);
        return { targetKey: canonical as FsTarget["targetKey"], displayPath: canonical };
      }),
      processPath: (target: FsTarget) => target.displayPath,
      contains: (parent: FsTarget, child: FsTarget) => {
        const rel = relative(parent.displayPath, child.displayPath);
        return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
      },
      stat: vi.fn(async (target: FsTarget): Promise<FsInfo | undefined> => stat(target.displayPath).then((info) => ({
        version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion,
        type: info.isFile() ? "file" : info.isDirectory() ? "directory" : "other",
        size: info.size
      }), () => undefined)),
      listDir: vi.fn(async (target: FsTarget): Promise<FsDirEntry[]> => {
        const items = await readdir(target.displayPath, { withFileTypes: true });
        return Promise.all(items.map(async (entry): Promise<FsDirEntry> => {
          const childPath = join(target.displayPath, entry.name);
          const canonical = await realpath(childPath).catch(() => childPath);
          const info = await stat(canonical).catch(() => undefined);
          const type = info?.isFile() ? "file" : info?.isDirectory() ? "directory" : "other";
          return {
            name: entry.name,
            type,
            target: { targetKey: canonical as FsTarget["targetKey"], displayPath: childPath },
            ...(info === undefined ? {} : { size: info.size, version: `${String(info.size)}:${String(info.mtimeMs)}` as FsVersion })
          };
        }));
      }),
      readBytes: vi.fn(async (target: FsTarget) => readFile(target.displayPath)),
      readByteRange: vi.fn(async (target: FsTarget, range: { offset: number; length: number }) => {
        const all = await readFile(target.displayPath);
        return all.subarray(range.offset, range.offset + range.length);
      })
    } as unknown as FileSystem;

    const harness = createHarness(root, fs);
    const res = await harness.invokeApi("GET", "/api/oh-story/workspace?sessionId=sess-1");
    const payload = JSON.parse(res.body.toString("utf8")) as WorkspacePayload;
    expect(payload.files.map((file) => file.path)).toContain("book/settings/題材定位.md");
  });
});
