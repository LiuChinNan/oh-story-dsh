#!/usr/bin/env node
'use strict';

/**
 * layout.js — the single resolver for the Oh Story on-disk layout.
 *
 * Contract: ../references/artifact-layout.md
 * Rules enforced here:
 *   1. Structural names are English and fixed; only the book-name folder keeps any script.
 *   2. Reads accept canonical English first, then legacy zh-TW, then legacy zh-CN.
 *   3. Writes always target the canonical name (or the name language set by spec_file_names).
 *   4. Never invent a legacy name when writing.
 *
 * Zero dependencies; Node.js 18+.
 *
 * CLI (debug aid):
 *   node layout.js --probe <bookDir> [--workspace <dir>]
 *   node layout.js --config <bookDir>
 */

const fs = require('node:fs');
const path = require('node:path');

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
  'tracking.records': ['records', '逐章記錄', '逐章记录'],
  'tracking.characters': ['characters', '角色狀態', '角色状态'],
  'tracking.factions': ['factions', '勢力', '势力'],
  'tracking.world': ['world', '世界觀', '世界观'],
  'tracking.timeline': ['timeline', '時間線', '时间线'],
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
 * range; `digits` is the widest accepted number. specName() writes these names and
 * the DSH plugin generates its parsing regexes from them, so a rename is one edit.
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

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

/**
 * The book-level role a directory name plays, in any accepted spelling
 * (for example 'chapters' for both 'chapters' and '正文'). Callers ask this
 * instead of comparing against the name arrays themselves.
 */
function bookDirectoryRole(name) {
  for (const [role, names] of Object.entries(BOOK_DIRS)) {
    if (names.includes(name)) return role;
  }
  return undefined;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function firstExisting(parent, names) {
  for (const name of names) {
    const candidate = path.join(parent, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function pick(parent, names) {
  return firstExisting(parent, names) || path.join(parent, names[0]);
}

function normalizeConfig(raw, source) {
  const out = { schema_version: SCHEMA_VERSION, source };
  if (!raw || typeof raw !== 'object') return out;
  if (Number.isInteger(raw.schema_version) && raw.schema_version > 0) out.schema_version = raw.schema_version;
  if (raw.layout === CANONICAL_LAYOUT) out.layout = raw.layout;
  if (SPEC_LANGUAGES.includes(raw.spec_language)) out.spec_language = raw.spec_language;
  if (SPEC_LANGUAGES.includes(raw.spec_file_names)) out.spec_file_names = raw.spec_file_names;
  return out;
}

/** Walk up from the book folder to the workspace that owns .active-book / .story / deconstructions. */
function findWorkspace(startDir) {  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    const parent = path.dirname(current);
    if (parent === current) break;
    const hasMarker = isFile(path.join(parent, '.active-book'))
      || isDir(path.join(parent, '.story'))
      || isDir(pick(parent, WORKSPACE_DIRS.deconstructions));
    if (hasMarker) return parent;
    current = parent;
  }
  return path.dirname(path.resolve(startDir));
}

/**
 * Walk up from any path inside a book to the book root, recognized by the
 * structural folders a book owns. Returns null when no book is found, so a
 * caller can fall back to bundled defaults instead of guessing.
 */
function findBookRoot(startDir) {
  let current = path.resolve(startDir);
  if (isFile(current)) current = path.dirname(current);
  for (let depth = 0; depth < 12; depth += 1) {
    const isBook = ['tracking', 'settings', 'chapters', 'outline']
      .some((name) => isDir(path.join(current, name)));
    if (isBook) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function readConfig(root, workspace) {
  const workspaceConfig = workspace ? normalizeConfig(readJson(path.join(workspace, '.story', 'config.json')), 'workspace') : null;
  const bookConfig = normalizeConfig(readJson(path.join(root, '.story', 'config.json')), 'book');
  const merged = {
    schema_version: SCHEMA_VERSION,
    layout: CANONICAL_LAYOUT,
    spec_language: DEFAULT_SPEC_LANGUAGE,
    spec_file_names: DEFAULT_SPEC_FILE_NAMES,
    sources: [],
  };
  for (const source of [workspaceConfig, bookConfig]) {
    if (!source) continue;
    merged.sources.push(source.source);
    for (const key of ['schema_version', 'layout', 'spec_language', 'spec_file_names']) {
      if (source[key] !== undefined) merged[key] = source[key];
    }
  }
  return merged;
}

function specName(kind, language, number) {
  const templates = SPEC_NAME_TEMPLATES[kind];
  if (templates) {
    const names = templates.names[language] || templates.names.en;
    return Array.isArray(number)
      ? fillTemplate(names[1], { a: number[0], b: number[1] })
      : fillTemplate(names[0], { n: number });
  }
  if (kind === 'record') {
    return language === 'en' ? 'ch-' + pad(number, 3) + '.md' : '第' + pad(number, 3) + '章.md';
  }
  if (kind === 'storyboard') {
    if (language === 'en') return 'storyboard-' + pad(number, 3) + '.json';
    const stem = language === 'zh-TW' ? '分鏡_第' : '分镜_第';
    return stem + pad(number, 3) + '章.json';
  }
  const entry = SPEC_FILES[kind];
  if (!entry) throw new Error('unknown spec file kind: ' + kind);
  return entry.names[language] || entry.names.en;
}

function specNameCandidates(kind, value) {
  if (kind === 'volume') {
    return [specName('volume', 'en', value), specName('volume', 'zh-CN', value), specName('volume', 'zh-TW', value),
      '卷纲_第' + value + '卷.md', '卷綱_第' + value + '卷.md'];
  }
  if (kind === 'chapterOutline') {
    const numbers = Array.isArray(value) ? value : [value];
    const names = SPEC_LANGUAGES.map((language) => specName('chapterOutline', language, value));
    for (const number of numbers) {
      names.push('细纲_第' + pad(number, 3) + '章.md', '細綱_第' + pad(number, 3) + '章.md');
      names.push('细纲_第' + number + '章.md', '細綱_第' + number + '章.md');
    }
    if (Array.isArray(value)) {
      names.push('细纲_第' + value[0] + '-' + value[1] + '章.md', '細綱_第' + value[0] + '-' + value[1] + '章.md');
    }
    return Array.from(new Set(names));
  }
  if (kind === 'record') {
    return [specName('record', 'en', value), specName('record', 'zh-CN', value), '第' + value + '章.md', 'ch-' + value + '.md'];
  }
  if (kind === 'storyboard') {
    // 分鏡是 JSON 文件：不保留 .md 讀取名單，也不做 Markdown 相容層。
    return [specName('storyboard', 'en', value), specName('storyboard', 'zh-CN', value), specName('storyboard', 'zh-TW', value)];
  }
  const entry = SPEC_FILES[kind];
  return [entry.names.en, entry.names['zh-TW'], entry.names['zh-CN']];
}

/**
 * The 正本 (Sequence) file that carries a chapter. A chapter is not part of a 正本's name: the
 * chapter numbers live inside its `scenes[].chapter`. So this lists the outline directory's
 * `sequence-*.json` files in sorted order and returns the first one that actually names the
 * chapter. A file that is not readable JSON is skipped, not reported: the caller has no document
 * to check either way. Returns null when none carries it.
 */
function findSequenceFile(outlineDir, chapter) {
  if (!isDir(outlineDir)) return null;
  const names = fs.readdirSync(outlineDir).filter((entry) => /^sequence-.*\.json$/u.test(entry)).sort();
  for (const name of names) {
    const target = path.join(outlineDir, name);
    let document;
    try {
      document = JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch {
      continue;
    }
    const scenes = document !== null && typeof document === 'object' && Array.isArray(document.scenes) ? document.scenes : [];
    const carries = scenes.some((scene) => scene !== null && typeof scene === 'object' && scene.chapter === chapter);
    if (carries) return target;
  }
  return null;
}

function resolveBookLayout(bookDir, options = {}) {
  const root = path.resolve(bookDir);
  if (!isDir(root)) throw new Error('book folder not found: ' + root);
  const workspace = options.workspace ? path.resolve(options.workspace) : findWorkspace(root);
  const config = readConfig(root, workspace);

  const dirs = {};
  for (const [key, names] of Object.entries(BOOK_DIRS)) dirs[key] = pick(root, names);
  for (const [key, names] of Object.entries(SUB_DIRS)) {
    const [parentKey, childKey] = key.split('.');
    const parent = dirs[parentKey];
    if (!parent) continue;
    dirs[parentKey + '.' + childKey.charAt(0).toUpperCase() + childKey.slice(1)] = pick(parent, names);
  }

  const layout = {
    schemaVersion: SCHEMA_VERSION,
    layout: config.layout,
    specLanguage: config.spec_language,
    specFileNames: config.spec_file_names,
    config,
    root,
    workspace,
    dirs,
    dir(name) {
      if (dirs[name]) return dirs[name];
      const [parentKey, childKey] = String(name).split('.');
      const parent = dirs[parentKey];
      if (!parent) throw new Error('unknown layout dir: ' + name);
      const lookup = parentKey + '.' + childKey.charAt(0).toUpperCase() + childKey.slice(1);
      return dirs[lookup] || path.join(parent, childKey);
    },
    /** Path to an existing spec file, or the configured write path when none exists. */
    path(kind, value) {
      const entry = SPEC_FILES[kind];
      if (entry) {
        const parent = dirs[entry.dir] || path.join(root, BOOK_DIRS[entry.dir][0]);
        return firstExisting(parent, specNameCandidates(kind, value)) || path.join(parent, specName(kind, config.spec_file_names, value));
      }
      const numbered = kind === 'volume' || kind === 'chapterOutline' || kind === 'record' || kind === 'storyboard';
      if (!numbered) throw new Error('unknown spec path kind: ' + kind);
      const parent = kind === 'record' ? this.dir('tracking.records') : dirs.outline;
      return firstExisting(parent, specNameCandidates(kind, value)) || this.writePath(kind, value);
    },
    /** Creation target: canonical dirs only, so a new file never lands under a legacy name. */
    writePath(kind, value) {
      const dir = kind === 'record' ? ['tracking', 'records']
        : SPEC_FILES[kind] ? [SPEC_FILES[kind].dir]
          : ['outline'];
      return path.join(root, ...dir, specName(kind, this.specFileNames, value));
    },
    /** The 正本 file whose scenes carry this chapter, or null. 章號在正本內容裡，不在檔名裡。 */
    sequenceFile(chapter) {
      return findSequenceFile(dirs.outline, chapter);
    },
    workChapter(chapter) {
      const work = this.dir('story.work');
      const candidates = ['ch-' + pad(chapter, 3), 'ch-' + pad(chapter, 4), '第' + pad(chapter, 3) + '章', '第' + pad(chapter, 4) + '章', '第' + chapter + '章'];
      return firstExisting(work, candidates) || path.join(work, 'ch-' + pad(chapter, 3));
    },
    shortFile(kind) {
      const names = SHORT_FILES[kind];
      if (!names) throw new Error('unknown short file kind: ' + kind);
      return firstExisting(root, names) || path.join(root, names[0]);
    },
    rel(target) {
      return path.relative(root, target).split(path.sep).join('/');
    },
    legacyDirs() {
      const found = [];
      for (const [key, names] of Object.entries(BOOK_DIRS)) {
        for (const name of names.slice(1)) {
          if (isDir(path.join(root, name))) found.push({ key, name, legacy: true });
        }
      }
      return found;
    },
  };
  return layout;
}

function resolveFlatLayout(root, dirAliases, fileAliases) {
  const base = path.resolve(root);
  const dirs = {};
  for (const [key, names] of Object.entries(dirAliases)) dirs[key] = pick(base, names);
  const layout = {
    root: base,
    dirs,
    dir(key) {
      if (!dirs[key]) throw new Error('unknown layout dir: ' + key);
      return dirs[key];
    },
    writeDir(key) {
      const names = dirAliases[key];
      if (!names) throw new Error('unknown layout dir: ' + key);
      return path.join(base, names[0]);
    },
    path(key) {
      const names = fileAliases[key];
      if (!names) throw new Error('unknown layout file: ' + key);
      return firstExisting(base, names) || path.join(base, names[0]);
    },
    writePath(key) {
      const names = fileAliases[key];
      if (!names) throw new Error('unknown layout file: ' + key);
      return path.join(base, names[0]);
    },
    rel(target) {
      return path.relative(base, target).split(path.sep).join('/');
    },
  };
  return layout;
}

function resolveDeconstructionLayout(root) {
  return resolveFlatLayout(root, DECONSTRUCTION_DIRS, DECONSTRUCTION_FILES);
}

function resolveBenchmarkLayout(root) {
  return resolveFlatLayout(root, BENCHMARK_DIRS, BENCHMARK_FILES);
}

function resolveWorkspaceLayout(workspaceDir) {
  const root = path.resolve(workspaceDir);
  return {
    root,
    config: normalizeConfig(readJson(path.join(root, '.story', 'config.json')), 'workspace'),
    deconstructions: pick(root, WORKSPACE_DIRS.deconstructions),
    story: path.join(root, '.story'),
    authorMemory: pick(path.join(root, '.story'), SUB_DIRS['story.authorMemory']),
  };
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const book = flag('--probe') || flag('--config');
  if (!book) {
    process.stderr.write('usage: node layout.js --probe <bookDir> | --config <bookDir>\n');
    process.exit(2);
  }
  const layout = resolveBookLayout(book, { workspace: flag('--workspace') });
  if (args.includes('--config')) {
    process.stdout.write(JSON.stringify(layout.config, null, 2) + '\n');
    return;
  }
  const dirs = {};
  for (const [key, value] of Object.entries(layout.dirs)) dirs[key] = layout.rel(value);
  const spec = {};
  for (const kind of Object.keys(SPEC_FILES)) spec[kind] = layout.rel(layout.path(kind));
  process.stdout.write(JSON.stringify({
    root: layout.root,
    workspace: layout.workspace,
    specLanguage: layout.specLanguage,
    specFileNames: layout.specFileNames,
    dirs,
    spec,
    legacyDirs: layout.legacyDirs(),
  }, null, 2) + '\n');
}

if (require.main === module) main(process.argv);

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
  bookDirectoryRole,
  resolveDeconstructionLayout,
  resolveBenchmarkLayout,
  findWorkspace,
  findBookRoot,
  readConfig,
  resolveBookLayout,
  resolveWorkspaceLayout,
  specName,
  specNameCandidates,
  pad,
};
