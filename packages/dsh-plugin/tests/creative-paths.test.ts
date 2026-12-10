import { describe, expect, it } from "vitest";
import {
  BOOK_DIRECTORY_FAMILIES,
  BOOK_MARKER_DIRECTORIES,
  CREATIVE_DIRECTORIES,
  EDITABLE_EXTENSIONS,
  SHORT_STORY_FILE_FAMILIES,
  SHORT_STORY_FILES,
  SHORT_STORY_FILE_SET,
  STORY_DIRECTORY_FAMILIES,
  creativeRootDirectory,
  creativeRootForPath,
  editableCreativePath,
  isCreativeRootPath,
  isMultiBookStoryPath,
  isPublishRootFile,
  isStoryDirectory,
  isTrackingPath,
  isTrackingStatePath,
  lastPathSegment,
  resolveRelativeSegments,
  shortStoryFileFamily,
  storyDirectoryFamily
} from "../src/creative-paths.js";

describe("creative paths: English story layout", () => {
  it("recognizes multi-book paths under the English directories", () => {
    expect(isMultiBookStoryPath("我的书/settings/premise.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/outline/chapter-001.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/chapters/第001章_开局.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/tracking/_tracking-state.json")).toBe(true);
    expect(isMultiBookStoryPath("我的书/benchmarks/对标书/拆文报告.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/notes/x.md")).toBe(false);
  });

  it("keeps accepting the legacy Chinese directories", () => {
    expect(isMultiBookStoryPath("我的书/设定/题材定位.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/大纲/细纲_第001章.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/正文/第001章.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/追踪/_tracking-state.json")).toBe(true);
  });

  it("resolves the creative root of a chapter and of a spec file", () => {
    expect(creativeRootDirectory("我的书/chapters/第001章.md")).toBe("我的书/chapters");
    expect(creativeRootDirectory("chapters/第001章.md")).toBe("chapters");
    expect(creativeRootDirectory("我的书/settings/premise.md")).toBe("我的书/settings");
    expect(creativeRootDirectory("我的书/封面/a.png")).toBe("我的书/封面");
  });

  it("treats the English directories as creative roots", () => {
    for (const dir of ["chapters", "outline", "settings", "tracking", "benchmarks", "deconstructions"]) {
      expect(isCreativeRootPath(`${dir}/x.md`)).toBe(true);
      expect(isStoryDirectory(dir)).toBe(true);
    }
    expect(isStoryDirectory("正文")).toBe(true);
    expect(isStoryDirectory("notes")).toBe(false);
  });

  it("lists short-story root files in both spellings", () => {
    for (const name of ["manuscript.md", "settings.md", "sections.md", "正文.md", "设定.md", "小节大纲.md"]) {
      expect(SHORT_STORY_FILE_SET.has(name)).toBe(true);
      expect([...SHORT_STORY_FILES]).toContain(name);
    }
    expect(isMultiBookStoryPath("我的书/manuscript.md")).toBe(true);
    expect(isMultiBookStoryPath("我的书/settings.md")).toBe(true);
  });

  it("keeps publish artifacts and editability rules", () => {
    expect(isPublishRootFile("发布资料.md")).toBe(true);
    expect(editableCreativePath("chapters/第001章.md")).toBe(true);
    expect(editableCreativePath("chapters/cover.png")).toBe(false);
    expect(CREATIVE_DIRECTORIES).toContain("chapters");
    expect(CREATIVE_DIRECTORIES).toContain("deconstructions");
  });

  it("exposes one creative-root rule for path matching and for resolved targets", () => {
    for (const path of ["我的书/正文/第001章.md", "正文.md", "发布资料-番茄.md", "a/b/c/d/大纲/x.md"]) {
      expect(creativeRootForPath(path)).toBe(creativeRootDirectory(path));
      expect(isCreativeRootPath(path)).toBe(true);
    }
    expect(creativeRootForPath("正文.md")).toBe("");
    expect(creativeRootForPath("笔记.md")).toBeUndefined();
    // Only the resolved-target view rejects unsafe paths; matching alone does not.
    expect(creativeRootForPath("../正文/逃逸.md")).toBe("../正文");
    expect(creativeRootDirectory("../正文/逃逸.md")).toBeUndefined();
  });

  it("shares one Tracking vocabulary between directory detection and state-file reads", () => {
    expect(isTrackingPath("tracking/context.md")).toBe(true);
    expect(isTrackingPath("追踪/records/第1章.md")).toBe(true);
    expect(isTrackingPath("我的书/tracking/context.md")).toBe(true);
    expect(isTrackingPath("正文/第1章.md")).toBe(false);
    expect(isTrackingStatePath("tracking/_tracking-state.json")).toBe(true);
    expect(isTrackingStatePath("我的书/追踪/_tracking-state.json")).toBe(true);
    expect(isTrackingStatePath("tracking/context.md")).toBe(false);
    expect(isTrackingStatePath("_tracking-state.json")).toBe(false);
  });

  it("resolves dot segments identically for source paths and workspace-relative paths", () => {
    expect(resolveRelativeSegments(["a", ".", "b", "..", "c"])).toEqual(["a", "c"]);
    expect(resolveRelativeSegments(["", "a"])).toEqual(["a"]);
    expect(resolveRelativeSegments(["a", ".."])).toEqual([]);
    expect(resolveRelativeSegments(["..", "a"])).toBeUndefined();
  });

  it("accepts every declared directory and short-file alias in listing and editing", () => {
    for (const spellings of Object.values(STORY_DIRECTORY_FAMILIES)) {
      for (const name of spellings) {
        expect(isStoryDirectory(name), name).toBe(true);
        expect(isCreativeRootPath(`${name}/sample.md`), name).toBe(true);
        expect(storyDirectoryFamily(name), name).toBeDefined();
      }
    }
    for (const spellings of Object.values(SHORT_STORY_FILE_FAMILIES)) {
      for (const name of spellings) {
        expect(SHORT_STORY_FILE_SET.has(name), name).toBe(true);
        expect(isCreativeRootPath(name), name).toBe(true);
        expect(isMultiBookStoryPath(`我的书/${name}`), name).toBe(true);
        expect(shortStoryFileFamily(name), name).toBeDefined();
      }
    }
  });

  it("derives every book marker from the canonical directory families", () => {
    for (const family of BOOK_DIRECTORY_FAMILIES) {
      for (const alias of STORY_DIRECTORY_FAMILIES[family]) {
        expect(BOOK_MARKER_DIRECTORIES, alias).toContain(alias);
        expect(isStoryDirectory(alias), alias).toBe(true);
      }
    }
  });

  it("shares one editable-extension table", () => {
    for (const extension of Object.values(EDITABLE_EXTENSIONS)) {
      expect(editableCreativePath(`正文/a${extension}`), extension).toBe(true);
    }
    expect(editableCreativePath("正文/a.exe")).toBe(false);
  });

  it("defines one last-segment rule, including empty segments", () => {
    expect(lastPathSegment("a/b/c.md")).toBe("c.md");
    expect(lastPathSegment("a\\b\\c.md")).toBe("c.md");
    expect(lastPathSegment("a/b/")).toBe("b");
    expect(lastPathSegment("")).toBe("");
    expect(lastPathSegment("/")).toBe("");
  });
});
