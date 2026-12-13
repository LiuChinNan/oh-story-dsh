export interface FileTreeInput {
  readonly path: string;
  readonly bytes: number;
}

export interface FileTreeFile {
  readonly kind: "file";
  readonly name: string;
  readonly path: string;
  readonly bytes: number;
}

export interface FileTreeDirectory {
  readonly kind: "directory";
  readonly name: string;
  readonly path: string;
  readonly fileCount: number;
  readonly children: readonly FileTreeNode[];
}

export type FileTreeNode = FileTreeFile | FileTreeDirectory;

interface MutableDirectory {
  readonly name: string;
  readonly path: string;
  readonly directories: Map<string, MutableDirectory>;
  readonly files: FileTreeFile[];
}

function directory(name: string, path: string): MutableDirectory {
  return { name, path, directories: new Map(), files: [] };
}

function compareNames(left: { readonly name: string }, right: { readonly name: string }): number {
  return left.name.localeCompare(right.name, "zh-Hans-CN", { numeric: true });
}

function freezeDirectory(value: MutableDirectory): FileTreeDirectory {
  const directories = [...value.directories.values()].map(freezeDirectory).sort(compareNames);
  const files = [...value.files].sort(compareNames);
  return {
    kind: "directory",
    name: value.name,
    path: value.path,
    fileCount: files.length + directories.reduce((sum, child) => sum + child.fileCount, 0),
    children: [...directories, ...files]
  };
}

export function buildFileTree(files: readonly FileTreeInput[], group: string): readonly FileTreeNode[] {
  const root = directory(group, group);
  for (const file of files) {
    const relative = file.path.startsWith(`${group}/`) ? file.path.slice(group.length + 1) : file.path;
    const segments = relative.split("/").filter((segment) => segment !== "");
    const name = segments.pop();
    if (name === undefined) continue;
    let parent = root;
    for (const segment of segments) {
      const path = `${parent.path}/${segment}`;
      const child = parent.directories.get(segment) ?? directory(segment, path);
      parent.directories.set(segment, child);
      parent = child;
    }
    parent.files.push({ kind: "file", name, path: file.path, bytes: file.bytes });
  }
  return freezeDirectory(root).children;
}

/**
 * Narrow a file tree to paths containing `query` (case-insensitive).
 * A matching directory keeps its whole subtree; a partially matching one keeps
 * only matching descendants and recounts its files. An empty query returns the
 * same tree instance.
 */
export function filterFileTree(nodes: readonly FileTreeNode[], query: string): readonly FileTreeNode[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return nodes;
  const kept: FileTreeNode[] = [];
  for (const node of nodes) {
    if (node.path.toLocaleLowerCase().includes(needle)) {
      kept.push(node);
      continue;
    }
    if (node.kind === "file") continue;
    const children = filterFileTree(node.children, needle);
    if (children.length === 0) continue;
    const fileCount = children.reduce((sum, child) => sum + (child.kind === "file" ? 1 : child.fileCount), 0);
    kept.push({ ...node, fileCount, children });
  }
  return kept;
}
