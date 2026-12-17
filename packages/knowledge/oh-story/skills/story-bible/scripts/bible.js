#!/usr/bin/env node
'use strict';
/**
 * bible.js - the settings index and consistency check for one book.
 *
 * The settings layer is the book's bible: characters, factions and world
 * entries, each one file. This script reads them by the layout contract,
 * builds a deterministic index at settings/_index.json, and reports the
 * conflicts a human would otherwise find by hand:
 *   - a frontmatter name that disagrees with its file name,
 *   - two entries that are the same name after punctuation or a place suffix,
 *   - a missing or stale index.
 *
 * It never edits the setting entries and never merges them. Merging is the
 * author's decision (and a later proposal), because it can lose content.
 *
 * CLI:
 *   node bible.js list  --book <dir> [--json]
 *   node bible.js check --book <dir> [--json]
 *   node bible.js index --book <dir> [--apply] [--json]
 *
 * Exit codes: 0 ok, 1 errors found (check), 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const adultContract = require('./adult.js');
const { mintXTag } = require('./x-tag.js');
const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');

const BIBLE_SCHEMA = 'story-bible/v1';
const INDEX_FILE = '_index.json';
const OUTPUT_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible-output.schema.json'), 'utf8'));
const CORE_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8'));
const INTIMACY_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'intimacy.module.schema.json'), 'utf8'));
const BIBLE_DEFS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible.schema.json'), 'utf8'));
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')), 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA, 'oh-story/bible/v1': BIBLE_DEFS };
const INDEX_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'setting-index.schema.json'), 'utf8'));

const GROUPS = [
  { key: 'characters', dir: 'settings.characters', label: '角色' },
  { key: 'factions', dir: 'settings.factions', label: '勢力' },
  { key: 'world', dir: 'settings.world', label: '世界觀' },
];

// Only suffixes that name a place at a bigger scale; not 走廊/要塞, which can be different places.
const LOOSE_SUFFIXES = ['星系', '星域', '星區', '市', '家'];
const PUNCT_RE = /[\s・·•\-—－_()（）「」『』＝]/gu;
const ALIAS_SPLIT_RE = /[、,，/／]/u;

class BibleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BibleError';
  }
}

class UsageError extends BibleError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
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

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new BibleError('書目錄不存在：' + root);
  return root;
}

function unquote(value) {
  const text = String(value).trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}

function aliasList(value) {
  if (Array.isArray(value)) return value.map((item) => unquote(item)).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value.split(ALIAS_SPLIT_RE).map((item) => unquote(item)).filter(Boolean);
}

/** A deliberately small YAML subset: `key: value`, inline arrays, quoted strings. */
function parseFrontmatter(text) {
  const source = String(text);
  const match = /^(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1(?:\r?\n|$)/u.exec(source);
  if (!match) return { data: {}, body: source };
  const data = {};
  for (const line of match[2].split(/\r?\n/u)) {
    const pair = /^([^:#][^:]*):(.*)$/u.exec(line);
    if (!pair) continue;
    const key = pair[1].trim();
    const raw = pair[2].trim();
    if (key === 'aliases' || key === 'alias') {
      data.aliases = raw.startsWith('[') && raw.endsWith(']')
        ? aliasList(raw.slice(1, -1))
        : aliasList(raw);
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      data[key] = aliasList(raw.slice(1, -1));
    } else {
      data[key] = unquote(raw);
    }
  }
  return { data, body: source.slice(match[0].length) };
}

function firstLine(body) {
  for (const line of String(body).split(/\r?\n/u)) {
    const text = line.trim();
    if (text && !text.startsWith('#') && !text.startsWith('>') && !text.startsWith('<!--')) return text;
  }
  return '';
}

function strictNorm(name) {
  return String(name).normalize('NFC').replace(PUNCT_RE, '').toLowerCase();
}

function looseNorm(name) {
  const strict = strictNorm(name);
  for (const suffix of LOOSE_SUFFIXES) {
    if (strict.endsWith(suffix) && strict.length > suffix.length + 1) return strict.slice(0, -suffix.length);
  }
  return strict;
}

function entryFiles(dir) {
  if (!isDir(dir)) return [];
  const names = fs.readdirSync(dir)
    .filter((name) => !name.startsWith('_') && isFile(path.join(dir, name)))
    .filter((name) => name.endsWith('.md') || name.endsWith('.json'))
    .sort((left, right) => left.localeCompare(right));
  const json = names.filter((name) => name.endsWith('.json'));
  const covered = new Set(json.map((name) => path.basename(name, '.json')));
  const markdown = names.filter((name) => name.endsWith('.md') && !covered.has(path.basename(name, '.md')));
  return [...json.map((name) => ({ name, json: true })), ...markdown.map((name) => ({ name, json: false }))];
}

/** One entry from a JSON document (canonical) or a Markdown legacy file. */
function readEntry(file, group, dir, layout) {
  if (file.json) {
    const document = JSON.parse(fs.readFileSync(path.join(dir, file.name), 'utf8'));
    const stem = path.basename(file.name, '.json');
    const name = typeof document.sections?.identity?.name === 'string' && document.sections.identity.name.trim()
      ? document.sections.identity.name.trim()
      : stem;
    const sections = document.sections !== null && typeof document.sections === 'object' ? document.sections : {};
    const summary = firstLine(document.md_body ?? '')
      || Object.values(sections)
        .map((value) => firstLine(typeof value === 'string' ? value : String(value?.text ?? value?.summary ?? '')))
        .find(Boolean)
      || '';
    return {
      group: group.key,
      label: group.label,
      name,
      aliases: [],
      category: '',
      status: '',
      summary: summary.slice(0, 80),
      path: layout.rel(path.join(dir, file.name)),
    };
  }
  const full = path.join(dir, file.name);
  const { data, body } = parseFrontmatter(fs.readFileSync(full, 'utf8'));
  const stem = path.basename(file.name, '.md');
  return {
    group: group.key,
    label: group.label,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : stem,
    aliases: aliasList(data.aliases),
    category: typeof data.category === 'string' ? data.category : '',
    status: typeof data.status === 'string' ? data.status : '',
    summary: firstLine(body).slice(0, 80),
    path: layout.rel(full),
  };
}

/** Every formal setting entry plus the draft count. JSON documents win over Markdown. */
function readEntries(book) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const formal = [];
  const counts = {};
  for (const group of GROUPS) {
    const dir = layout.dir(group.dir);
    const files = entryFiles(dir);
    counts[group.key] = files.length;
    for (const file of files) formal.push(readEntry(file, group, dir, layout));
  }
  const drafts = countFiles(path.join(root, '.story', 'candidates'), ['.md']);
  return { formal, counts, drafts };
}

function countFiles(dir, extensions) {
  if (!isDir(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += countFiles(full, extensions);
    else if (extensions.some((extension) => entry.name.endsWith(extension))) total += 1;
  }
  return total;
}

/** Strict (same name after punctuation) and loose (only a place suffix differs) duplicate groups. */
function findDuplicates(entries) {
  const items = entries.flatMap((entry) => [entry.name, ...entry.aliases]
    .map((name) => ({ name, entry })));
  const groupBy = (fn) => {
    const groups = new Map();
    for (const item of items) {
      const key = fn(item.name);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups;
  };
  const make = (key, members, loose) => {
    const unique = [];
    const seen = new Set();
    for (const member of members) {
      const id = member.entry.path + '\u0000' + member.name;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(member);
    }
    if (new Set(unique.map((member) => member.entry.path)).size < 2) return null;
    return {
      key,
      loose,
      suggest: unique[0].entry.path,
      members: unique.map((member) => ({ name: member.name, path: member.entry.path })),
    };
  };
  const out = [];
  for (const [key, members] of groupBy(strictNorm)) {
    const group = make(key, members, false);
    if (group) out.push(group);
  }
  for (const [key, members] of groupBy(looseNorm)) {
    if (new Set(members.map((member) => strictNorm(member.name))).size < 2) continue;
    const group = make(key, members, true);
    if (group) out.push(group);
  }
  return out.sort((left, right) => Number(left.loose) - Number(right.loose) || left.key.localeCompare(right.key));
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function buildIndex(book) {
  const entries = readEntries(book);
  const duplicates = findDuplicates(entries.formal);
  return {
    schema_version: 1,
    kind: 'setting-index',
    generated_by: 'story-bible',
    counts: { ...entries.counts, settings: entries.formal.length, drafts: entries.drafts },
    entries: entries.formal,
    duplicates,
  };
}

function indexPath(book) {
  const root = requireBook(book);
  return path.join(layoutModule.resolveBookLayout(root).dir('settings'), INDEX_FILE);
}

function assertIndex(document) {
  try {
    jsonSchema.assertValid(INDEX_SCHEMA, document, '設定索引', INDEX_SCHEMA, SCHEMA_REFS);
  } catch (error) {
    throw new BibleError(error.message);
  }
}

/** Write the JSON index; returns { path, changed }. */
function writeIndex(book) {
  const root = requireBook(book);
  const document = buildIndex(root);
  assertIndex(document);
  const file = indexPath(root);
  const text = JSON.stringify(document, null, 2) + '\n';
  const before = isFile(file) ? fs.readFileSync(file, 'utf8') : null;
  fsSafe.writeAtomic(file, text);
  return { path: layoutModule.resolveBookLayout(root).rel(file), changed: before !== text };
}

/** Parsed tracking/personal/<x-tag>.json, when that file exists. */
function personalState(root, slug) {
  try {
    const tracking = layoutModule.resolveBookLayout(root).dir('tracking');
    const file = path.join(tracking, 'personal', slug + '.json');
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function checkBible(book) {
  const root = requireBook(book);
  const entries = readEntries(root);
  const findings = [];
  for (const entry of entries.formal) {
    const stem = path.basename(entry.path, path.extname(entry.path));
    if (entry.name !== stem) {
      findings.push({ rule: 'name-mismatch', severity: 'error', path: entry.path, message: 'frontmatter name「' + entry.name + '」與檔名「' + stem + '」不一致' });
    }
    if (entry.path.endsWith('.json')) {
      let document = null;
      try {
        document = JSON.parse(fs.readFileSync(path.join(root, entry.path), 'utf8'));
      } catch {
        document = null;
      }
      const identityAge = document?.sections?.identity?.age;
      const slug = document?.sections?.identity?.slug ?? stem;
      // 個人狀態記的是當前章節的年齡；時間跳躍後可以大於 identity.age 的起點。
      const state = personalState(root, slug);
      const sexual = document?.sections?.sexual;
      if (sexual !== undefined) {
        const check = adultContract.adultAgeFindings(identityAge, state?.age);
        for (const item of check.findings) {
          findings.push({ rule: item.rule, severity: 'error', path: entry.path, message: item.message });
        }
      }
      // 設定是作者宣告的基線，個人狀態是當前值；兩邊都有同一個量測時必須一致。
      const body = document?.sections?.body;
      if (body !== undefined) {
        const stateBody = state?.body;
        if (stateBody !== undefined) {
          for (const [key, value] of Object.entries(body)) {
            if (!Number.isInteger(value) || !Number.isInteger(stateBody[key])) continue;
            if (stateBody[key] !== value) {
              findings.push({ rule: 'adult-body-mismatch', severity: 'error', path: entry.path, message: `body.${key} 與個人狀態 body.${key} 不一致（${value} != ${stateBody[key]}）` });
            }
          }
        }
        const gated = ['bust_cm', 'waist_cm', 'hip_cm', 'bust_cup'].filter((key) => body[key] !== undefined);
        if (gated.length) {
          const check = adultContract.adultAgeFindings(identityAge, state?.age);
          for (const item of check.findings) {
            findings.push({ rule: 'adult-minor', severity: 'error', path: entry.path, message: 'body.' + gated.join('/') + '：' + item.message });
          }
        }
      }
    }
  }
  const edgeIds = new Set();
  const characterRelations = [];
  const layout = layoutModule.resolveBookLayout(root);
  const jsonPaths = entries.formal.filter((entry) => entry.path.endsWith('.json')).map((entry) => entry.path);
  for (const name of ['premise.json', 'synopsis.json', 'style.json', 'relationships.json', 'visual-assets.json', 'visual-prompts.json']) {
    const rel = layout.rel(path.join(layout.dir('settings'), name));
    if (isFile(path.join(root, rel))) jsonPaths.push(rel);
  }
  for (const rel of jsonPaths) {
    let document = null;
    try {
      document = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    } catch {
      document = null;
    }
    if (document?.kind === 'relationship-map') {
      for (const edge of document.sections?.edges ?? []) {
        if (typeof edge.id === 'string') edgeIds.add(edge.id);
      }
    }
    if (document?.kind === 'character' && Array.isArray(document.sections?.relations)) {
      for (const id of document.sections.relations) characterRelations.push({ path: rel, id });
    }
    // 帶 review_id 的文件必須找得到它自己的帳本：帳本 id 取自 review_id（review:<帳本 id>），
    // 帳本的 id 要與之相同，subject 要等於文件自己的 <kind>:<document.id>。
    const reviewRef = document?.sections?.review_id;
    if (document !== null && typeof reviewRef === 'string' && reviewRef !== '') {
      const subject = document.kind + ':' + (typeof document.id === 'string' ? document.id : '');
      const ledgerId = reviewRef.startsWith('review:') ? reviewRef.slice('review:'.length) : '';
      const ledgerFile = reviewLedgerFile(layout, ledgerId);
      if (ledgerId === '' || !isFile(ledgerFile)) {
        findings.push({ rule: 'review-ledger-missing', severity: 'error', path: rel, message: 'sections.review_id「' + reviewRef + '」的帳本不存在：' + layout.rel(ledgerFile) });
      } else {
        let ledger = null;
        try {
          ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
        } catch {
          ledger = null;
        }
        if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger) || ledger.id !== ledgerId || ledger.subject !== subject) {
          findings.push({ rule: 'review-ledger-mismatch', severity: 'error', path: rel, message: 'review 帳本與設定文件不符：' + layout.rel(ledgerFile) + ' 應為 id「' + ledgerId + '」subject「' + subject + '」' });
        }
      }
    }
  }
  for (const relation of characterRelations) {
    if (!edgeIds.has(relation.id)) {
      findings.push({ rule: 'relation-edge-missing', severity: 'error', path: relation.path, message: '關係 id 不存在於 relationship-map：' + relation.id });
    }
  }
  for (const group of findDuplicates(entries.formal)) {
    findings.push({
      rule: 'duplicate-name',
      severity: 'warning',
      path: group.members.map((member) => member.path).join(','),
      message: (group.loose ? '近似重複：' : '重複名稱：') + group.members.map((member) => member.name).join('、'),
    });
  }
  const file = indexPath(root);
  if (!isFile(file)) {
    findings.push({ rule: 'index-missing', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '尚未建立設定索引' });
  } else {
    let current;
    try {
      current = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      current = undefined;
    }
    if (current === undefined || stable(current) !== stable(buildIndex(root))) {
      findings.push({ rule: 'index-stale', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '設定索引已過時，請重建' });
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------
// Markdown -> JSON migration.
// ---------------------------------------------------------------------------

const KIND_BY_GROUP = { characters: 'character', factions: 'faction', world: 'world' };

/**
 * Wrap each Markdown setting entry as its kind's JSON document. The body is
 * preserved verbatim in `body`; the .md file is never changed or deleted.
 * Existing JSON is never overwritten unless { force: true }.
 */
const SINGLETONS = [
  ['premise', 'premise', 'premise.json'],
  ['synopsis', 'synopsis', 'synopsis.json'],
  ['style', 'prose-style', 'style.json'],
  ['relationships', 'relationship-map', 'relationships.json'],
  ['visualAssets', 'visual-setting', 'visual-assets.json'],
  ['visualPrompts', 'image-prompt-set', 'visual-prompts.json'],
];

// 只有 schema 帶 sections.review_id 的 kind 才接帳本：core $defs.Character.Profile 與
// world.schema.json 有這個欄位，faction 沒有，所以 faction 刻意不在名單內。
const REVIEW_LINKED_KINDS = ['character', 'world'];

/**
 * 帳本 id 一律另鑄 x-tag，不沿用設定文件的 id：world 文件的 id 可能是中文檔名，
 * 而 Review.Document.id 是 Slug。mintXTag 的輸出是 16 位小寫十六進位，必然合於 Slug。
 * subject 仍指向文件本身（<kind>:<document.id>），檔名與 review_id 用鑄出的帳本 id。
 */
function mintLedgerId(kind, documentId) {
  return mintXTag('reviews.id', kind + ':' + documentId);
}

/** 設定文件的審核帳本：以鑄出的帳本 id 為檔名，位置是 .story/reviews/<id>.json。 */
function reviewLedgerFile(layout, ledgerId) {
  return path.join(layout.dir('story.reviews'), ledgerId + '.json');
}

/** 在文件上放 sections.review_id = review:<帳本 id>；不帶該欄位的 kind 回傳 null。 */
function attachReviewRef(document) {
  if (!REVIEW_LINKED_KINDS.includes(document.kind)) return null;
  if (typeof document.id !== 'string' || document.id === '') return null;
  const linked = { id: mintLedgerId(document.kind, document.id), subject: document.kind + ':' + document.id };
  document.sections = { ...(document.sections ?? {}), review_id: 'review:' + linked.id };
  return linked;
}

/** 帳本必須是 Review.Document；不合格的檔只報錯，絕不改寫。 */
function assertReviewLedger(ledger, rel) {
  const schema = SCHEMA_REFS['oh-story/module/review/v1'];
  try {
    jsonSchema.assertValid(schema.$defs['Review.Document'], ledger, 'review 帳本 ' + rel, schema, SCHEMA_REFS);
  } catch (error) {
    throw new BibleError('review 帳本不符合 Review.Document：' + rel + '（' + error.message + '）');
  }
}

/** 已存在的帳本先驗證、再核對它指向同一份文件；三份清單是作者的決定，只核對、不改寫。 */
function verifyReviewLedger(layout, linked) {
  const file = reviewLedgerFile(layout, linked.id);
  if (!isFile(file)) return;
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new BibleError('review 帳本不是合法 JSON：' + layout.rel(file));
  }
  const rel = layout.rel(file);
  assertReviewLedger(ledger, rel);
  if (ledger.id !== linked.id || ledger.subject !== linked.subject) {
    throw new BibleError('review 帳本與設定文件不符，拒絕繼續：' + rel
      + ' 應為 id「' + linked.id + '」subject「' + linked.subject + '」');
  }
}

/** 缺的帳本先驗證再寫入，內容是空的 core $defs.Review.Document；已存在的從不改寫。冪等。 */
function writeReviewLedger(layout, linked) {
  const file = reviewLedgerFile(layout, linked.id);
  if (isFile(file)) return;
  const ledger = {
    schema_version: 1,
    kind: 'review',
    id: linked.id,
    subject: linked.subject,
    candidates: [],
    accepted: [],
    rejected: [],
  };
  assertReviewLedger(ledger, layout.rel(file));
  fsSafe.writeAtomic(file, JSON.stringify(ledger, null, 2) + '\n');
}

function migrateOne(layout, source, target, kind, id, options) {
  // 角色文件的 id 一律是 x-tag；其他 kind 照原本的 id。清單與報告仍用可讀 id。
  const documentId = kind === 'character' ? mintXTag('characters.id', id) : id;
  let document = { schema_version: 1, kind, id: documentId, md_body: fs.readFileSync(source, 'utf8'), sections: {} };
  const structure = STRUCTURE_BY_KIND[kind];
  if (structure !== undefined) {
    // 一次做完：段落直接在記憶體裡從原始 Markdown 拆出，不落地 md_body。
    document = structure(document);
    const remainder = typeof document.md_body === 'string' ? document.md_body : '';
    if (remainder.trim() !== '') {
      throw new BibleError('Markdown 有映射不到段落的內容，拒絕寫入：' + layout.rel(source)
        + ' 剩下：' + JSON.stringify(remainder.trim().slice(0, 80)));
    }
    delete document.md_body;
  }
  // 帳本連結留在寫入路徑：檔案 IO 與 review_id 都在這裡做，structure* 保持純函式。
  const linked = attachReviewRef(document);
  if (linked !== null) verifyReviewLedger(layout, linked);
  const targetText = JSON.stringify(document, null, 2) + '\n';
  let action = 'create';
  if (isFile(target)) action = fs.readFileSync(target, 'utf8') === targetText ? 'unchanged' : 'conflict';
  if (action === 'conflict' && options.force === true) action = 'update';
  if (options.apply === true && (action === 'create' || action === 'update')) {
    fsSafe.writeAtomic(target, targetText);
  }
  // 冪等：已存在的帳本一個位元都不動；只有缺檔時才補一份空帳本。衝突未解決時不動帳本。
  if (options.apply === true && linked !== null && action !== 'conflict') writeReviewLedger(layout, linked);
  return { kind, id, from: layout.rel(source), to: layout.rel(target), action };
}

function migrateSettings(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const groups = options.group === undefined ? GROUPS : GROUPS.filter((group) => group.key === options.group);
  if (groups.length === 0) throw new BibleError('未知的設定群組：' + options.group);
  const rows = [];
  for (const group of groups) {
    const dir = layout.dir(group.dir);
    if (!isDir(dir)) continue;
    const names = fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md') && !name.startsWith('_') && isFile(path.join(dir, name)))
      .sort((left, right) => left.localeCompare(right));
    for (const name of names) {
      const id = path.basename(name, '.md');
      rows.push(migrateOne(layout, path.join(dir, name), path.join(dir, id + '.json'), KIND_BY_GROUP[group.key], id, options));
    }
  }
  if (options.group === undefined) {
    for (const [logical, kind, targetName] of SINGLETONS) {
      const source = layout.path(logical);
      if (!isFile(source) || !source.endsWith('.md')) continue;
      rows.push(migrateOne(layout, source, path.join(layout.dir('settings'), targetName), kind, null, options));
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Markdown body -> declared sections.
// ---------------------------------------------------------------------------

const MIGRATION_MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'migration-map.json'), 'utf8'));

const SECTION_ALIASES = Object.fromEntries(Object.entries(MIGRATION_MAP.settings ?? {}).map(([kind, spec]) => {
  const aliases = {};
  for (const [source, target] of Object.entries(spec.headings ?? {})) (aliases[target] ??= []).push(source);
  return [kind, aliases];
}));

function headingKey(heading) {
  return String(heading)
    .replace(/^[一二三四五六七八九十百]+[、.．]\s*/u, '')
    .replace(/^\d+[、.．]\s*/u, '')
    .replace(/[（(].*$/u, '')
    .replace(/[：:]\s*$/u, '')
    .trim()
    .toLowerCase();
}

function sectionKey(kind, heading) {
  const key = headingKey(heading);
  for (const [id, names] of Object.entries(SECTION_ALIASES[kind] ?? {})) {
    if (names.some((name) => name.toLowerCase() === key)) return id;
  }
  return null;
}

/** Split a Markdown body by ATX headings; the prelude has heading null. */
function splitMarkdownSections(body) {
  const sections = [];
  let current = { heading: null, lines: [] };
  for (const line of String(body).split(/\r?\n/u)) {
    const match = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (match) {
      if (current.heading !== null || current.lines.some((item) => item.trim())) sections.push(current);
      current = { heading: match[1].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading !== null || current.lines.some((item) => item.trim())) sections.push(current);
  return sections;
}

function sectionText(section) {
  return section.lines.join('\n').trim();
}

function parseArcLines(lines) {
  const arc = [];
  for (const line of lines) {
    const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
    if (!bullet) continue;
    let text = bullet[1].trim();
    let chapter;
    const withChapter = /^第\s*(\d+)\s*章\s*[：:｜|]\s*(.+)$/u.exec(text);
    const afterChapter = /^(.+?)\s*[（(]第\s*(\d+)\s*章[）)]\s*$/u.exec(text);
    if (withChapter !== null) {
      chapter = Number(withChapter[1]);
      text = withChapter[2].trim();
    } else if (afterChapter !== null) {
      text = afterChapter[1].trim();
      chapter = Number(afterChapter[2]);
    }
    const parts = text.split(/\s*(?:→|->|⇒)\s*/u);
    const beat = parts[0].trim();
    const change = parts.length > 1 ? parts.slice(1).join(' → ').trim() : undefined;
    if (!beat) continue;
    arc.push({ beat, ...(chapter === undefined ? {} : { chapter }), ...(change === undefined ? {} : { change }) });
  }
  return arc;
}

/** Move a character document's body into its declared sections; unmapped text stays in notes. */
function parseFourStates(text) {
  const states = {};
  const names = { 體面: 'composed', 体面: 'composed', 裂縫: 'crack', 裂缝: 'crack', 失守: 'collapse', 事後: 'after', 事后: 'after' };
  for (const part of String(text).split(/[；;\n]/u)) {
    const match = /(體面|体面|裂縫|裂缝|失守|事後|事后)\s*[＝=：:]\s*(.+)/u.exec(part);
    if (match) states[names[match[1]]] = match[2].trim();
  }
  return states;
}

function assignField(sections, target, value) {
  const dot = target.indexOf('.');
  const section = dot < 0 ? target : target.slice(0, dot);
  const field = dot < 0 ? null : target.slice(dot + 1);
  if (field === null) {
    sections[section] = sections[section] ? sections[section] + '\n' + value : value;
    return;
  }
  if (field === 'four_states') {
    sections[section] = { ...(sections[section] ?? {}), four_states: parseFourStates(value) };
    return;
  }
  const current = sections[section];
  sections[section] = {
    ...(current !== null && typeof current === 'object' && !Array.isArray(current) ? current : {}),
    [field]: value,
  };
}

function structureCharacter(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const fieldMap = MIGRATION_MAP.settings?.character?.fields ?? {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('character', section.heading);
    const text = sectionText(section);
    if (key === 'appearance') {
      sections.body = { summary: text };
    } else if (key === 'psyche') {
      const kept = [];
      const blocks = [];
      let current = null;
      for (const line of section.lines) {
        const labelled = /^\s*(?:[-*]\s*)?\*\*(.+?)\*\*\s*[：:]?\s*(.*)$/u.exec(line);
        if (labelled) {
          if (current) blocks.push(current);
          current = { label: labelled[1], lines: labelled[2] ? [labelled[2]] : [] };
        } else if (current) {
          current.lines.push(line);
        } else {
          blocks.push({ label: null, lines: [line] });
        }
      }
      if (current) blocks.push(current);
      for (const block of blocks) {
        const value = block.lines.join('\n').trim();
        const target = block.label === null ? null : lookup(fieldMap, headingKey(block.label));
        if (target !== null && value) assignField(sections, target, value);
        else kept.push(...(block.label === null ? block.lines : ['**' + block.label + '**', ...block.lines]));
      }
      sections.psyche = { ...(sections.psyche ?? {}), summary: kept.join('\n').trim() };
    } else if (key === 'voice') {
      sections.voice = { register: text };
    } else if (key === 'relations') {
      const ids = [...new Set(section.lines.flatMap((line) => [...line.matchAll(/\brel-\d{4}\b/gu)].map((match) => match[0])))];
      if (ids.length) sections.relations = ids;
      const rest = section.lines.filter((line) => line.trim() && !/\brel-\d{4}\b/u.test(line));
      if (rest.length) notes.push('## 關係（未解析）\n' + rest.join('\n'));
    } else if (key !== null && key.startsWith('dramaturgy_')) {
      const field = key.slice('dramaturgy_'.length);
      if (['want', 'need', 'obstacle', 'stakes', 'secret', 'wound'].includes(field)) {
        sections.dramaturgy = { ...(sections.dramaturgy ?? {}), [field]: text };
      } else {
        notes.push('## ' + section.heading + '\n' + text);
      }
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      const rest = [];
      for (const line of section.lines) {
        const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
        const field = pair === null ? null : lookup(fieldMap, headingKey(pair[1].replace(/\*\*/gu, '')));
        if (field !== null) assignField(sections, field, pair[2].trim());
        else if (line.trim()) rest.push(line);
      }
      if (rest.length) notes.push((section.heading === null ? '' : '## ' + section.heading + '\n') + rest.join('\n'));
    }
  }
  if (sections.identity !== undefined && sections.identity.name === undefined) sections.identity.name = sections.identity.slug ?? document.id;
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

function bulletLines(lines) {
  return lines.map((line) => /^\s*[-*]\s*(.+)$/u.exec(line)?.[1].trim()).filter(Boolean);
}

function tableRows(lines) {
  const rows = [];
  for (const line of lines) {
    const match = /^\s*\|(.+)\|\s*$/u.exec(line);
    if (!match) continue;
    const cells = match[1].split('|').map((cell) => cell.trim());
    if (cells.every((cell) => cell === '' || /^:?-{2,}:?$/u.test(cell))) continue;
    rows.push(cells);
  }
  return rows;
}

function lookup(map, key) {
  for (const [source, target] of Object.entries(map ?? {})) {
    if (headingKey(source) === key) return target;
  }
  return null;
}

/** Move a faction document's body into its sections. */
function structureFaction(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('faction', section.heading);
    const text = sectionText(section);
    const list = bulletLines(section.lines);
    if (key === 'logline') {
      sections.logline = { text: firstLine(text) || text };
    } else if (key === 'identity') {
      sections.identity = { name: document.id };
      if (text) notes.push('## 身分（未解析）\n' + text);
    } else if (key === 'goals') {
      sections.goals = (list.length ? list : [text]).filter(Boolean).map((goal) => ({ goal }));
    } else if (key === 'norms') {
      // core $defs.Norm：文件內穩定 id（norm-001 起，依原文順序）加逐字 statement；同名段落相接。
      const entries = (list.length ? list : [text]).filter(Boolean);
      if (entries.length) {
        const previous = sections.norms ?? [];
        sections.norms = [...previous, ...entries.map((statement, index) => ({
          id: 'norm-' + String(previous.length + index + 1).padStart(3, '0'),
          statement,
        }))];
      }
    } else if (key === 'stance') {
      sections.stance = { reason: text };
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a world document's body into its sections. */
function structureWorld(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  let law = null;
  const ensureLaw = () => (law ??= { id: document.id, statement: '', effects: [] });
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('world', section.heading);
    const text = sectionText(section);
    const list = bulletLines(section.lines);
    if (key === 'logline') {
      sections.logline = { text: firstLine(text) || text };
    } else if (key === 'laws') {
      const laws = (list.length ? list : [text]).filter(Boolean).map((statement) => ({ statement }));
      if (laws.length) sections.laws = laws;
    } else if (key === 'law_statement') {
      if (text) ensureLaw().statement = text;
    } else if (key === 'law_active') {
      if (text) ensureLaw().active_from = text;
    } else if (key === 'law_expire') {
      if (text) ensureLaw().active_until = text;
    } else if (key === 'law_effect') {
      if (text) ensureLaw().effects.push(text);
    } else if (key === 'cost') {
      sections.cost = { price: text };
    } else if (key === 'reveal') {
      sections.reveal = { method: text };
    } else if (key === 'dramatic_role') {
      sections.dramatic_role = { function: text };
    } else if (key === 'mechanics') {
      if (text) (sections.mechanics ??= []).push({ heading: section.heading ?? '', text });
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (law !== null) {
    if (!law.statement) {
      law.statement = firstLine([law.active_from, law.active_until, ...law.effects].filter(Boolean).join(' ')) || document.id;
    }
    sections.laws = [...(sections.laws ?? []), law];
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a premise document's body into its sections. */
function structurePremise(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) {
    const notesText = document.sections?.notes?.text ?? '';
    if (/無外部對標|无外部对标/u.test(notesText) && document.sections?.benchmarks === undefined) {
      return { ...document, sections: { ...document.sections, benchmarks: [] } };
    }
    return document;
  }
  const sections = {};
  const notes = [];
  const fields = { '題材類型': 'genre', '题材类型': 'genre', '核心梗': 'tone', '基調': 'tone', '基调': 'tone' };
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('premise', section.heading);
    const text = sectionText(section);
    if (key === 'direction') {
      for (const line of section.lines) {
        const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
        const field = pair === null ? null : fields[pair[1].trim()];
        if (field) sections.direction = { ...(sections.direction ?? {}), [field]: pair[2].trim() };
        else if (line.trim()) notes.push(line);
      }
    } else if (key === 'selling_points') {
      const points = bulletLines(section.lines).map((line) => ({ point: line }));
      if (points.length) sections.selling_points = points;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (key === 'benchmarks') {
      const items = bulletLines(section.lines).map((line) => {
        const pair = /^(.+?)[：:]\s*(.+)$/u.exec(line);
        return pair ? { work_id: pair[1].trim(), why: pair[2].trim() } : { work_id: line };
      });
      if (items.length) sections.benchmarks = items;
      else if (/無外部對標|无外部对标/u.test(text)) sections.benchmarks = [];
      if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (text) {
      if (/無外部對標|无外部对标/u.test(text) && sections.benchmarks === undefined) sections.benchmarks = [];
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a prose-style document's body into its sections. */
function structureProseStyle(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) {
    const notesText = document.sections?.notes?.text ?? '';
    const dash = /每千字[^。；\n]*?(\d+(?:\.\d+)?)\s*處/u.exec(notesText);
    if (dash && document.sections?.rhythm?.dash_per_1k === undefined) {
      return {
        ...document,
        sections: {
          ...document.sections,
          rhythm: { ...(document.sections?.rhythm ?? {}), dash_per_1k: Number(dash[1]) },
        },
      };
    }
    return document;
  }
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('prose-style', section.heading);
    const text = sectionText(section);
    const dash = /每千字[^。；\n]*?(\d+(?:\.\d+)?)\s*處/u.exec(text);
    if (dash) sections.rhythm = { ...(sections.rhythm ?? {}), dash_per_1k: Number(dash[1]) };
    if (key === 'voice' && text) {
      const voice = { register: text };
      if (text.includes('第三人稱') || text.includes('第三人称')) voice.person = 'third';
      else if (text.includes('第一人稱') || text.includes('第一人称')) voice.person = 'first';
      sections.voice = voice;
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a relationship-map document's body into its sections. */
function structureRelationshipMap(document) {
  const columns = MIGRATION_MAP.settings?.['relationship-map']?.columns ?? {};
  const sections = { ...(document.sections ?? {}) };
  if (Array.isArray(sections.edges)) {
    sections.edges = sections.edges.map((edge, index) => (typeof edge.id === 'string' && edge.id
      ? edge
      : { id: 'rel-' + String(index + 1).padStart(4, '0'), ...edge }));
  }
  const withoutBody = () => (JSON.stringify(sections) === JSON.stringify(document.sections)
    ? document
    : { ...document, sections });
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return withoutBody();
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('relationship-map', section.heading);
    const text = sectionText(section);
    if (key === 'edges') {
      const rows = tableRows(section.lines);
      if (rows.length >= 2) {
        const header = rows[0].map((cell) => lookup(columns, headingKey(cell)));
        for (const row of rows.slice(1)) {
          const raw = {};
          row.forEach((cell, index) => {
            const field = header[index];
            if (field) raw[field] = cell;
          });
          const from = raw.from?.trim();
          const to = raw.to?.trim();
          if (!from || !to) {
            notes.push(row.join('｜'));
            continue;
          }
          (sections.edges ??= []).push({
            id: 'rel-' + String((sections.edges?.length ?? 0) + 1).padStart(4, '0'),
            from: 'character:' + from,
            to: 'character:' + to,
            kind: raw.kind ?? '',
            note: [raw.tendency, raw.state, raw.since, raw.change].filter(Boolean).join('；'),
          });
        }
      } else if (text) {
        notes.push(text);
      }
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a synopsis document's body into its sections. */
function structureSynopsis(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('synopsis', section.heading);
    const text = sectionText(section);
    if (key === 'arc') {
      const arc = bulletLines(section.lines).map((line, index) => {
        const [act, turn] = line.split(/[：:]/u).map((part) => part.trim());
        return { id: 'A' + String(index + 1).padStart(2, '0'), act: act || line, turn: turn ?? '' };
      });
      if (arc.length) sections.arc = arc;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (key === 'ending' && text) {
      sections.ending = { text };
    } else if (key === 'threads') {
      const threads = bulletLines(section.lines).map((line, index) => {
        const idMatch = /^([A-Za-z]\d+)\s*[：:]\s*(.+)$/u.exec(line);
        const rest = idMatch ? idMatch[2] : line;
        const [promise, payoff] = rest.split(/[｜|]/u).map((part) => part.trim());
        return { id: idMatch ? idMatch[1] : 'P' + String(index + 1).padStart(2, '0'), promise, payoff };
      }).filter((thread) => thread.promise);
      if (threads.length) sections.threads = threads;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move a visual-setting document's body into its sections, one entry per bullet. */
function structureVisualSetting(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('visual-setting', section.heading);
    const text = sectionText(section);
    if (key !== null && key !== 'notes') {
      for (const line of bulletLines(section.lines)) {
        const pair = /^(.+?)[：:]\s*(.+)$/u.exec(line);
        const name = pair ? pair[1].trim() : line;
        (sections[key] ??= []).push({ id: name, name, description: pair ? pair[2].trim() : '' });
      }
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** Move an image-prompt set's body into its sections. */
function structureImagePromptSet(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('image-prompt-set', section.heading);
    const text = sectionText(section);
    if (key === 'entries') {
      for (const line of bulletLines(section.lines)) {
        const match = /^(IMG-\d+(?:_v\d+)?)\s*[：:]\s*(.+)$/u.exec(line);
        if (match) (sections.entries ??= []).push({ id: match[1], prompt: match[2].trim() });
        else notes.push(line);
      }
    } else if (key === 'style' && text) {
      sections.style = { summary: text };
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}

/** kind -> 把 Markdown 正文拆成段落的函式；沒有列出的 kind 維持原樣。 */
const STRUCTURE_BY_KIND = {
  character: structureCharacter,
  faction: structureFaction,
  world: structureWorld,
  premise: structurePremise,
  'prose-style': structureProseStyle,
  'relationship-map': structureRelationshipMap,
  synopsis: structureSynopsis,
  'visual-setting': structureVisualSetting,
  'image-prompt-set': structureImagePromptSet,
};

function structureDocument(document) {
  const structure = STRUCTURE_BY_KIND[document.kind];
  return structure === undefined ? document : structure(document);
}

/** Structure migrated JSON documents for the named targets. */
function structureSettings(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const targets = Array.isArray(options.targets) ? options.targets : options.target ? [options.target] : [];
  if (targets.length === 0) throw new UsageError('缺少 --target');
  const groups = { character: 'characters', faction: 'factions', world: 'world' };
  const singletons = {
    premise: 'premise.json',
    synopsis: 'synopsis.json',
    'prose-style': 'style.json',
    'relationship-map': 'relationships.json',
    'visual-setting': 'visual-assets.json',
    'image-prompt-set': 'visual-prompts.json',
  };
  const rows = [];
  for (const raw of targets) {
    const target = String(raw);
    const colon = target.indexOf(':');
    const kind = colon < 0 ? target : target.slice(0, colon);
    const id = colon < 0 ? null : target.slice(colon + 1);
    const group = groups[kind];
    const singleton = singletons[kind];
    if ((group === undefined && singleton === undefined) || (group !== undefined && !id) || (singleton !== undefined && id !== null)) {
      rows.push({ target, action: 'unsupported' });
      continue;
    }
    const file = group !== undefined
      ? path.join(layout.dir('settings.' + group), id + '.json')
      : path.join(layout.dir('settings'), singleton);
    if (!isFile(file)) {
      rows.push({ target, action: 'missing', path: layout.rel(file) });
      continue;
    }
    let document;
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new BibleError('設定文件不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    if (!isObject(document) || document.kind !== kind) {
      rows.push({ target, action: 'unsupported', path: layout.rel(file) });
      continue;
    }
    const structured = structureDocument(document);
    const linked = attachReviewRef(structured);
    if (linked !== null) verifyReviewLedger(layout, linked);
    const text = JSON.stringify(structured, null, 2) + '\n';
    const changed = fs.readFileSync(file, 'utf8') !== text;
    if (options.apply === true && changed) fsSafe.writeAtomic(file, text);
    if (options.apply === true && linked !== null) writeReviewLedger(layout, linked);
    rows.push({ target, action: changed ? 'structured' : 'unchanged', path: layout.rel(file) });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { json: false, help: false, positional: [], values: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === 'json') {
      options.json = true;
      continue;
    }
    if (name === 'help') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      options.values[name] = next;
      index += 1;
    } else {
      options.values[name] = true;
    }
  }
  return options;
}

function requiredOption(options, name) {
  const value = options.values[name];
  if (typeof value !== 'string') throw new UsageError('缺少 --' + name);
  return value;
}

const OUTPUT_DEFS = { list: 'ListOutput', check: 'CheckOutput', index: 'IndexOutput', migrate: 'MigrateOutput', structure: 'StructureOutput' };

function jsonLine(command, payload) {
  try {
    jsonSchema.assertValid({ $ref: '#/$defs/' + OUTPUT_DEFS[command] }, payload, 'bible ' + command + ' 輸出', OUTPUT_SCHEMA, SCHEMA_REFS);
  } catch (error) {
    throw new BibleError(error.message);
  }
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node bible.js list  --book <dir> [--json]',
  '  node bible.js check --book <dir> [--json]',
  '  node bible.js index --book <dir> [--apply] [--json]',
  '  node bible.js migrate --book <dir> [--group characters|factions|world] [--apply] [--force] [--json]',
  '  node bible.js structure --book <dir> --target <kind:id> [--apply] [--json]',
].join('\n');

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const command = options.positional[0];
  if (!command) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  try {
    if (command === 'list') {
      const book = requiredOption(options, 'book');
      const entries = readEntries(book);
      if (options.json) {
        jsonLine('list', { schema: BIBLE_SCHEMA, counts: entries.counts, drafts: entries.drafts, entries: entries.formal });
      } else {
        for (const entry of entries.formal) process.stdout.write(entry.label + '  ' + entry.name + '  ' + entry.path + '\n');
        process.stdout.write('草稿  ' + entries.drafts + '\n');
      }
      return 0;
    }
    if (command === 'check') {
      const book = requiredOption(options, 'book');
      const findings = checkBible(book);
      if (options.json) {
        jsonLine('check', { schema: BIBLE_SCHEMA, findings });
      } else if (!findings.length) {
        process.stdout.write('設定集檢查通過\n');
      } else {
        for (const finding of findings) process.stdout.write(finding.rule + '  ' + finding.path + '  ' + finding.message + '\n');
      }
      return findings.some((finding) => finding.severity === 'error') ? 1 : 0;
    }
    if (command === 'index') {
      const book = requiredOption(options, 'book');
      if (options.values.apply === true) {
        const result = writeIndex(book);
        process.stdout.write((result.changed ? '已重建：' : '無變更：') + result.path + '\n');
      } else {
        const document = buildIndex(book);
        if (options.json) jsonLine('index', { schema: BIBLE_SCHEMA, document });
        else process.stdout.write('將寫入 settings/' + INDEX_FILE + '：設定 ' + document.counts.settings + ' 筆、疑似重複 ' + document.duplicates.length + ' 組（乾跑）\n');
      }
      return 0;
    }
    if (command === 'migrate') {
      const rows = migrateSettings(requiredOption(options, 'book'), {
        group: options.values.group,
        apply: options.values.apply === true,
        force: options.values.force === true,
      });
      if (options.json) {
        jsonLine('migrate', { schema: BIBLE_SCHEMA, rows });
      } else if (!rows.length) {
        process.stdout.write('（沒有可遷移的 Markdown 設定）\n');
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.kind + ':' + row.id + '  ' + row.to + '\n');
      }
      return 0;
    }
    if (command === 'structure') {
      const rows = structureSettings(requiredOption(options, 'book'), {
        target: requiredOption(options, 'target'),
        apply: options.values.apply === true,
      });
      if (options.json) {
        jsonLine('structure', { schema: BIBLE_SCHEMA, rows });
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.target + (row.path ? '  ' + row.path : '') + '\n');
      }
      return 0;
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return error instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  BIBLE_SCHEMA,
  BibleError,
  GROUPS,
  INDEX_FILE,
  UsageError,
  buildIndex,
  checkBible,
  findDuplicates,
  looseNorm,
  main,
  migrateSettings,
  parseFrontmatter,
  readEntries,
  strictNorm,
  structureSettings,
  writeIndex,
};
