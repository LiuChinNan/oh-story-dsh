'use strict';

/**
 * layout-shape.js — the on-disk shape data: directory families, spec-file names,
 * numbered-name templates and the workbench projection.
 *
 * This module knows names only; it never touches the filesystem. `layout.js`
 * re-exports it, and `layout-resolver.js` turns it into paths.
 * Contract: ../references/artifact-layout.md
 */

const SCHEMA_VERSION = 1;
const CANONICAL_LAYOUT = 'en';
const SPEC_LANGUAGES = Object.freeze(['en', 'zh-CN', 'zh-TW']);
const DEFAULT_SPEC_LANGUAGE = 'zh-CN';
const DEFAULT_SPEC_FILE_NAMES = 'en';

// Index 0 is the write name; the rest are read-only legacy names.
const BOOK_DIRS = Object.freeze({
  settings: ['settings', '設定', '设定'],
  outline: ['outline', '大綱', '大纲'],
  chapters: ['chapters', '正文'],
  benchmarks: ['benchmarks', '對標', '对标'],
  tracking: ['tracking', '追蹤', '追踪'],
  story: ['.story'],
});

const WORKSPACE_DIRS = Object.freeze({
  deconstructions: ['deconstructions', '拆文庫', '拆文库'],
  story: ['.story'],
});

// Keys use "<parent>.<child>"; the parent key is resolved first.
const SUB_DIRS = Object.freeze({
  'settings.characters': ['characters', '角色'],
  'settings.factions': ['factions', '勢力', '势力'],
  'settings.world': ['world', '世界觀', '世界观'],
  'settings.cultures': ['cultures'],
  'settings.dictions': ['dictions'],
  'settings.titles': ['titles'],
  'settings.religions': ['religions'],
  'tracking.records': ['records', '逐章記錄', '逐章记录'],
  'tracking.characters': ['characters', '角色狀態', '角色状态'],
  'tracking.factions': ['factions', '勢力', '势力'],
  'tracking.world': ['world', '世界觀', '世界观'],
  'tracking.religions': ['religions'],
  'tracking.timeline': ['timeline', '時間線', '时间线'],
  'tracking.personal': ['personal'],
  'story.outlineNotes': ['outline-notes', '排綱筆記', '排纲笔记'],
  'story.authorMemory': ['author-memory', '作者記憶', '作者记忆'],
  'story.storySim': ['story-sim', '模擬資料', '模拟数据'],
  'story.work': ['work'],
});

const SPEC_FILES = Object.freeze({
  premise: { dir: 'settings', names: { en: 'premise.md', 'zh-CN': '题材定位.md', 'zh-TW': '題材定位.md' } },
  synopsis: { dir: 'settings', names: { en: 'synopsis.md', 'zh-CN': '全书梗概.md', 'zh-TW': '全書梗概.md' } },
  relationships: { dir: 'settings', names: { en: 'relationships.md', 'zh-CN': '关系.md', 'zh-TW': '關係.md' } },
  style: { dir: 'settings', names: { en: 'style.md', 'zh-CN': '文风.md', 'zh-TW': '文風.md' } },
  visualAssets: { dir: 'settings', names: { en: 'visual-assets.md', 'zh-CN': '视觉设定.md', 'zh-TW': '視覺設定.md' } },
  visualPrompts: { dir: 'settings', names: { en: 'visual-prompts.md', 'zh-CN': '图片提示词.md', 'zh-TW': '圖片提示詞.md' } },
  outline: { dir: 'outline', names: { en: 'outline.md', 'zh-CN': '大纲.md', 'zh-TW': '大綱.md' } },
  trackingState: { dir: 'tracking', names: { en: '_tracking-state.json', 'zh-CN': '_tracking-state.json', 'zh-TW': '_tracking-state.json' } },
});

// Deconstruction (拆文) artifacts live under deconstructions/{book}/ and are produced by the
// analyze skills; they are a different tree from a book folder but follow the same rules.
const DECONSTRUCTION_DIRS = Object.freeze({
  source: ['source', '原文'],
  chapters: ['chapters', '章節', '章节'],
  plot: ['plot', '劇情', '剧情'],
  characters: ['characters', '角色'],
  settings: ['settings', '設定', '设定'],
  relations: ['relations', '人物關係圖', '人物关系图'],
  cache: ['_analysis_cache'],
});

const DECONSTRUCTION_FILES = Object.freeze({
  report: ['report.md', '拆文報告.md', '拆文报告.md'],
  summary: ['summary.md', '概要.md'],
  preview: ['preview.md', '快速預覽.md', '快速预览.md'],
  style: ['style.md', '文風.md', '文风.md'],
  plotPoints: ['plot-points.md', '情節節點.md', '情节节点.md'],
  craft: ['craft.md', '寫作手法.md', '写作手法.md'],
  meta: ['_meta.json'],
  progress: ['_progress.md'],
  chapterIndex: ['chapter_index.csv'],
});

const BENCHMARK_DIRS = Object.freeze({
  chapters: ['chapters', '章節', '章节'],
  plot: ['plot', '劇情', '剧情'],
  characters: ['characters', '角色'],
  settings: ['settings', '設定', '设定'],
});

const BENCHMARK_FILES = Object.freeze({
  style: ['style.md', '文風.md', '文风.md'],
  report: ['report.md', '拆文報告.md', '拆文报告.md'],
});

const SHORT_FILES = Object.freeze({
  manuscript: ['manuscript.md', '正文.md'],
  settings: ['settings.md', '設定.md', '设定.md', '題材與大綱.md', '题材与大纲.md'],
  sections: ['sections.md', '小節大綱.md', '小节大纲.md'],
  characters: ['characters.md', '人物表.md'],
});

// Directories only the DSH workbench reads. They live here so the plugin's
// creative-paths.ts can be generated from this file instead of hand-kept in two.
const WORKBENCH_EXTRA_DIRS = Object.freeze({
  references: ['references', '参考资料'],
  scans: ['scans', '扫榜'],
  covers: ['covers', '封面'],
  illustrations: ['illustrations', '插画', '插圖'],
});

function specFileNames(kind) {
  const names = SPEC_FILES[kind].names;
  return [names.en, names['zh-CN'], names['zh-TW']];
}

/**
 * The shape the DSH plugin needs, expressed once here. Index 0 of every family is the
 * write name; the rest are read-only aliases. `scripts/sync-layout-contract.mjs`
 * generates `packages/dsh-plugin/src/creative-paths.contract.generated.ts` from it.
 */
const WORKBENCH_CONTRACT = Object.freeze({
  storyDirectoryFamilies: Object.freeze({
    chapters: BOOK_DIRS.chapters,
    outline: BOOK_DIRS.outline,
    settings: BOOK_DIRS.settings,
    tracking: BOOK_DIRS.tracking,
    benchmarks: BOOK_DIRS.benchmarks,
    references: WORKBENCH_EXTRA_DIRS.references,
    deconstructions: WORKSPACE_DIRS.deconstructions,
    scans: WORKBENCH_EXTRA_DIRS.scans,
    covers: WORKBENCH_EXTRA_DIRS.covers,
    illustrations: WORKBENCH_EXTRA_DIRS.illustrations,
  }),
  shortStoryFileFamilies: Object.freeze({
    manuscript: SHORT_FILES.manuscript,
    settings: SHORT_FILES.settings,
    sections: SHORT_FILES.sections,
    characters: SHORT_FILES.characters,
  }),
  settingsSubdirectoryFamilies: Object.freeze({
    characters: SUB_DIRS['settings.characters'],
    factions: SUB_DIRS['settings.factions'],
    world: SUB_DIRS['settings.world'],
    cultures: SUB_DIRS['settings.cultures'],
    dictions: SUB_DIRS['settings.dictions'],
    titles: SUB_DIRS['settings.titles'],
    religions: SUB_DIRS['settings.religions'],
  }),
  bookFileFamilies: Object.freeze({
    premise: specFileNames('premise'),
    synopsis: specFileNames('synopsis'),
    outline: specFileNames('outline'),
  }),
});

function pad(value, width) {
  return String(value).padStart(width, '0');
}

/**
 * File-name templates for the numbered artifacts. `{n}` is one number, `{a}`-`{b}` a
 * range, `{n:03}` pads to three; `digits` is the widest accepted number. specName()
 * writes these names and the DSH plugin generates its parsing regexes from them.
 */
const SPEC_NAME_TEMPLATES = Object.freeze({
  volume: Object.freeze({
    digits: 3,
    names: Object.freeze({
      en: ['volume-{n:02}.md'],
      'zh-CN': ['卷纲_第{n}卷.md'],
      'zh-TW': ['卷綱_第{n}卷.md'],
    }),
  }),
  chapterOutline: Object.freeze({
    digits: 4,
    names: Object.freeze({
      en: ['chapter-{n:03}.md', 'chapter-{a:03}-{b:03}.md'],
      'zh-CN': ['细纲_第{n:03}章.md', '细纲_第{a:03}-{b:03}章.md'],
      'zh-TW': ['細綱_第{n:03}章.md', '細綱_第{a:03}-{b:03}章.md'],
    }),
  }),
});

function fillTemplate(template, values) {
  return template.replace(/\{([a-z])(?::(\d+))?\}/g, (_, key, width) => {
    const value = values[key];
    return width ? pad(value, Number(width)) : String(value);
  });
}

module.exports = {
  SCHEMA_VERSION,
  CANONICAL_LAYOUT,
  SPEC_LANGUAGES,
  DEFAULT_SPEC_LANGUAGE,
  DEFAULT_SPEC_FILE_NAMES,
  BOOK_DIRS,
  WORKSPACE_DIRS,
  SUB_DIRS,
  SPEC_FILES,
  SHORT_FILES,
  DECONSTRUCTION_DIRS,
  DECONSTRUCTION_FILES,
  BENCHMARK_DIRS,
  BENCHMARK_FILES,
  WORKBENCH_EXTRA_DIRS,
  WORKBENCH_CONTRACT,
  SPEC_NAME_TEMPLATES,
  specFileNames,
  pad,
  fillTemplate,
};
