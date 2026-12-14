#!/usr/bin/env node
'use strict';

/**
 * book_lint.js - the one contract check that fails for an Oh Story book.
 *
 * Contract: ../references/artifact-layout.md
 * Layout constants: ./layout.js (single source of directory and file names)
 *
 * It only reads. It never renames, moves or rewrites a file.
 *
 * CLI:
 *   node book_lint.js --project <bookDir> [--strict] [--json]
 *                      [--baseline <file>] [--diff <file>]
 *                      [--rules <N001,J001,...>] [--allow <rule>:<reason>]
 *                      [--allow-gap]
 *
 * Exit codes: 0 no error (warnings are allowed), 1 at least one error,
 * 2 usage error.
 *
 * Rules:
 *   N001 canonical and legacy spelling of one directory both exist   error
 *   N002 only a legacy spelling exists                               warning
 *   N003 unknown first-level directory at the book root              warning
 *   N004 one spec file exists under several language names           error
 *   N005 spec file name is not the configured write name             warning
 *   N006 prose file name is not 第{N:03}章_{name}.md                  error
 *   N007 duplicate prose chapter number                              error
 *   N008 prose chapter numbers have a gap from 1                     warning
 *   N009 volume/chapter outline digits are not canonical             error
 *   N010 chapter record name is not ch-{N:03}.md                     error
 *   N011 symlink inside a managed directory                          warning
 *   N012 settings-layer file sits in the wrong parent directory      warning
 *   J001 tracking state root keys are missing or unknown             error
 *   J002 context keys are missing or unknown                         error
 *   J003 context.position keys are missing or unknown                error
 *   J004 tracking collections have the wrong type                    error
 *   J005 .story/config.json has an unknown key or enum value         error
 *   J006 tracking/personal/*.json is invalid (story-sim)             error
 *   J007 derived views disagree with _tracking-state.json            error
 *   F001 a file type is missing a required frontmatter key           error
 *   F002 a file type has an unknown frontmatter key                  warning
 *   F003 a frontmatter value has the wrong type or enum              error
 *   F004 frontmatter repeats a key                                  error
 *   X001 chapter outline number is not covered by a volume outline   warning
 *   X002 prose chapter has no chapter outline                        warning
 *   X003 chapter record has no prose chapter                         warning
 *   X004 last_committed_chapter exceeds the highest prose chapter    error
 *   X005 volume outline chapter ranges overlap                       error
 *   X006 chapter outline ranges overlap                              error
 *   M001 the book holds a novel-studio layout artifact               warning
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const layoutLib = require('./layout.js');

const {
  BOOK_DIRS,
  SUB_DIRS,
  SPEC_FILES,
  SHORT_FILES,
  SPEC_LANGUAGES,
  resolveBookLayout,
  specName,
} = layoutLib;

const SCHEMA = 'book-lint/v1';
const SCRIPT_DIR = __dirname;
const TRACKING_COMMIT = path.join(SCRIPT_DIR, 'tracking_commit.js');
const STORY_SIM = path.join(SCRIPT_DIR, 'story-sim.js');
const MAX_WALK_ENTRIES = 20000;
const MAX_WALK_DEPTH = 6;

const RULE_IDS = [
  'N001', 'N002', 'N003', 'N004', 'N005', 'N006', 'N007', 'N008', 'N009', 'N010', 'N011', 'N012',
  'J001', 'J002', 'J003', 'J004', 'J005', 'J006', 'J007',
  'F001', 'F002', 'F003', 'F004',
  'X001', 'X002', 'X003', 'X004', 'X005', 'X006',
  'M001',
];
const RULE_SET = new Set(RULE_IDS);
const STRICT_PROMOTES = new Set(['N002', 'N005', 'N012']);
const NOVEL_STUDIO_NAMES = new Set(['book.json', 'bible', 'manuscript', 'candidates', '.studio']);

// ---------------------------------------------------------------- utilities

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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readJson(file) {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (error) {
    return { ok: false, error };
  }
}

function readText(file, maxBytes = 65536) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(maxBytes);
      const size = fs.readSync(fd, buffer, 0, maxBytes, 0);
      return buffer.subarray(0, size).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function rel(root, target) {
  return path.relative(root, target).split(path.sep).join('/');
}

/** Walk files under `dir`, bounded by depth and entry count. Follows no symlink. */
function walk(dir, { depth = MAX_WALK_DEPTH, limit = MAX_WALK_ENTRIES } = {}) {
  const files = [];
  const symlinks = [];
  let seen = 0;
  const stack = [{ dir, level: 0 }];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      seen += 1;
      if (seen > limit) return { files, symlinks, truncated: true };
      const full = path.join(current.dir, entry.name);
      if (entry.isSymbolicLink()) {
        symlinks.push(full);
      } else if (entry.isDirectory()) {
        if (current.level < depth) stack.push({ dir: full, level: current.level + 1 });
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  }
  return { files, symlinks, truncated: false };
}

function pad3(number) {
  return String(number).padStart(3, '0');
}

/** Chapter numbers covered by an outline name (`chapter-012.md` or `chapter-012-018.md`). */
function outlineNumbers(name) {
  const range = /^chapter-(\d+)-(\d+)\.md$/.exec(name);
  if (range) {
    const first = Number(range[1]);
    const last = Number(range[2]);
    if (last < first) return { first, last: first, invalid: true };
    return { first, last, invalid: false };
  }
  const single = /^chapter-(\d+)\.md$/.exec(name);
  if (single) return { first: Number(single[1]), last: Number(single[1]), invalid: false };
  return null;
}

/** Parse `第 1–约 30 章`, `第1-30章`, `第 1 至第 30 章` out of a volume outline body. */
function parseVolumeRange(text) {
  const patterns = [
    /第\s*(\d+)\s*[–\-—~～至]\s*约?\s*(\d+)\s*章/,
    /(\d+)\s*[–\-—~～至]\s*(\d+)\s*章/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const first = Number(match[1]);
      const last = Number(match[2]);
      if (first >= 1 && last >= first) return { first, last };
    }
  }
  return null;
}

/**
 * Parse a leading YAML frontmatter block. Only flat `key: value` pairs are read;
 * indented lines are treated as nested content and ignored.
 */
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] === undefined || lines[0].trim() !== '---') {
    return { present: false, pairs: [], duplicates: [] };
  }
  const pairs = [];
  const duplicates = [];
  const seen = new Set();
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '---') return { present: true, pairs, duplicates };
    if (/^\s/.test(line) || line.trim() === '' || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (seen.has(key)) duplicates.push(key);
    seen.add(key);
    pairs.push({ key, value: match[2].trim() });
  }
  return { present: false, pairs: [], duplicates: [] };
}

function valueType(raw) {
  const value = raw.trim();
  if (value === '') return 'string';
  if (/^\[.*\]$/.test(value)) return 'array';
  if (/^-?\d+$/.test(value)) return 'integer';
  if (value === 'true' || value === 'false') return 'boolean';
  return 'string';
}

function matchesType(raw, expected) {
  const [kind, ...rest] = String(expected).split(':');
  const value = raw.trim();
  if (kind === 'enum') return rest.join(':').split('|').includes(value);
  return valueType(raw) === kind;
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`);
}

// ---------------------------------------------------------------- findings

function createFindings() {
  const list = [];
  const add = (rule, severity, filePath, message, evidence) => {
    list.push({ rule, severity, path: filePath, message, ...(evidence ? { evidence } : {}) });
  };
  return { list, add };
}

function severityOf(rule, strict) {
  if (rule.startsWith('X') && !['X004', 'X005', 'X006'].includes(rule)) return 'warning';
  if (rule.startsWith('F002') || rule === 'M001' || rule === 'N003' || rule === 'N011') return 'warning';
  if (rule === 'N002' || rule === 'N005' || rule === 'N012') return strict ? 'error' : 'warning';
  return 'error';
}

// ---------------------------------------------------------------- rules: N

function checkLayoutNames(root, findings, strict) {
  const families = [];
  for (const [key, names] of Object.entries(BOOK_DIRS)) families.push({ key, parent: root, names });
  for (const [key, names] of Object.entries(SUB_DIRS)) {
    const [parentKey] = key.split('.');
    const parentNames = BOOK_DIRS[parentKey] || (parentKey === 'story' ? BOOK_DIRS.story : null);
    if (!parentNames) continue;
    const parent = [parentNames[0], ...parentNames.slice(1)]
      .map((name) => path.join(root, name))
      .find(isDir);
    if (parent) families.push({ key, parent, names });
  }
  for (const family of families) {
    const existing = family.names.filter((name) => isDir(path.join(family.parent, name)));
    const canonical = family.names[0];
    if (existing.length > 1) {
      findings.add('N001', 'error', rel(root, family.parent), `同一邏輯目錄同時存在多種拼寫：${existing.join('、')}`, {
        canonical,
        also: existing.filter((name) => name !== canonical),
      });
    } else if (existing.length === 1 && existing[0] !== canonical) {
      findings.add('N002', severityOf('N002', strict), rel(root, family.parent), `只有舊名目錄 ${existing[0]}，缺少 canonical ${canonical}`);
    }
  }
}

function checkUnknownTopLevel(root, findings) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  const known = new Set(Object.values(BOOK_DIRS).flat());
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (known.has(entry.name)) continue;
    if (NOVEL_STUDIO_NAMES.has(entry.name)) continue;
    if (entry.name === 'illustrations' || entry.name === '插画' || entry.name === '插圖') continue;
    if (['characters', '角色', 'factions', 'world', '世界觀', '世界观'].includes(entry.name)) continue;
    findings.add('N003', 'warning', entry.name, '書根出現未知的第一層目錄');
  }
}

function specFilesIn(parent) {
  const byKind = [];
  for (const [kind, entry] of Object.entries(SPEC_FILES)) {
    const dir = parent ? path.join(parent, entry.dir) : null;
    if (!dir || !isDir(dir)) continue;
    const existing = [...new Set(Object.values(entry.names))].filter((name) => isFile(path.join(dir, name)));
    byKind.push({ kind, dir, entry, existing });
  }
  return byKind;
}

function checkSpecFileNames(root, layout, findings, strict) {
  for (const { kind, dir, entry, existing } of specFilesIn(root)) {
    if (existing.length > 1) {
      findings.add('N004', 'error', rel(root, dir), `${kind} 同時存在多個語言檔名：${existing.join('、')}`);
      continue;
    }
    if (existing.length !== 1) continue;
    const expected = entry.names[layout.specFileNames] || entry.names.en;
    if (existing[0] !== expected) {
      findings.add('N005', severityOf('N005', strict), rel(root, path.join(dir, existing[0])), `${kind} 檔名不是 spec_file_names=${layout.specFileNames} 的寫入名 ${expected}`);
    }
  }
}

function chaptersOf(root, layout) {
  const dir = layout.dirs.chapters;
  if (!dir || !isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => {
      const full = path.join(dir, name);
      const match = /^第(\d{3})章_.+\.md$/.exec(name);
      const loose = /^第(\d+)章/.exec(name);
      return { name, full, canonical: match !== null, chapter: loose ? Number(loose[1]) : null };
    });
}

function checkChapters(root, layout, findings, allowGap) {
  const chapters = chaptersOf(root, layout);
  const seen = new Map();
  for (const item of chapters) {
    if (!item.canonical) {
      findings.add('N006', 'error', rel(root, item.full), '正文檔名不符合 第{N:03}章_{章名}.md');
    }
    if (item.chapter === null) continue;
    if (seen.has(item.chapter)) {
      findings.add('N007', 'error', rel(root, item.full), `正文章號重複：第${item.chapter}章`, { also: rel(root, seen.get(item.chapter)) });
    } else {
      seen.set(item.chapter, item.full);
    }
  }
  if (!allowGap && seen.size) {
    const max = Math.max(...seen.keys());
    const missing = [];
    for (let chapter = 1; chapter <= max; chapter += 1) if (!seen.has(chapter)) missing.push(chapter);
    if (missing.length) {
      findings.add('N008', 'warning', rel(root, layout.dirs.chapters), `正文章號有斷號：${missing.slice(0, 12).join('、')}${missing.length > 12 ? '…' : ''}`, { missing });
    }
  }
  return chapters;
}

function checkOutlineNames(root, layout, findings) {
  const dir = layout.dirs.outline;
  if (!dir || !isDir(dir)) return;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue;
    if (/^volume-/.test(name) && !/^volume-\d{2}\.md$/.test(name)) {
      findings.add('N009', 'error', rel(root, path.join(dir, name)), '卷綱檔名位數不符（canonical volume-{NN}.md）');
    }
    if (/^chapter-/.test(name)) {
      const match = /^chapter-(\d+)(?:-(\d+))?\.md$/.exec(name);
      if (!match) {
        findings.add('N009', 'error', rel(root, path.join(dir, name)), '章綱檔名格式不符（canonical chapter-{NNN}.md）');
        continue;
      }
      const bad = [match[1], match[2]].filter((part) => part !== undefined && !/^\d{3}$/.test(part));
      if (bad.length) {
        findings.add('N009', 'error', rel(root, path.join(dir, name)), '章綱檔名位數不符（canonical chapter-{NNN}.md）');
      }
    }
  }
}

function checkRecordNames(root, layout, findings) {
  const dir = layout.dir('tracking.records');
  if (!dir || !isDir(dir)) return;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue;
    if (!/^ch-\d{3}\.md$/.test(name)) {
      findings.add('N010', 'error', rel(root, path.join(dir, name)), '逐章記錄檔名不是 ch-{N:03}.md');
    }
  }
}

function checkSymlinks(root, findings) {
  const roots = [];
  for (const names of Object.values(BOOK_DIRS)) {
    for (const name of names) {
      const target = path.join(root, name);
      if (isDir(target)) roots.push(target);
    }
  }
  for (const dir of roots) {
    const { symlinks } = walk(dir);
    for (const link of symlinks) {
      findings.add('N011', 'warning', rel(root, link), '受管目錄內有 symlink（只報告，不改名）');
    }
  }
}

function checkWrongParent(root, findings, strict) {
  const severity = severityOf('N012', strict);
  const rootSettingsDirs = ['characters', '角色', 'factions', 'world', '世界觀', '世界观', 'illustrations', '插画', '插圖'];
  for (const name of rootSettingsDirs) {
    if (isDir(path.join(root, name))) {
      findings.add('N012', severity, name, '設定層目錄出現在書根，應在 settings/ 之下');
    }
  }
  for (const entry of Object.values(SPEC_FILES)) {
    if (entry.dir !== 'settings') continue;
    for (const name of new Set(Object.values(entry.names))) {
      if (isFile(path.join(root, name))) {
        findings.add('N012', severity, name, '設定層檔案出現在書根，應在 settings/ 之下');
      }
    }
  }
}

// ---------------------------------------------------------------- rules: J

const TRACKING_ROOT_REQUIRED = [
  'schema_version', 'book_title', 'last_committed_chapter', 'imported_through_chapter',
  'state_revision', 'context',
];
// Living state may stay in the ledger (legacy) or live in per-entry files.
const TRACKING_ROOT_ALLOWED = new Set([
  ...TRACKING_ROOT_REQUIRED, 'characters', 'foreshadow', 'timeline', 'wordcount_records', 'skipped_chapters',
]);
const CONTEXT_REQUIRED = ['position', 'long_term_constraints', 'active_character_names', 'continuity_risks'];
const CONTEXT_ALLOWED = new Set([...CONTEXT_REQUIRED, 'recent_chapters', 'next_chapter_commitments']);
const POSITION_KEYS = ['volume', 'volume_start_chapter', 'story_time', 'scene'];

function trackingStatePath(root, layout) {
  const dir = layout.dirs.tracking;
  if (!dir) return undefined;
  const file = path.join(dir, '_tracking-state.json');
  return isFile(file) ? file : undefined;
}

function checkTrackingState(root, statePath, findings) {
  const parsed = readJson(statePath);
  if (!parsed.ok) {
    findings.add('J001', 'error', rel(root, statePath), `_tracking-state.json 不是合法 JSON：${parsed.error.message}`);
    return undefined;
  }
  const state = parsed.value;
  if (!isPlainObject(state)) {
    findings.add('J001', 'error', rel(root, statePath), 'tracking state 必須是物件');
    return undefined;
  }
  const keys = Object.keys(state);
  const missing = TRACKING_ROOT_REQUIRED.filter((key) => !keys.includes(key));
  const unknown = keys.filter((key) => !TRACKING_ROOT_ALLOWED.has(key));
  if (missing.length) findings.add('J001', 'error', rel(root, statePath), `tracking state 缺少 root 鍵：${missing.join('、')}`, { missing });
  if (unknown.length) findings.add('J001', 'error', rel(root, statePath), `tracking state 有未知 root 鍵：${unknown.join('、')}`, { unknown });

  const context = state.context;
  if (!isPlainObject(context)) {
    findings.add('J002', 'error', rel(root, statePath), 'context 必須是物件');
  } else {
    const contextKeys = Object.keys(context);
    const contextMissing = CONTEXT_REQUIRED.filter((key) => !contextKeys.includes(key));
    const contextUnknown = contextKeys.filter((key) => !CONTEXT_ALLOWED.has(key));
    if (contextMissing.length) findings.add('J002', 'error', rel(root, statePath), `context 缺少必填鍵：${contextMissing.join('、')}`);
    if (contextUnknown.length) findings.add('J002', 'error', rel(root, statePath), `context 有未知鍵：${contextUnknown.join('、')}`);
    const position = context.position;
    if (!isPlainObject(position)) {
      findings.add('J003', 'error', rel(root, statePath), 'context.position 必須是物件');
    } else {
      const positionKeys = Object.keys(position);
      const positionMissing = POSITION_KEYS.filter((key) => !positionKeys.includes(key));
      const positionUnknown = positionKeys.filter((key) => !POSITION_KEYS.includes(key));
      if (positionMissing.length) findings.add('J003', 'error', rel(root, statePath), `context.position 缺少必填鍵：${positionMissing.join('、')}`);
      if (positionUnknown.length) findings.add('J003', 'error', rel(root, statePath), `context.position 有未知鍵：${positionUnknown.join('、')}`);
    }
  }

  for (const key of ['characters', 'foreshadow', 'timeline']) {
    const value = state[key];
    if (value === undefined) continue;
    if (!isPlainObject(value)) {
      findings.add('J004', 'error', rel(root, statePath), `${key} 必須是物件`);
      continue;
    }
    const bad = Object.entries(value).filter(([, item]) => !isPlainObject(item)).map(([name]) => name);
    if (bad.length) findings.add('J004', 'error', rel(root, statePath), `${key} 的條目必須是物件：${bad.slice(0, 6).join('、')}`, { entries: bad });
  }
  if (state.wordcount_records !== undefined && !isPlainObject(state.wordcount_records)) {
    findings.add('J004', 'error', rel(root, statePath), 'wordcount_records 必須是物件');
  }
  return state;
}

function checkConfig(root, findings) {
  const file = path.join(root, '.story', 'config.json');
  if (!isFile(file)) return;
  const parsed = readJson(file);
  if (!parsed.ok) {
    findings.add('J005', 'error', rel(root, file), `config.json 不是合法 JSON：${parsed.error.message}`);
    return;
  }
  const config = parsed.value;
  if (!isPlainObject(config)) {
    findings.add('J005', 'error', rel(root, file), 'config.json 必須是物件');
    return;
  }
  const allowed = new Set(['schema_version', 'layout', 'spec_language', 'spec_file_names']);
  const unknown = Object.keys(config).filter((key) => !allowed.has(key));
  if (unknown.length) findings.add('J005', 'error', rel(root, file), `config.json 有未知鍵：${unknown.join('、')}`);
  if (config.layout !== undefined && config.layout !== 'en') {
    findings.add('J005', 'error', rel(root, file), `config.json layout 不合法：${String(config.layout)}`);
  }
  for (const key of ['spec_language', 'spec_file_names']) {
    if (config[key] !== undefined && !SPEC_LANGUAGES.includes(config[key])) {
      findings.add('J005', 'error', rel(root, file), `config.json ${key} 不合法：${String(config[key])}`);
    }
  }
}

function runScript(script, args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 30000 });
  return {
    status: result.status,
    output: `${result.stdout || ''}${result.stderr || ''}`.trim(),
    error: result.error,
  };
}

function checkPersonalStates(root, layout, findings) {
  const tracking = layout.dirs.tracking;
  if (!tracking) return;
  const personal = path.join(tracking, 'personal');
  if (!isDir(personal)) return;
  if (!isFile(STORY_SIM)) return; // deployed without story-sim.js: nothing to delegate to
  const result = runScript(STORY_SIM, ['check-state', personal, '--json'], root);
  if (result.status !== 0) {
    findings.add('J006', 'error', rel(root, personal), 'tracking/personal 的個人狀態未通過 story-sim 驗證', {
      output: result.output.slice(0, 1200),
    });
  }
}

function checkDerivedViews(root, statePath, findings) {
  if (!statePath) return;
  if (!isFile(TRACKING_COMMIT)) return;
  const result = runScript(TRACKING_COMMIT, ['check', '--project', root, '--strict'], root);
  if (result.status !== 0) {
    findings.add('J007', 'error', rel(root, statePath), '派生視圖與 _tracking-state.json 不同步（tracking_commit check --strict）', {
      output: result.output.slice(0, 1600),
    });
  }
}

// ---------------------------------------------------------------- rules: F

function loadFrontmatterSchemas() {
  const dir = path.join(__dirname, '..', 'references', 'data', 'frontmatter');
  if (!isDir(dir)) return [];
  const schemas = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    const parsed = readJson(path.join(dir, name));
    if (parsed.ok && isPlainObject(parsed.value)) schemas.push({ file: name, ...parsed.value });
  }
  return schemas;
}

function resolveSchemaTargets(root, layout, schema) {
  if (schema.dir) {
    const dir = layout.dir(schema.dir);
    if (!dir || !isDir(dir)) return [];
    return fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => path.join(dir, name));
  }
  if (schema.file) {
    const file = layout.path(schema.file);
    return file && isFile(file) ? [file] : [];
  }
  return [];
}

function checkFrontmatter(root, layout, findings) {
  const schemas = loadFrontmatterSchemas();
  if (!schemas.length) return;
  const properties = (schema) => (isPlainObject(schema.properties) ? schema.properties : {});
  for (const schema of schemas) {
    const allowed = new Set(schema.allowed || []);
    const required = schema.required || [];
    for (const file of resolveSchemaTargets(root, layout, schema)) {
      const frontmatter = parseFrontmatter(readText(file));
      for (const key of new Set(frontmatter.duplicates)) {
        findings.add('F004', 'error', rel(root, file), `frontmatter 重複鍵：${key}`);
      }
      if (!frontmatter.present) {
        if (required.length) findings.add('F001', 'error', rel(root, file), `缺少 frontmatter 必填鍵：${required.join('、')}`, { missing: required });
        continue;
      }
      const keys = frontmatter.pairs.map((pair) => pair.key);
      const missing = required.filter((key) => !keys.includes(key));
      if (missing.length) findings.add('F001', 'error', rel(root, file), `缺少 frontmatter 必填鍵：${missing.join('、')}`, { missing });
      for (const pair of frontmatter.pairs) {
        if (allowed.size && !allowed.has(pair.key)) {
          findings.add('F002', 'warning', rel(root, file), `未知 frontmatter 鍵：${pair.key}`);
          continue;
        }
        const expected = properties(schema)[pair.key];
        if (expected && !matchesType(pair.value, expected)) {
          findings.add('F003', 'error', rel(root, file), `frontmatter ${pair.key} 型別或 enum 不符（期望 ${expected}）`, { value: pair.value });
        }
      }
    }
  }
}

// ---------------------------------------------------------------- rules: X

function checkCrossFile(root, layout, state, chapters, findings) {
  const outlineDir = layout.dirs.outline;
  const outlineEntries = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      const numbers = outlineNumbers(name);
      if (numbers) outlineEntries.push({ name, ...numbers });
    }
  }

  const volumeRanges = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      if (!/^volume-\d+\.md$/.test(name)) continue;
      const range = parseVolumeRange(readText(path.join(outlineDir, name)));
      if (range) volumeRanges.push({ name, ...range });
    }
  }

  // X005 volume ranges overlap
  for (let i = 0; i < volumeRanges.length; i += 1) {
    for (let j = i + 1; j < volumeRanges.length; j += 1) {
      const a = volumeRanges[i];
      const b = volumeRanges[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X005', 'error', rel(root, path.join(outlineDir, b.name)), `卷綱章節範圍與 ${a.name} 重疊`);
      }
    }
  }

  // X006 chapter outline ranges overlap
  for (let i = 0; i < outlineEntries.length; i += 1) {
    for (let j = i + 1; j < outlineEntries.length; j += 1) {
      const a = outlineEntries[i];
      const b = outlineEntries[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X006', 'error', rel(root, path.join(outlineDir, b.name)), `章綱區間與 ${a.name} 重疊`);
      }
    }
  }

  // X001 chapter outline not covered by any parsed volume range
  if (volumeRanges.length) {
    for (const entry of outlineEntries) {
      const covered = volumeRanges.some((range) => entry.first >= range.first && entry.last <= range.last);
      if (!covered) {
        findings.add('X001', 'warning', rel(root, path.join(outlineDir, entry.name)), '章綱章號沒有卷綱涵蓋');
      }
    }
  }

  const chapterNumbers = new Set(chapters.map((item) => item.chapter).filter((n) => n !== null));
  const outlineCovered = new Set();
  for (const entry of outlineEntries) {
    for (let chapter = entry.first; chapter <= entry.last; chapter += 1) outlineCovered.add(chapter);
  }

  // X002 prose chapter has no chapter outline
  for (const chapter of [...chapterNumbers].sort((a, b) => a - b)) {
    if (outlineEntries.length && !outlineCovered.has(chapter)) {
      findings.add('X002', 'warning', rel(root, layout.dirs.chapters), `正文第${chapter}章沒有章綱`);
    }
  }

  // X003 record has no prose chapter
  const recordsDir = layout.dir('tracking.records');
  if (recordsDir && isDir(recordsDir)) {
    for (const name of fs.readdirSync(recordsDir).sort()) {
      const match = /^(?:ch-(\d+)|第(\d+)章)\.md$/.exec(name);
      if (!match) continue;
      const chapter = Number(match[1] || match[2]);
      if (!chapterNumbers.has(chapter)) {
        findings.add('X003', 'warning', rel(root, path.join(recordsDir, name)), `逐章記錄第${chapter}章沒有對應正文`);
      }
    }
  }

  // X004 last_committed_chapter exceeds the highest prose chapter
  if (state && Number.isInteger(state.last_committed_chapter) && chapterNumbers.size) {
    const highest = Math.max(...chapterNumbers);
    if (state.last_committed_chapter > highest) {
      findings.add('X004', 'error', rel(root, layout.dirs.tracking), `last_committed_chapter=${state.last_committed_chapter} 大於正文最大章號 ${highest}`);
    }
  }
}

// ---------------------------------------------------------------- rules: M

function checkNovelStudio(root, findings) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!NOVEL_STUDIO_NAMES.has(entry.name)) continue;
    findings.add('M001', 'warning', entry.name, '書內出現 novel-studio 版面產物，Oh Story 不讀取');
  }
}

// ---------------------------------------------------------------- report

function filterFindings(findings, { rules, allow, diff }) {
  let list = findings;
  if (rules) list = list.filter((finding) => rules.some((rule) => rule.length === 1 ? finding.rule.startsWith(rule) : finding.rule === rule));
  if (allow.size) {
    list = list.map((finding) => (allow.has(finding.rule) ? { ...finding, allowed: true, reason: allow.get(finding.rule) } : finding));
  }
  if (diff) {
    const baselineKeys = diff;
    list = list.filter((finding) => !baselineKeys.has(`${finding.rule}|${finding.path}|${finding.message}`));
  }
  return list;
}

function summarize(list) {
  const byRule = {};
  let errors = 0;
  let warnings = 0;
  let allowed = 0;
  for (const finding of list) {
    byRule[finding.rule] = (byRule[finding.rule] || 0) + 1;
    if (finding.allowed) {
      allowed += 1;
    } else if (finding.severity === 'error') {
      errors += 1;
    } else {
      warnings += 1;
    }
  }
  return { errors, warnings, allowed, by_rule: byRule };
}

function sortFindings(list) {
  return [...list].sort((a, b) => {
    if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
    if (a.path !== b.path) return a.path < b.path ? -1 : 1;
    return a.message < b.message ? -1 : a.message > b.message ? 1 : 0;
  });
}

function formatText(report) {
  const lines = [`book-lint ${report.project}`, `errors ${report.summary.errors}, warnings ${report.summary.warnings}, allowed ${report.summary.allowed}`];
  for (const finding of report.findings) {
    const tag = finding.allowed ? 'ALLOWED' : finding.severity.toUpperCase();
    lines.push(`${tag} ${finding.rule} ${finding.path} ${finding.message}`);
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- CLI

function parseArgs(argv) {
  const args = { project: null, strict: false, json: false, baseline: null, diff: null, rules: null, allow: new Map(), allowGap: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = () => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (index + 1 >= argv.length) throw new Error(`${token} 需要值`);
      index += 1;
      return argv[index];
    };
    if (token === '--project' || token.startsWith('--project=')) args.project = value();
    else if (token === '--strict') args.strict = true;
    else if (token === '--json') args.json = true;
    else if (token === '--allow-gap') args.allowGap = true;
    else if (token === '--baseline' || token.startsWith('--baseline=')) args.baseline = value();
    else if (token === '--diff' || token.startsWith('--diff=')) args.diff = value();
    else if (token === '--rules' || token.startsWith('--rules=')) {
      args.rules = value().split(',').map((rule) => rule.trim()).filter(Boolean);
      for (const rule of args.rules) {
        if (!RULE_SET.has(rule) && !/^[NJFXM]$/.test(rule)) throw new Error(`未知規則：${rule}`);
      }
    } else if (token === '--allow' || token.startsWith('--allow=')) {
      const raw = value();
      const separator = raw.indexOf(':');
      if (separator <= 0) throw new Error('--allow 格式為 <規則>:<理由>');
      const rule = raw.slice(0, separator).trim();
      const reason = raw.slice(separator + 1).trim();
      if (!RULE_SET.has(rule)) throw new Error(`未知規則：${rule}`);
      if (!reason) throw new Error('--allow 需要理由');
      args.allow.set(rule, reason);
    } else if (token === '-h' || token === '--help') {
      args.help = true;
    } else {
      throw new Error(`無法辨識的參數：${token}`);
    }
  }
  return args;
}

function baselineKeys(file) {
  const parsed = readJson(file);
  if (!parsed.ok || !isPlainObject(parsed.value) || !Array.isArray(parsed.value.findings)) {
    throw new Error(`baseline 檔不可讀或格式不符：${file}`);
  }
  return new Set(parsed.value.findings.map((finding) => `${finding.rule}|${finding.path}|${finding.message}`));
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`book-lint: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node book_lint.js --project <bookDir> [--strict] [--json] [--baseline <file>] [--diff <file>] [--rules <ids>] [--allow <rule>:<reason>] [--allow-gap]\n');
    return 0;
  }
  if (!args.project) {
    process.stderr.write('book-lint: 缺少 --project\n');
    return 2;
  }
  let layout;
  try {
    layout = resolveBookLayout(args.project);
  } catch (error) {
    process.stderr.write(`book-lint: ${error.message}\n`);
    return 2;
  }
  const root = layout.root;
  const findings = createFindings();

  checkLayoutNames(root, findings, args.strict);
  checkUnknownTopLevel(root, findings);
  checkSpecFileNames(root, layout, findings, args.strict);
  const chapters = checkChapters(root, layout, findings, args.allowGap);
  checkOutlineNames(root, layout, findings);
  checkRecordNames(root, layout, findings);
  checkSymlinks(root, findings);
  checkWrongParent(root, findings, args.strict);

  const statePath = trackingStatePath(root, layout);
  const state = statePath ? checkTrackingState(root, statePath, findings) : undefined;
  checkConfig(root, findings);
  checkPersonalStates(root, layout, findings);
  checkDerivedViews(root, statePath, findings);

  checkFrontmatter(root, layout, findings);
  checkCrossFile(root, layout, state, chapters, findings);
  checkNovelStudio(root, findings);

  let diff = null;
  if (args.diff) {
    try {
      diff = baselineKeys(args.diff);
    } catch (error) {
      process.stderr.write(`book-lint: ${error.message}\n`);
      return 2;
    }
  }
  const list = sortFindings(filterFindings(findings.list, { rules: args.rules, allow: args.allow, diff }));
  const report = { schema: SCHEMA, project: root, spec_file_names: layout.specFileNames, summary: summarize(list), findings: list };

  if (args.baseline) {
    try {
      fs.mkdirSync(path.dirname(path.resolve(args.baseline)), { recursive: true });
      fs.writeFileSync(args.baseline, `${JSON.stringify(report, null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`book-lint: 無法寫入 baseline：${error.message}\n`);
      return 2;
    }
  }

  process.stdout.write(args.json ? `${JSON.stringify(report, null, 2)}\n` : formatText(report));
  return report.summary.errors > 0 ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  RULE_IDS,
  SCHEMA,
  main,
  parseArgs,
  parseFrontmatter,
  parseVolumeRange,
  summarize,
};
