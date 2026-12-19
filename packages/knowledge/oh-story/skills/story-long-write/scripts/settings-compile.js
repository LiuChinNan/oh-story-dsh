#!/usr/bin/env node
'use strict';
/**
 * settings-compile.js - compile concept JSON into class chronicles.
 *
 * A concept file is the source of truth:
 *   {book}/settings/{category}/concept/{CLASS}_{YEAR}_{SUBCONCEPT}.json
 *
 * Each concept points at a Review ledger (review_id). The ledger holds raw_inputs,
 * candidates, accepted and rejected entries; compile projects accepted + candidate
 * entries, flattens every effect, sorts by story date then input order, and writes
 * one class chronicle per CLASS:
 *   {book}/settings/{category}/chronicle/{CLASS}.json
 * It also writes the full chronicle:
 *   {book}/settings/world/chronicle/YEAR_MON_DATE.json
 * The chronicle lives in its own `chronicle/` directory: `settings/world/<id>.json`
 * is the authored world document, and a derived read model must not share its path.
 *
 * project filters the full chronicle by a date range into a standalone JSON
 * that an Outline-Volume file can reference.
 *
 * Concept document:
 *   { schema_version, kind: "concept", id, topic, name, type?, subtype?, status?,
 *     review_id: "review:<id>" }
 * The three phase groups are not stored in the concept file: they are projected
 * from the Review ledger at .story/reviews/<id>.json (raw_inputs, candidates,
 * accepted, rejected). The ledger is the decision source; the concept file keeps
 * metadata only. A concept file that still carries phase lists is refused.
 * Phase:
 *   { active_from, active_until, effects: [Effect] }
 * Effect:
 *   { effect_id?, text, awareness?, visibility?, apply?: { target_kind, target_id, trait } }
 *
 * Dates accept YYYY, YYYY-MM, YYYY-QN and YYYY-MM-DD. from may be 0000
 * (year undecided), to may be 9999 (open ended), and from must not be later
 * than to. Sorting uses an expanded key; the original string is preserved.
 *
 * CLI:
 *   node settings-compile.js compile --book <dir> [--json]
 *   node settings-compile.js project --book <dir> --from <date> --to <date> --out <path>
 *   node settings-compile.js check   --book <dir> [--json]
 *
 * Exit codes: 0 ok, 1 invalid, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutLib = require('./layout.js');
const { parseFrontmatter } = require('./book_lint.js');
const { evaluateGrantCondition, grantConditionFields } = require('./grant-condition.js');
const { isXTagId } = require('./x-tag.js');

const CATEGORIES = ['world', 'character', 'fiction', 'asset'];
const CONCEPT_DIR = 'concept';
const TOPIC_FILE_KIND = 'topic-chronicle';
const CHRONICLE_KIND = 'chronicle';
const PROJECTION_KIND = 'chronicle-projection';
const CHRONICLE_BASENAME = 'YEAR_MON_DATE';
const AWARENESS = ['known', 'subconscious', 'denied'];
const VISIBILITY = ['public', 'secret'];
const APPLY_TARGETS = ['character', 'faction', 'species'];

const DATA_DIR = path.join(__dirname, '..', 'references', 'data');
const CHRONICLE_SCHEMA = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'chronicle.schema.json'), 'utf8'));
const TOPIC_CHRONICLE_SCHEMA = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'topic-chronicle.schema.json'), 'utf8'));
const PROJECTION_SCHEMA = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'chronicle-projection.schema.json'), 'utf8'));
const CORE_SCHEMA = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'core.schema.json'), 'utf8'));
const INTIMACY_SCHEMA = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'intimacy.module.schema.json'), 'utf8'));
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(DATA_DIR), 'oh-story/chronicle/v1': CHRONICLE_SCHEMA, 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA };

/** Validate before writing: an invalid chronicle never reaches the disk. */
function assertDocumentSchema(schema, value, label) {
  try {
    jsonSchema.assertValid(schema, value, label, schema, SCHEMA_REFS);
  } catch (error) {
    throw new SettingsCompileError(error.message);
  }
}
const CLASS_RE = /^[^\s/\\\0]+$/u;
const DATE_RE = /^(?:\d{4}|\d{4}-\d{2}|\d{4}-Q[1-4]|\d{4}-\d{2}-\d{2})$/u;

class SettingsCompileError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'SettingsCompileError';
    if (details !== undefined) this.details = details;
  }
}

class UsageError extends SettingsCompileError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function requireBook(book) {
  if (typeof book !== 'string' || book.trim() === '') throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new SettingsCompileError('書目錄不存在：' + root);
  return root;
}

function resolvePath(book, relative, label) {
  return fsSafe.resolveInside(book, relative, label, { ErrorClass: SettingsCompileError });
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw new SettingsCompileError('缺少 ' + label);
  return value.trim();
}

function requireCategory(category) {
  if (category === undefined || category === null || category === '') return 'world';
  if (!CATEGORIES.includes(category)) {
    throw new SettingsCompileError('category 必須是 ' + CATEGORIES.join('/') + '：' + String(category));
  }
  return category;
}

/** Validate one story date and keep its original spelling. */
function parseStoryDate(text, label) {
  if (typeof text !== 'string' || !DATE_RE.test(text)) {
    throw new SettingsCompileError(label + ' 必須是 YYYY、YYYY-MM、YYYY-QN 或 YYYY-MM-DD：' + String(text));
  }
  if (/^\d{4}$/u.test(text)) return text;
  if (/^\d{4}-\d{2}$/u.test(text)) {
    const month = Number(text.slice(5));
    if (month < 1 || month > 12) throw new SettingsCompileError(label + ' 月份不合法：' + text);
    return text;
  }
  if (/^\d{4}-Q[1-4]$/u.test(text)) return text;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new SettingsCompileError(label + ' 不是有效日期：' + text);
  }
  return text;
}

/** Expanded key for ordering: 2029-Q2 becomes 2029-04-01. */
function sortKey(text) {
  if (text === '0000') return '0000-00-00';
  if (/^\d{4}$/u.test(text)) return text + '-01-01';
  if (/^\d{4}-\d{2}$/u.test(text)) return text + '-01';
  if (/^\d{4}-Q[1-4]$/u.test(text)) {
    const month = (Number(text.slice(6)) - 1) * 3 + 1;
    return text.slice(0, 4) + '-' + String(month).padStart(2, '0') + '-01';
  }
  return text;
}

function checkRange(phase, label) {
  const from = parseStoryDate(phase.active_from, label + '.active_from');
  const to = parseStoryDate(phase.active_until, label + '.active_until');
  if (from === '9999') throw new SettingsCompileError(label + '.active_from 不可為 9999');
  if (to === '0000') throw new SettingsCompileError(label + '.active_until 不可為 0000');
  if (sortKey(from) > sortKey(to)) throw new SettingsCompileError(label + ' 的 active_from 晚於 active_until：' + from + ' > ' + to);
  return { from, to };
}

function parseApply(apply, label) {
  if (!isObject(apply)) throw new SettingsCompileError(label + ' apply 必須是物件');
  const targetKind = apply.target_kind;
  if (!APPLY_TARGETS.includes(targetKind)) {
    throw new SettingsCompileError(label + ' apply.target_kind 必須是 ' + APPLY_TARGETS.join('/') + '：' + String(targetKind));
  }
  for (const field of ['target_id', 'trait_id']) {
    if (!isXTagId(apply[field])) {
      throw new SettingsCompileError(label + ' apply.' + field + ' 必須是 16 位小寫 x-tag id：' + String(apply[field]));
    }
  }
  const parsed = { target_kind: targetKind, target_id: apply.target_id, trait: apply.trait_id };
  if (apply.when !== undefined) {
    if (!isObject(apply.when)) throw new SettingsCompileError(label + ' apply.when 必須是物件');
    parsed.when = apply.when;
  }
  return parsed;
}

function parseEffect(raw, label) {
  if (!isObject(raw)) throw new SettingsCompileError(label + ' 必須是物件');
  const effect = { text: requireText(raw.text, label + ' text') };
  if (raw.effect_id !== undefined) effect.effect_id = requireText(raw.effect_id, label + ' effect_id');
  if (raw.awareness !== undefined) {
    if (!AWARENESS.includes(raw.awareness)) throw new SettingsCompileError(label + ' awareness 必須是 ' + AWARENESS.join('/'));
    effect.awareness = raw.awareness;
  }
  if (raw.visibility !== undefined) {
    if (!VISIBILITY.includes(raw.visibility)) throw new SettingsCompileError(label + ' visibility 必須是 ' + VISIBILITY.join('/'));
    effect.visibility = raw.visibility;
  }
  if (raw.apply !== undefined) effect.apply = parseApply(raw.apply, label);
  return effect;
}

function parsePhase(raw, label) {
  if (!isObject(raw)) throw new SettingsCompileError(label + ' 必須是物件');
  const { from, to } = checkRange(raw, label);
  if (!Array.isArray(raw.effects) || raw.effects.length === 0) {
    throw new SettingsCompileError(label + ' effects 必須是非空陣列');
  }
  return {
    active_from: from,
    active_until: to,
    effects: raw.effects.map((effect, index) => parseEffect(effect, label + '.effects[' + index + ']')),
  };
}

/**
 * Read the Review ledger a concept points at. Path: .story/reviews/<id>.json.
 * The ledger is the decision source; the concept file keeps only metadata.
 */
function readConceptReview(book, concept, file) {
  const ref = concept.review_id;
  if (typeof ref !== 'string' || !ref.startsWith('review:')) {
    throw new SettingsCompileError(file + ' review_id 必須是 review:<id>：' + String(ref));
  }
  const ledgerId = ref.slice('review:'.length);
  if (!ledgerId) throw new SettingsCompileError(file + ' review_id 缺少帳本 id');
  const dir = layoutLib.resolveBookLayout(book).dir('story.reviews');
  const ledgerFile = path.join(dir, ledgerId + '.json');
  if (!fs.existsSync(ledgerFile)) throw new SettingsCompileError(file + ' 指向的 Review 帳本不存在：' + ledgerFile);
  const ledger = fsSafe.readJsonFile(ledgerFile, 'review 帳本', { ErrorClass: SettingsCompileError });
  if (!isObject(ledger) || ledger.kind !== 'review' || ledger.schema_version !== 1) {
    throw new SettingsCompileError(file + ' 的 Review 帳本格式不正確：' + ledgerFile);
  }
  if (ledger.id !== ledgerId) {
    throw new SettingsCompileError(file + ' 的 Review 帳本 id 不符：' + ledger.id + ' != ' + ledgerId);
  }
  if (ledger.subject !== 'concept:' + concept.id) {
    throw new SettingsCompileError(file + ' 的 Review 帳本 subject 必須是 concept:' + concept.id + '：' + String(ledger.subject));
  }
  return ledger;
}

/** Project the Review ledger into the three phase groups compile understands. */
function phasesFromReview(ledger, file) {
  const groups = { accepted: 'accepted', candidate: 'candidates', rejected: 'rejected' };
  // A candidate that already has a decision is history, not a pending proposal: it
  // must not compile again as a candidate when its accepted copy is also present.
  const decided = new Set();
  for (const list of ['accepted', 'rejected']) {
    for (const entry of Array.isArray(ledger[list]) ? ledger[list] : []) {
      if (entry !== null && typeof entry === 'object' && typeof entry.candidate_slug === 'string') decided.add(entry.candidate_slug);
    }
  }
  const phases = {};
  const seen = new Map();
  for (const [key, list] of Object.entries(groups)) {
    const entries = ledger[list];
    if (!Array.isArray(entries)) throw new SettingsCompileError(file + ' 的 Review 帳本缺少 ' + list + ' 陣列');
    phases[key] = entries
      .map((entry, index) => {
        const label = file + ' review.' + list + '[' + index + ']';
        if (!isObject(entry)) throw new SettingsCompileError(label + ' 必須是物件');
        if (typeof entry.id !== 'string' || !entry.id) throw new SettingsCompileError(label + ' 缺少 id');
        if (seen.has(entry.id)) {
          throw new SettingsCompileError(file + ' 的 Review 帳本 id 重複：' + entry.id + ' 同時在 ' + seen.get(entry.id) + ' 與 ' + list);
        }
        seen.set(entry.id, list);
        if (entry.content === undefined) throw new SettingsCompileError(label + ' 缺少 content');
        return { id: entry.id, phase: parsePhase(entry.content, label + '.content') };
      })
      .filter((item) => key !== 'candidate' || !decided.has(item.id))
      .map((item) => item.phase);
  }
  return phases;
}

function parseConcept(raw, file, book) {
  if (!isObject(raw)) throw new SettingsCompileError(file + ' 必須是 JSON 物件');
  if (raw.schema_version !== 1) throw new SettingsCompileError(file + ' schema_version 必須是 1');
  if (raw.kind !== 'concept') throw new SettingsCompileError(file + ' kind 必須是 concept');
  if (!isXTagId(raw.id)) throw new SettingsCompileError(file + ' id 必須是 16 位小寫 x-tag id');
  const conceptTopic = requireText(raw.topic, file + ' topic');
  if (!CLASS_RE.test(conceptTopic)) throw new SettingsCompileError(file + ' topic 不可含路徑分隔符');
  const name = requireText(raw.name, file + ' name');
  for (const legacy of ['accepted_items', 'current_proposal', 'rejected_items', 'accepted', 'candidate', 'rejected']) {
    if (raw[legacy] !== undefined) {
      throw new SettingsCompileError(file + ' 仍有 ' + legacy + '：概念檔只留中繼資料，phase 移到 Review 帳本');
    }
  }
  const ledger = readConceptReview(book, raw, file);
  const phases = phasesFromReview(ledger, file);
  return {
    file,
    schema_version: 1,
    kind: 'concept',
    id: raw.id,
    topic: conceptTopic,
    name,
    type: raw.type,
    subtype: raw.subtype,
    status: raw.status,
    accepted: phases.accepted,
    candidate: phases.candidate,
    rejected: phases.rejected,
  };
}

function conceptDir(book, category) {
  return path.join(book, 'settings', category, CONCEPT_DIR);
}

/** Read every concept JSON under one category, sorted by file name. */
function readConcepts(book, category) {
  const dir = conceptDir(book, category);
  if (!isDir(dir)) return { dir, concepts: [] };
  const concepts = [];
  for (const name of fs.readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    const file = path.join(dir, name);
    let raw;
    try {
      raw = fsSafe.readJsonFile(file, 'concept', { ErrorClass: SettingsCompileError });
    } catch (error) {
      throw new SettingsCompileError(error.message);
    }
    concepts.push(parseConcept(raw, name, book));
  }
  return { dir, concepts };
}

/** Flatten accepted + candidate into dated entries, keeping input order. */
function entriesOf(concept, sequenceStart) {
  const entries = [];
  let sequence = sequenceStart;
  for (const group of ['accepted', 'candidate']) {
    for (const phase of concept[group]) {
      for (const effect of phase.effects) {
        entries.push({
          concept_id: concept.id,
          topic: concept.topic,
          name: concept.name,
          active_from: phase.active_from,
          active_until: phase.active_until,
          effect_id: effect.effect_id ?? null,
          text: effect.text,
          awareness: effect.awareness ?? null,
          visibility: effect.visibility ?? null,
          apply: effect.apply ?? null,
          sequence,
          sort_key: sortKey(phase.active_from),
        });
        sequence += 1;
      }
    }
  }
  return { entries, sequence };
}

function byDateThenSequence(left, right) {
  return left.sort_key.localeCompare(right.sort_key) || left.sequence - right.sequence;
}

function stripSort(entry) {
  const { sort_key: _ignored, sequence: _sequence, ...rest } = entry;
  return rest;
}

const APPLY_FACT_NAMES = new Set(['topic', 'name', 'status', 'type', 'subtype', 'age', 'gender', 'role']);

function markdownFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out.sort();
}

function listValue(raw) {
  const text = String(raw).trim();
  if (!text.startsWith('[') || !text.endsWith(']')) return text ? [text] : [];
  return text.slice(1, -1).split(',').map((item) => item.trim()).filter(Boolean);
}

/** Facts from one character file's flat frontmatter; age stays an integer. */
function frontmatterFacts(file) {
  const parsed = parseFrontmatter(fs.readFileSync(file, 'utf8'));
  const facts = {};
  for (const { key, value } of parsed.pairs) {
    if (value === '') continue;
    if (key === 'age' && /^-?\d+$/.test(value)) facts.age = Number(value);
    else facts[key] = value;
  }
  return facts;
}

/** Character facts indexed by display name and alias, for a conditional apply. */
function characterFacts(book) {
  const byName = new Map();
  const dir = layoutLib.resolveBookLayout(book).dir('settings.characters');
  for (const file of markdownFiles(dir)) {
    const facts = frontmatterFacts(file);
    const aliases = facts.aliases ? listValue(facts.aliases) : [];
    delete facts.aliases;
    for (const name of [facts.name, ...aliases].filter(Boolean)) byName.set(name, facts);
  }
  return byName;
}

/** Facts one apply condition can read: the target concept plus its character file. */
function applyFacts(apply, conceptById, people) {
  const concept = conceptById.get(apply.target_id);
  if (!concept) throw new SettingsCompileError('apply.target_id 找不到對應概念 ' + apply.target_id);
  const facts = {};
  for (const key of ['topic', 'name', 'status', 'type', 'subtype']) {
    if (concept[key] !== undefined) facts[key] = concept[key];
  }
  const person = people.get(concept.name);
  if (person) Object.assign(facts, person);
  return facts;
}

/** Compile all categories in memory: class chronicles plus the full chronicle. */
function build(book) {
  const topics = new Map();
  const all = [];
  let sequence = 0;
  const byCategory = CATEGORIES.map((category) => ({ category, concepts: readConcepts(book, category).concepts }));
  const conceptById = new Map();
  for (const { concepts } of byCategory) for (const concept of concepts) conceptById.set(concept.id, concept);
  const people = characterFacts(book);
  for (const { category, concepts } of byCategory) {
    for (const concept of concepts) {
      const result = entriesOf(concept, sequence);
      sequence = result.sequence;
      for (const entry of result.entries) {
        if (entry.apply && entry.apply.when !== undefined) {
          const { when, ...rest } = entry.apply;
          entry.apply = evaluateGrantCondition(when, applyFacts(entry.apply, conceptById, people)) ? rest : null;
        }
        const withCategory = { ...entry, category };
        all.push(withCategory);
        const key = category + '/' + concept.topic;
        if (!topics.has(key)) topics.set(key, { topic: concept.topic, category, entries: [] });
        topics.get(key).entries.push(withCategory);
      }
    }
  }
  for (const item of topics.values()) item.entries.sort(byDateThenSequence);
  all.sort(byDateThenSequence);
  return { topics, chronicle: all };
}

function classDoc(item) {
  return {
    schema_version: 1,
    kind: TOPIC_FILE_KIND,
    topic: item.topic,
    category: item.category,
    entries: item.entries.map(stripSort),
  };
}

function chronicleDoc(entries) {
  return { schema_version: 1, kind: CHRONICLE_KIND, entries: entries.map(stripSort) };
}

function outputPaths(book) {
  return {
    chronicle: path.join(book, 'settings', 'world', 'chronicle', CHRONICLE_BASENAME + '.json'),
  };
}

function classPath(book, item) {
  return path.join(book, 'settings', item.category, 'chronicle', item.topic + '.json');
}

/** Write class chronicles and the full chronicle. */
function compile(book) {
  const root = requireBook(book);
  const { topics, chronicle } = build(root);
  const written = [];
  for (const item of [...topics.values()].sort((a, b) => (a.category + a.topic).localeCompare(b.category + b.topic))) {
    const file = classPath(root, item);
    const document = classDoc(item);
    assertDocumentSchema(TOPIC_CHRONICLE_SCHEMA, document, '分類編年史');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fsSafe.writeAtomic(file, JSON.stringify(document, null, 2) + '\n');
    written.push({ file, entries: item.entries.length });
  }
  const { chronicle: chronicleFile } = outputPaths(root);
  const chronicleDocument = chronicleDoc(chronicle);
  assertDocumentSchema(CHRONICLE_SCHEMA, chronicleDocument, '編年史');
  fs.mkdirSync(path.dirname(chronicleFile), { recursive: true });
  fsSafe.writeAtomic(chronicleFile, JSON.stringify(chronicleDocument, null, 2) + '\n');
  return { written, chronicle: chronicleFile, entries: chronicle.length };
}

/** Filter the full chronicle by a date range into a standalone projection. */
function project(book, options = {}) {
  const root = requireBook(book);
  const from = parseStoryDate(options.from, '--from');
  const to = parseStoryDate(options.to, '--to');
  if (from === '9999' || to === '0000' || sortKey(from) > sortKey(to)) {
    throw new SettingsCompileError('--from 必須早於或等於 --to，且不可 from:9999／to:0000');
  }
  if (options.out === undefined) throw new UsageError('缺少 --out');
  const out = resolvePath(root, options.out, 'out');
  if (!out.relative.endsWith('.json')) throw new SettingsCompileError('--out 必須是 .json');
  const { chronicle: chronicleFile } = outputPaths(root);
  if (!fs.existsSync(chronicleFile)) throw new SettingsCompileError('找不到編年史，先跑 compile：' + chronicleFile);
  const document = fsSafe.readJsonFile(chronicleFile, 'chronicle', { ErrorClass: SettingsCompileError });
  if (!isObject(document) || !Array.isArray(document.entries)) throw new SettingsCompileError('編年史格式不正確：' + chronicleFile);
  const low = sortKey(from);
  const high = sortKey(to);
  const entries = document.entries.filter((entry) => {
    const start = sortKey(String(entry.active_from));
    const end = entry.active_until === undefined ? start : sortKey(String(entry.active_until));
    return start <= high && end >= low;
  });
  const projection = {
    schema_version: 1,
    kind: PROJECTION_KIND,
    range: { active_from: from, active_until: to },
    entries,
  };
  fs.mkdirSync(path.dirname(out.target), { recursive: true });
  assertDocumentSchema(PROJECTION_SCHEMA, projection, '編年史投影');
  fsSafe.writeAtomic(out.target, JSON.stringify(projection, null, 2) + '\n');
  return { out: out.target, entries: entries.length };
}

/** Validate every concept and check that the compiled files are current. */
function check(book) {
  const root = requireBook(book);
  const errors = [];
  const ids = new Map();
  for (const category of CATEGORIES) {
    const { concepts } = readConcepts(root, category);
    for (const concept of concepts) {
      if (ids.has(concept.id)) {
        errors.push('x-tag id 重複：' + concept.id + '（' + ids.get(concept.id) + ' 與 ' + category + '/' + concept.file + '）');
      } else {
        ids.set(concept.id, category + '/' + concept.file);
      }
    }
  }
  for (const category of CATEGORIES) {
    const { concepts } = readConcepts(root, category);
    for (const concept of concepts) {
      for (const phase of [...concept.accepted, ...concept.candidate, ...concept.rejected]) {
        for (const effect of phase.effects) {
          if (effect.apply && !ids.has(effect.apply.target_id)) {
            errors.push(category + '/' + concept.file + '：apply.target_id 找不到對應概念 ' + effect.apply.target_id);
          }
          if (effect.apply && effect.apply.when !== undefined) {
            for (const field of grantConditionFields(effect.apply.when)) {
              if (!APPLY_FACT_NAMES.has(field.split(':')[0])) {
                errors.push(category + '/' + concept.file + '：apply.when 未知 fact ' + field);
              }
            }
          }
        }
      }
    }
  }
  const { topics, chronicle } = build(root);
  for (const item of topics.values()) {
    const file = classPath(root, item);
    if (!fs.existsSync(file)) {
      errors.push('尚未編譯：' + file);
      continue;
    }
    const disk = fsSafe.readJsonFile(file, 'class chronicle', { ErrorClass: SettingsCompileError });
    if (JSON.stringify(disk) !== JSON.stringify(classDoc(item))) errors.push('與磁碟不一致：' + file);
  }
  const { chronicle: chronicleFile } = outputPaths(root);
  if (!fs.existsSync(chronicleFile)) {
    errors.push('尚未編譯：' + chronicleFile);
  } else {
    const disk = fsSafe.readJsonFile(chronicleFile, 'chronicle', { ErrorClass: SettingsCompileError });
    if (JSON.stringify(disk) !== JSON.stringify(chronicleDoc(chronicle))) errors.push('與磁碟不一致：' + chronicleFile);
  }
  return { ok: errors.length === 0, errors, concepts: ids.size, entries: chronicle.length };
}

function parseArgs(argv) {
  const options = { command: undefined, book: undefined, category: undefined, from: undefined, to: undefined, out: undefined, json: false };
  const rest = [...argv];
  options.command = rest.shift();
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (!arg.startsWith('--')) throw new UsageError('未知參數：' + arg);
    const value = rest.shift();
    if (value === undefined || value.startsWith('--')) throw new UsageError(arg + ' 需要值');
    options[arg.slice(2)] = value;
  }
  return options;
}

const USAGE = 'Usage: node settings-compile.js <compile|project|check> --book <dir> [--category <id>] [--from <date> --to <date> --out <path>] [--json]\n';

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(error.message + '\n' + USAGE);
    return 2;
  }
  try {
    if (options.command === 'compile') {
      const result = compile(options.book);
      process.stdout.write('compiled ' + result.written.length + ' class file(s), ' + result.entries + ' entries -> ' + result.chronicle + '\n');
      return 0;
    }
    if (options.command === 'project') {
      const result = project(options.book, options);
      process.stdout.write('projected ' + result.entries + ' entries -> ' + result.out + '\n');
      return 0;
    }
    if (options.command === 'check') {
      const report = check(options.book);
      if (options.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      else process.stdout.write('settings-compile check ' + (report.ok ? 'OK' : 'FAILED') + ' (' + report.concepts + ' concepts, ' + report.entries + ' entries)\n');
      for (const error of report.errors) process.stderr.write('  ' + error + '\n');
      return report.ok ? 0 : 1;
    }
    throw new UsageError('未知指令：' + String(options.command));
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(error.message + '\n' + USAGE);
      return 2;
    }
    process.stderr.write(error.message + '\n');
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  SettingsCompileError,
  UsageError,
  parseStoryDate,
  sortKey,
  parseConcept,
  build,
  compile,
  project,
  check,
  main,
};
