import { createReadStream } from "node:fs";
import { realpath as nodeRealpath, stat as nodeStat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { FileSystem, FsInfo, FsTarget } from "@deepseek-ai/dsh-fs";
import { isStrictlyInside } from "./path-utils.js";
import { WorkspaceHttpError } from "./workspace-errors.js";

export const MEDIA_TYPES: ReadonlyMap<string, string> = new Map([
  [".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".webp", "image/webp"], [".gif", "image/gif"],
  [".mp4", "video/mp4"], [".webm", "video/webm"], [".mov", "video/quicktime"], [".mkv", "video/x-matroska"],
  [".mp3", "audio/mpeg"], [".wav", "audio/wav"], [".m4a", "audio/mp4"], [".aac", "audio/aac"], [".flac", "audio/flac"]
]);
const MEDIA_MAX_BYTES = 256 * 1_024 * 1_024;

export function mediaMimeTypeForPath(path: string): string | undefined {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? undefined : MEDIA_TYPES.get(path.slice(dot).toLowerCase());
}

/** The part of a workspace realm media streaming needs; a full realm satisfies it. */
export interface MediaRealm {
  readonly fs: FileSystem;
  readonly root: FsTarget;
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

/** RFC 9110 416 for a well-formed but unsatisfiable range; `undefined` means the total is unknown. */
function rangeNotSatisfiableResponse(
  totalSize: number | undefined,
  extraHeaders: Readonly<Record<string, string | number>> = {}
): Response {
  return new Response(null, {
    status: 416,
    headers: stringifyHeaders({
      "content-range": totalSize === undefined ? "bytes */*" : `bytes */${String(totalSize)}`,
      "cache-control": "no-store",
      ...extraHeaders
    })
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
    return rangeNotSatisfiableResponse(bytes.byteLength, extraHeaders);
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
async function hostWorkspaceFile(realm: MediaRealm, target: FsTarget, expectedSize: number): Promise<string | undefined> {
  const [root, path] = await Promise.all([
    nodeRealpath(realm.fs.processPath(realm.root)),
    nodeRealpath(realm.fs.processPath(target))
  ]);
  if (!isStrictlyInside(root, path)) return undefined;
  const local = await nodeStat(path);
  return local.isFile() && local.size === expectedSize ? path : undefined;
}

export async function workspaceMediaResponse(
  method: string,
  rangeHeader: string | undefined,
  realm: MediaRealm,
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
      return rangeNotSatisfiableResponse(expectedSize, extraHeaders);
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
        return rangeNotSatisfiableResponse(undefined, extraHeaders);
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
