import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { FileSystem, FsInfo, FsTarget, FsVersion } from "@deepseek-ai/dsh-fs";
import type { SandboxPolicyService } from "@deepseek-ai/dsh-sandbox-policy";
import { SessionId } from "@deepseek-ai/dsh-session";
import {
  creativeRootDirectory,
  editableCreativePath,
  isCreativeRootPath,
  pathExtension,
  safeRelativePath
} from "./creative-paths.js";
import { MEDIA_TYPES } from "./workspace-media.js";
import { WorkspaceHttpError } from "./workspace-errors.js";

/** One session-scoped workspace root and the DSH services that enforce it. */
export interface WorkspaceRealm {
  readonly sessionId: string;
  readonly agent: Agent;
  readonly fs: FileSystem;
  readonly sandboxPolicy: SandboxPolicyService;
  readonly cwd: string;
  readonly root: FsTarget;
}

export interface ReadFileResult {
  readonly content: string;
  readonly bytes: number;
  readonly version: FsVersion;
}

export function assertCreativePath(path: string, kind: "text" | "media"): void {
  if (kind === "text" ? !editableCreativePath(path) : !MEDIA_TYPES.has(pathExtension(path))) {
    throw new WorkspaceHttpError(415, kind === "text" ? "工作台不支持编辑该文件类型。" : "目标不是受支持的媒体文件。");
  }
  if (!safeRelativePath(path) || !isCreativeRootPath(path)) {
    throw new WorkspaceHttpError(403, "文件路径不在创作工作台中。");
  }
}

export async function workspaceRealmForSession(context: Context, rawId: string, signal?: AbortSignal): Promise<WorkspaceRealm> {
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

export async function creativeTarget(realm: WorkspaceRealm, path: string, kind: "text" | "media" = "text", signal?: AbortSignal): Promise<FsTarget> {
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

export function requireRegularFile(info: FsInfo | undefined): FsInfo {
  if (info === undefined) throw new WorkspaceHttpError(404, "文件不存在。");
  if (info.type !== "file") throw new WorkspaceHttpError(415, "目标不是可编辑的普通文件。");
  return info;
}

/** Read bytes and a matching opaque version, retrying if a writer wins the read window. */
export async function readVersionedFile(fs: FileSystem, target: FsTarget, maxBytes: number, signal?: AbortSignal): Promise<ReadFileResult> {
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

export async function workspaceText(realm: WorkspaceRealm, path: string, maxBytes: number, signal?: AbortSignal): Promise<string | undefined> {
  const target = await realm.fs.resolve(path, signal === undefined ? { cwd: realm.cwd } : { cwd: realm.cwd, signal });
  if (!realm.fs.contains(realm.root, target) || (await realm.fs.stat(target, signal))?.type !== "file") return undefined;
  return (await readVersionedFile(realm.fs, target, maxBytes, signal)).content;
}
