'use strict';

/**
 * layout-resolver.js — turns the shape data into real paths and config.
 *
 * Reads accept canonical English first, then legacy zh-TW, then legacy zh-CN;
 * writes always target the canonical name. `layout.js` re-exports this module.
 * Contract: ../references/artifact-layout.md
 */

const fs = require('node:fs');
const path = require('node:path');

const {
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
  SPEC_NAME_TEMPLATES,
  pad,
  fillTemplate,
} = require('./layout-shape.js');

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
function findWorkspace(startDir) {
  let current = path.resolve(startDir);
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

module.exports = {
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
};
