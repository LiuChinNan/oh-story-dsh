import type { FileSystem, FsInfo, FsTarget, FsVersion } from "@deepseek-ai/dsh-fs";
import { describe, expect, it } from "vitest";
import { assertCreativePath } from "../src/workspace-route.js";
import { mediaMimeTypeForPath, parseByteRange, workspaceMediaResponse, type MediaRealm } from "../src/workspace-media.js";

describe("DSH workspace media boundary", () => {
  it("lets the novel workbench edit a short story's three root files, publish docs, v0.11 dirs, and multi-book layouts", () => {
    for (const name of [
      "正文.md",
      "设定.md",
      "設定.md",
      "小节大纲.md",
      "小節大綱.md",
      "发布资料.md",
      "发布资料-番茄.md",
      "拆文库/样本书/拆文报告.md",
      "扫榜/20261122/选题决策.md",
      "封面/cover.prompt.txt",
      "雪夜渡/正文/第001章.md",
      "雪夜渡/发布资料.md",
      "雪夜渡/发布资料-起点.md",
      "短篇集/正文.md",
      "系列/第一部/正文/第001章.md",
      "追蹤/第001章.md",
      "大綱/卷綱.md",
      "設定/人物.md",
      "a/b/c/d/正文/第001章.md"
    ]) {
      expect(() => { assertCreativePath(name, "text"); }, name).not.toThrow();
    }
    expect(() => { assertCreativePath("a/b/c/d/e/正文/第001章.md", "text"); }).toThrow();
    expect(() => { assertCreativePath("封面/cover.png", "media"); }).not.toThrow();
    expect(() => { assertCreativePath("雪夜渡/封面/cover.png", "media"); }).not.toThrow();
    expect(() => { assertCreativePath("笔记.md", "text"); }).toThrow();
    expect(() => { assertCreativePath("README.md", "text"); }).toThrow();
  });

  it("rejects dot-prefixed segments across all creative roots", () => {
    for (const hidden of [
      "正文/.hidden.md",
      ".env.json",
      "封面/.secret.png",
      "雪夜渡/.story/work/init.json"
    ]) {
      expect(() => { assertCreativePath(hidden, "text"); }, hidden).toThrow();
    }
  });

  it("allows previewable media only inside creator-owned workspace roots", () => {
    expect(() => { assertCreativePath("封面/EP001/制作成果/SHOT-001/job-001.mp4", "media"); }).not.toThrow();
    expect(() => { assertCreativePath("插画/EP001/final.mov", "media"); }).not.toThrow();
    expect(mediaMimeTypeForPath("插画/角色板.WEBP")).toBe("image/webp");
    expect(mediaMimeTypeForPath("插画/对白.wav")).toBe("audio/wav");
    for (const [extension, mime] of [["aac", "audio/aac"], ["flac", "audio/flac"]]) {
      const path = `插画/制作成果/声音参考/林舟.${extension}`;
      expect(() => { assertCreativePath(path, "media"); }).not.toThrow();
      expect(mediaMimeTypeForPath(path)).toBe(mime);
      expect(() => { assertCreativePath(path, "text"); }).toThrow();
      expect(() => { assertCreativePath(`private/林舟.${extension}`, "media"); }).toThrow();
    }
    expect(() => { assertCreativePath("封面/sources/input.mkv", "media"); }).not.toThrow();
    expect(mediaMimeTypeForPath("封面/sources/input.mkv")).toBe("video/x-matroska");
  });

  it("rejects traversal, external roots and executable or text masquerading as media", () => {
    for (const path of [
      "封面/../secret.mp4",
      "/封面/output.mp4",
      "private/output.mp4",
      "封面/run.sh",
      "封面/分镜.md"
    ]) {
      expect(() => { assertCreativePath(path, "media"); }).toThrow();
    }
    expect(mediaMimeTypeForPath("封面/run.sh")).toBeUndefined();
  });

  it("parses browser byte ranges without buffering assumptions", () => {
    expect(parseByteRange(undefined, 1_000)).toBeUndefined();
    expect(parseByteRange("bytes=100-199", 1_000)).toEqual({ start: 100, end: 199 });
    expect(parseByteRange("bytes=900-", 1_000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=-100", 1_000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=-4000", 1_000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange("bytes=100-4000", 1_000)).toEqual({ start: 100, end: 999 });
  });

  it("distinguishes an unsatisfiable range from one this server does not support", () => {
    expect(parseByteRange("bytes=1000-", 1_000)).toBeNull();
    expect(parseByteRange("bytes=-0", 1_000)).toBeNull();
    expect(parseByteRange("bytes=0-", 0)).toBeNull();
    // RFC 9110 14.2: unparseable or unsupported Range headers are ignored, never answered with 416.
    expect(parseByteRange("bytes=0-1,3-4", 1_000)).toBeUndefined();
    expect(parseByteRange("items=0-1", 1_000)).toBeUndefined();
    expect(parseByteRange("bytes=9-4", 1_000)).toBeUndefined();
  });
});

describe("workspaceMediaResponse", () => {
  const bytes = new TextEncoder().encode("hello world");

  function realm(): MediaRealm {
    return {
      root: "/root" as unknown as FsTarget,
      fs: {
        processPath: (target: FsTarget) => String(target),
        readBytes: async () => bytes
      } as unknown as FileSystem
    };
  }

  function info(size: number | undefined): FsInfo {
    return { version: "v1" as FsVersion, type: "file", ...(size === undefined ? {} : { size }) };
  }

  const target = "/root/a.txt" as unknown as FsTarget;
  const signal = new AbortController().signal;

  it("serves a full response and a HEAD without a body", async () => {
    const full = await workspaceMediaResponse("GET", undefined, realm(), target, info(bytes.byteLength), "text/plain", signal);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-length")).toBe("11");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(await full.text()).toBe("hello world");

    const head = await workspaceMediaResponse("HEAD", undefined, realm(), target, info(bytes.byteLength), "text/plain", signal);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("answers a range with 206 and an unsatisfiable range with 416", async () => {
    const partial = await workspaceMediaResponse("GET", "bytes=0-4", realm(), target, info(bytes.byteLength), "text/plain", signal);
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 0-4/11");
    expect(await partial.text()).toBe("hello");

    const unsatisfiable = await workspaceMediaResponse("GET", "bytes=20-", realm(), target, info(bytes.byteLength), "text/plain", signal);
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get("content-range")).toBe("bytes */11");
  });

  it("rejects an oversized fallback read with 413", async () => {
    await expect(workspaceMediaResponse("GET", undefined, realm(), target, info(bytes.byteLength), "text/plain", signal, {}, 5))
      .rejects.toMatchObject({ status: 413 });
  });

  it("falls back to readBytes when the backend reports no size", async () => {
    const response = await workspaceMediaResponse("GET", undefined, realm(), target, info(undefined), "text/plain", signal);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("hello world");
  });
});
