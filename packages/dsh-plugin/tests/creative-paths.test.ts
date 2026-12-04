import { describe, expect, it } from "vitest";
import {
  CREATIVE_DIRECTORIES,
  SHORT_STORY_FILES,
  SHORT_STORY_FILE_SET,
  creativeRootDirectory,
  editableCreativePath,
  isCreativeRootPath,
  isMultiBookStoryPath,
  isPublishRootFile,
  isStoryDirectory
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
});
