import { describe, expect, it } from "vitest";
import { buildFileTree, filterFileTree } from "../src/client/file-tree.js";

describe("file tree", () => {
  it("preserves arbitrarily deep project directories", () => {
    const tree = buildFileTree([
      { path: "剧集/EP001/screenplay.md", bytes: 120 },
      { path: "剧集/EP001/分镜/shots.jsonl", bytes: 240 },
      { path: "剧集/EP002/screenplay.md", bytes: 100 }
    ], "剧集");

    expect(tree).toEqual([
      {
        kind: "directory",
        name: "EP001",
        path: "剧集/EP001",
        fileCount: 2,
        children: [
          {
            kind: "directory",
            name: "分镜",
            path: "剧集/EP001/分镜",
            fileCount: 1,
            children: [{ kind: "file", name: "shots.jsonl", path: "剧集/EP001/分镜/shots.jsonl", bytes: 240 }]
          },
          { kind: "file", name: "screenplay.md", path: "剧集/EP001/screenplay.md", bytes: 120 }
        ]
      },
      {
        kind: "directory",
        name: "EP002",
        path: "剧集/EP002",
        fileCount: 1,
        children: [{ kind: "file", name: "screenplay.md", path: "剧集/EP002/screenplay.md", bytes: 100 }]
      }
    ]);
  });

  it("keeps group-level files such as short-drama.json", () => {
    expect(buildFileTree([{ path: "short-drama.json", bytes: 42 }], "项目")).toEqual([
      { kind: "file", name: "short-drama.json", path: "short-drama.json", bytes: 42 }
    ]);
  });
});

describe("filterFileTree", () => {
  const tree = buildFileTree([
    { path: "剧集/EP001/screenplay.md", bytes: 120 },
    { path: "剧集/EP001/分镜/shots.jsonl", bytes: 240 },
    { path: "剧集/EP002/screenplay.md", bytes: 100 }
  ], "剧集");

  it("returns the same tree for an empty query", () => {
    expect(filterFileTree(tree, "")).toBe(tree);
    expect(filterFileTree(tree, "   ")).toBe(tree);
  });

  it("keeps only matching files and their ancestors", () => {
    expect(filterFileTree(tree, "shot")).toEqual([
      {
        kind: "directory",
        name: "EP001",
        path: "剧集/EP001",
        fileCount: 1,
        children: [
          {
            kind: "directory",
            name: "分镜",
            path: "剧集/EP001/分镜",
            fileCount: 1,
            children: [{ kind: "file", name: "shots.jsonl", path: "剧集/EP001/分镜/shots.jsonl", bytes: 240 }]
          }
        ]
      }
    ]);
  });

  it("keeps a whole directory when the directory itself matches", () => {
    const kept = filterFileTree(tree, "ep002");
    expect(kept).toHaveLength(1);
    expect(kept[0]?.kind).toBe("directory");
    if (kept[0]?.kind === "directory") {
      expect(kept[0].fileCount).toBe(1);
      expect(kept[0].children).toHaveLength(1);
    }
  });

  it("returns nothing when no path matches", () => {
    expect(filterFileTree(tree, "nope")).toEqual([]);
  });
});
