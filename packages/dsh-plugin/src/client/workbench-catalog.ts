import {
  STORY_DIRECTORY_FAMILIES,
  shortStoryFileFamily,
  storyDirectoryFamily,
  type ShortStoryFileFamily,
  type StoryDirectoryFamily
} from "../creative-paths.js";

/** Pseudo group that holds the short-story root files. */
export const SHORT_FILE_GROUP = "短篇";

export interface WorkbenchGroupMetadata {
  /** Human-facing group label. */
  readonly label: string;
  /** Sort order; lower comes first. */
  readonly order: number;
  /** Auxiliary groups sort after multi-book folders. */
  readonly auxiliary?: boolean;
}

/** One row per story directory family: label, order, and auxiliary placement. */
export const STORY_GROUP_METADATA: Readonly<Record<StoryDirectoryFamily, WorkbenchGroupMetadata>> = {
  chapters: { label: "小说正文", order: 1 },
  outline: { label: "大纲规划", order: 2 },
  settings: { label: "小说设定", order: 3 },
  tracking: { label: "状态追踪", order: 4 },
  deconstructions: { label: "拆文分析", order: 5, auxiliary: true },
  scans: { label: "榜单分析", order: 6, auxiliary: true },
  covers: { label: "封面设计", order: 7, auxiliary: true },
  illustrations: { label: "插图", order: 8, auxiliary: true },
  benchmarks: { label: "对标资料", order: 9, auxiliary: true },
  references: { label: "参考资料", order: 10, auxiliary: true }
};

export interface ShortFileMetadata {
  readonly label: string;
  readonly order: number;
}

/** One row per short-story root file family. */
export const SHORT_FILE_METADATA: Readonly<Record<ShortStoryFileFamily, ShortFileMetadata>> = {
  manuscript: { label: "小说正文", order: 0 },
  sections: { label: "大纲规划", order: 1 },
  settings: { label: "小说设定", order: 2 },
  characters: { label: "角色表", order: 3 }
};

/** Story workbench group order, derived from the metadata tables. */
export const STORY_GROUP_ORDER: readonly string[] = [
  SHORT_FILE_GROUP,
  ...Object.entries(STORY_GROUP_METADATA)
    .sort(([, left], [, right]) => left.order - right.order)
    .flatMap(([family]) => STORY_DIRECTORY_FAMILIES[family as StoryDirectoryFamily])
];

/** Whether a group name is one of the auxiliary directories. */
export function isAuxiliaryGroup(name: string): boolean {
  const family = storyDirectoryFamily(name);
  return family !== undefined && STORY_GROUP_METADATA[family].auxiliary === true;
}

/**
 * Rank a group name: core groups in metadata order, then multi-book folders,
 * then auxiliary groups.
 */
export function storyGroupRank(name: string): number {
  const index = STORY_GROUP_ORDER.indexOf(name);
  const firstAuxiliary = STORY_GROUP_ORDER.findIndex(isAuxiliaryGroup);
  const multiBook = firstAuxiliary < 0 ? STORY_GROUP_ORDER.length : firstAuxiliary;
  if (index < 0) return multiBook;
  return isAuxiliaryGroup(name) ? index + 1 : index;
}

/** Label for a story directory alias, or `undefined` for a non-directory. */
export function directoryLabel(name: string): string | undefined {
  const family = storyDirectoryFamily(name);
  return family === undefined ? undefined : STORY_GROUP_METADATA[family].label;
}

/** Label for a short-story root file alias, or `undefined` for a non-root-file. */
export function shortFileLabel(name: string): string | undefined {
  const family = shortStoryFileFamily(name);
  return family === undefined ? undefined : SHORT_FILE_METADATA[family].label;
}
