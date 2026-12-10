import { describe, expect, it } from "vitest";
import {
  SHORT_STORY_FILE_FAMILIES,
  STORY_DIRECTORY_FAMILIES,
  type ShortStoryFileFamily,
  type StoryDirectoryFamily
} from "../src/creative-paths.js";
import {
  SHORT_FILE_METADATA,
  STORY_GROUP_METADATA,
  STORY_GROUP_ORDER,
  directoryLabel,
  isAuxiliaryGroup,
  shortFileLabel,
  storyGroupRank
} from "../src/client/workbench-catalog.js";

describe("workbench catalog", () => {
  it("lists every directory alias exactly once", () => {
    for (const spellings of Object.values(STORY_DIRECTORY_FAMILIES)) {
      for (const alias of spellings) {
        expect(STORY_GROUP_ORDER.filter((name) => name === alias), alias).toHaveLength(1);
      }
    }
  });

  it("ranks core groups before multi-book folders and auxiliary groups last", () => {
    expect(storyGroupRank("正文")).toBeLessThan(storyGroupRank("我的书"));
    expect(storyGroupRank("我的书")).toBeLessThan(storyGroupRank("插画"));
    for (const alias of ["插画", "插圖", "illustrations", "references", "参考资料"]) {
      expect(isAuxiliaryGroup(alias), alias).toBe(true);
    }
    expect(isAuxiliaryGroup("正文")).toBe(false);
    expect(isAuxiliaryGroup("chapters")).toBe(false);
  });

  it("labels every alias from the metadata tables", () => {
    for (const [family, spellings] of Object.entries(STORY_DIRECTORY_FAMILIES)) {
      for (const alias of spellings) {
        expect(directoryLabel(alias), alias).toBe(STORY_GROUP_METADATA[family as StoryDirectoryFamily].label);
      }
    }
    for (const [family, spellings] of Object.entries(SHORT_STORY_FILE_FAMILIES)) {
      for (const alias of spellings) {
        expect(shortFileLabel(alias), alias).toBe(SHORT_FILE_METADATA[family as ShortStoryFileFamily].label);
      }
    }
  });
});
