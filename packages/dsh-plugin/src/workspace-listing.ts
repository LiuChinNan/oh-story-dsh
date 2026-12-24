import type { FsDirEntry, FsTarget } from "@deepseek-ai/dsh-fs";
import {
  BOOK_MARKER_DIRECTORIES,
  CREATIVE_DIRECTORIES,
  editableCreativePath,
  isPublishRootFile,
  isStoryDirectory,
  isTrackingStatePath,
  MAX_BOOK_PREFIX_DEPTH,
  pathExtension,
  ROOT_FILES,
  safeRelativePath,
  SETTINGS_PREMISE_FILES,
  SHORT_STORY_FILE_FAMILIES,
  SHORT_STORY_FILE_SET,
  SKIPPED_SCAN_DIRECTORIES,
  STORY_DIRECTORY_FAMILIES
} from "./creative-paths.js";
import type { WorkspaceFile } from "./plugin-contract.js";
import {
  creativeTarget,
  readVersionedFile,
  workspaceText,
  type WorkspaceRealm
} from "./workspace-fs.js";
import { MEDIA_TYPES } from "./workspace-media.js";

const FILE_LIMIT = 1_000;
const MAX_WALK_DEPTH = 20;

export interface WorkspaceListing {
  readonly files: readonly WorkspaceFile[];
  readonly truncated: boolean;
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
  const longDirs = BOOK_MARKER_DIRECTORIES;
  const shortBodies = SHORT_STORY_FILE_FAMILIES.manuscript;
  if (longDirs.some((name) => dirs.has(name)) || shortBodies.some((name) => files.has(name))) return true;
  const shortSettings = SHORT_STORY_FILE_FAMILIES.settings;
  const shortOutlines = SHORT_STORY_FILE_FAMILIES.sections;
  if (shortSettings.some((name) => files.has(name)) && shortOutlines.some((name) => files.has(name))) return true;
  const settingsDir = STORY_DIRECTORY_FAMILIES.settings.find((name) => dirs.has(name));
  if (settingsDir !== undefined) {
    const settingTarget = entries.find((entry) => entry.type === "directory" && entry.name === settingsDir)?.target;
    if (settingTarget !== undefined) {
      const settingEntries = await realm.fs.listDir(settingTarget, signal).catch(() => []);
      if (settingEntries.some((entry) => entry.type === "file" && SETTINGS_PREMISE_FILES.includes(entry.name))) return true;
    }
  }
  return false;
}

export async function listWorkspaceFiles(realm: WorkspaceRealm, signal?: AbortSignal): Promise<WorkspaceListing> {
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

  // Discover multi-book novel subdirectories ({book}/{story directory}/ etc., plus .active-book up to MAX_BOOK_PREFIX_DEPTH).
  const bookRoots = new Set<string>();
  const activeBookRaw = await workspaceText(realm, ".active-book", 4_096, signal).catch(() => undefined);
  const activeBookLine = activeBookRaw?.split(/\r?\n/u).map((line) => line.trim()).find((line) => line !== "");
  const activeBook = activeBookLine?.replaceAll("\\", "/").replace(/^(?:\.\/)+/u, "").replace(/\/+$/u, "");
  if (activeBook !== undefined && activeBook !== "" && safeRelativePath(activeBook)) {
    const parts = activeBook.split("/");
    if (
      parts.length <= MAX_BOOK_PREFIX_DEPTH
      && !parts.some((segment) => SKIPPED_SCAN_DIRECTORIES.has(segment) || isStoryDirectory(segment))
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
    } else if (!isStoryDirectory(entry.name)) {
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
    for (const entry of bookEntries) {
      if (truncated) break;
      if (entry.name.startsWith(".") || SKIPPED_SCAN_DIRECTORIES.has(entry.name) || !realm.fs.contains(realm.root, entry.target)) continue;
      const childPath = `${book}/${entry.name}`;
      const childDirectory = entry.type === "directory" ? entry.target : entry.type === "file" ? undefined : await directoryEntryTarget(realm, entry, signal);
      if (childDirectory !== undefined && isStoryDirectory(entry.name)) {
        await walk(childPath, childDirectory, 2);
      } else if (entry.type === "file" && (SHORT_STORY_FILE_SET.has(entry.name) || isPublishRootFile(entry.name))) {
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

export async function trackingMetadataError(
  realm: WorkspaceRealm,
  files: readonly WorkspaceFile[],
  path: string,
  maxBytes: number,
  signal?: AbortSignal
): Promise<string | undefined> {
  if (!files.some((file) => file.path === path)) return undefined;
  try {
    const target = await creativeTarget(realm, path, "text", signal);
    JSON.parse((await readVersionedFile(realm.fs, target, maxBytes, signal)).content);
    return undefined;
  } catch (error) {
    return error instanceof SyntaxError ? `${path} 不是有效的 JSON。` : `${path} 暂时无法读取。`;
  }
}

export function trackingStatePaths(files: readonly WorkspaceFile[]): readonly string[] {
  return files.map((file) => file.path).filter(isTrackingStatePath);
}
