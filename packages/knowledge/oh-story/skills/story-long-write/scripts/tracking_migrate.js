#!/usr/bin/env node
'use strict';
/**
 * tracking_migrate.js - wrap Markdown tracking views as JSON.
 *
 * Tracking views are derived from _tracking-state.json by tracking_commit.js.
 * This script does not change the generator and does not move the ledger: it
 * writes one JSON document next to each Markdown view, splitting the Markdown
 * into its declared sections in the same pass. Text that maps to no section
 * only stays out when that kind's schema has a `notes` section; otherwise the
 * file is refused and nothing is written.
 *
 *   tracking/context.md             -> tracking/context.json             (tracking-context)
 *   tracking/foreshadow.md          -> tracking/foreshadow.json          (tracking-foreshadow)
 *   tracking/records/ch-001.md      -> tracking/records/ch-001.json      (tracking-record, id "1")
 *   tracking/characters/{name}.md   -> tracking/characters/{name}.json   (tracking-character)
 *   tracking/timeline/{name}.md     -> tracking/timeline/{name}.json     (tracking-timeline)
 *
 * The .md file is never changed or deleted. Existing JSON is never overwritten
 * unless identical (unchanged) or --force is given (update).
 *
 * CLI:
 *   node tracking_migrate.js migrate --book <dir> [--apply] [--force] [--json]
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const layoutModule = require('./layout.js');
const { mintXTag } = require('./x-tag.js');

const SCHEMA = 'story-tracking-migrate/v1';

class TrackingMigrateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TrackingMigrateError';
  }
}

class UsageError extends TrackingMigrateError {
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

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new TrackingMigrateError('書目錄不存在：' + root);
  return root;
}

/** The kind and logical id of one tracking view, or undefined when it is not a known view. */
const X_TAG_RE = /^[0-9a-f]{16}$/u;
function characterFileId(id) {
  return X_TAG_RE.test(String(id)) ? String(id) : mintXTag('characters.id', String(id));
}

function matchView(relative) {
  const parts = relative.split('/');
  if (parts[0] !== 'tracking') return undefined;
  const name = parts.at(-1);
  if (!name.endsWith('.md')) return undefined;
  const stem = name.slice(0, -3);
  if (parts.length === 2 && stem === 'context') return { kind: 'tracking-context', id: stem };
  if (parts.length === 2 && stem === 'foreshadow') return { kind: 'tracking-foreshadow', id: stem };
  if (parts.length === 3 && parts[1] === 'records') {
    const match = /^(?:ch-(\d+)|第(\d+)章)$/u.exec(stem);
    return match ? { kind: 'tracking-record', id: String(Number(match[1] ?? match[2])) } : undefined;
  }
  if (parts.length === 3 && parts[1] === 'characters') return { kind: 'tracking-character', id: stem };
  if (parts.length === 3 && parts[1] === 'timeline') return { kind: 'tracking-timeline', id: stem };
  return undefined;
}

/**
 * True when tracking_commit owns the views because the book has a valid ledger.
 * A legacy book without one keeps the Markdown migration.
 */
function hasTrackingLedger(book) {
  try {
    require('./tracking_commit.js').loadState(book);
    return true;
  } catch {
    return false;
  }
}

/** Plan or apply the Markdown -> JSON migration for tracking views. */
function migrateTracking(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const trackingDir = layout.dir('tracking');
  if (!isDir(trackingDir)) return [];
  const owned = hasTrackingLedger(root);
  const rows = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const relative = layout.rel(full);
      const match = matchView(relative);
      if (!match) continue;
      if (owned && match.kind !== 'tracking-record') continue;
      const targetId = match.kind === 'tracking-character' ? characterFileId(match.id) : match.id;
      const target = match.kind === 'tracking-character' ? path.join(path.dirname(full), targetId + '.json') : full.slice(0, -3) + '.json';
      let document = { schema_version: 1, kind: match.kind, id: targetId, ...(match.kind === 'tracking-character' ? { slug: match.id } : {}), md_body: fs.readFileSync(full, 'utf8'), sections: {} };
      const structurer = TRACKING_STRUCTURERS[match.kind];
      if (structurer !== undefined) {
        // 一次做完：段落直接在記憶體裡從原始 Markdown 拆出。
        document = structurer.structure(document);
        const remainder = typeof document.md_body === 'string' ? document.md_body.trim() : '';
        if (remainder !== '') {
          // 該 kind 的 schema 沒有 notes：宁可拒絕，也不寫出 schema 不接受的 JSON。
          throw new TrackingMigrateError('Markdown 有映射不到段落的內容，拒絕寫入 ' + match.kind + '：'
            + relative + ' 剩下：' + JSON.stringify(remainder.slice(0, 80)));
        }
        delete document.md_body;
      }
      const targetText = JSON.stringify(document, null, 2) + '\n';
      let action = 'create';
      if (isFile(target)) action = fs.readFileSync(target, 'utf8') === targetText ? 'unchanged' : 'conflict';
      if (action === 'conflict' && options.force === true) action = 'update';
      if (options.apply === true && (action === 'create' || action === 'update')) {
        fsSafe.writeAtomic(target, targetText);
      }
      rows.push({ kind: match.kind, id: match.id, from: relative, to: layout.rel(target), action });
    }
  };
  walk(trackingDir);
  return rows;
}

// ---------------------------------------------------------------------------
// Structure pass: tracking view Markdown -> sections.
// ---------------------------------------------------------------------------

const MIGRATION_MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'migration-map.json'), 'utf8'));

const CHARACTER_FIELDS = MIGRATION_MAP.tracking?.['tracking-character']?.fields ?? {};

const CHARACTER_LISTS = MIGRATION_MAP.tracking?.['tracking-character']?.lists ?? {};

/** Move a rendered character snapshot into its sections; metadata stays in body. */
function structureTrackingCharacter(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = { ...(document.sections ?? {}) };
  if (sections.meta !== undefined && sections.header === undefined) sections.header = sections.meta;
  delete sections.meta;
  const remainder = [];
  const meta = {};
  const absorbMeta = (line) => {
    if (!metaLine(line, meta)) return false;
    sections.header = meta;
    return true;
  };
  let list = null;
  for (const line of document.md_body.split(/\r?\n/u)) {
    const heading = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      const title = /^(.+?)｜(?:當前狀態|当前状态)$/u.exec(heading[1].trim());
      if (title) {
        meta.title = title[1].trim();
        sections.header = meta;
        continue;
      }
      list = CHARACTER_LISTS[heading[1].trim()] ?? null;
      if (list === null) remainder.push(line);
      continue;
    }
    const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
    if (list !== null) {
      const text = bullet ? bullet[1].trim() : line.trim();
      // The Markdown renderer writes "无" for an empty list; it is not an entry.
      if (text && text !== '无' && text !== '無') (sections[list] ??= []).push(text);
      continue;
    }
    if (absorbMeta(line)) continue;
    const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
    const field = pair === null ? null : CHARACTER_FIELDS[pair[1].trim()];
    if (field !== null && field !== undefined) sections[field] = pair[2].trim();
    else if (line.trim()) remainder.push(line);
  }
  return keepAsNotes({ ...document, sections }, remainder.join('\n').trim(), 'tracking-character');
}

function headingKey(value) {
  return String(value).replace(/[（(].*$/u, '').trim().toLowerCase();
}

function lookup(map, key) {
  for (const [source, target] of Object.entries(map ?? {})) {
    if (headingKey(source) === key) return target;
  }
  return null;
}

function splitSections(body) {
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

function chapterNumber(text) {
  if (text === undefined || text === null) return null;
  const match = /(\d+)/u.exec(String(text));
  return match === null ? null : Number(match[1]);
}

/**
 * Put text that maps to no section into sections.notes when the kind's schema
 * has one; otherwise leave it on md_body so the caller can refuse the file.
 * The raw Markdown body is never persisted as md_body.
 */
function keepAsNotes(next, rest, kind) {
  delete next.md_body;
  if (!rest) return next;
  if (!allowsNotes(kind)) return { ...next, md_body: rest };
  const previous = typeof next.sections.notes?.text === 'string' && next.sections.notes.text.trim()
    ? next.sections.notes.text.trim() + '\n\n'
    : '';
  next.sections.notes = { text: (previous + rest).trim() };
  return next;
}

function finish(document, sections, remainder, kind) {
  const next = { ...document, sections };
  return keepAsNotes(next, remainder.join('\n').trim(), kind);
}

/** Absorb a prelude metadata line into `meta`; returns true when it did. */
function metaLine(line, meta) {
  const quote = /^>\s*(.*)$/u.exec(line);
  if (quote) {
    const text = quote[1].trim();
    meta.note = meta.note ? meta.note + '\n' + text : text;
    const revision = /(?:狀態修訂|状态修订)[：:]\s*(\d+)/u.exec(text);
    if (revision) meta.state_revision = Number(revision[1]);
    return true;
  }
  const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
  if (pair === null) return false;
  const key = headingKey(pair[1]);
  const number = Number((/(\d+)/u.exec(pair[2]) ?? [])[1]);
  if (['狀態修訂', '状态修订'].includes(key)) {
    meta.state_revision = number;
    return true;
  }
  if (['截至章節', '截至章节', '當前章', '当前章'].includes(key)) {
    if (number) meta.through_chapter = number;
    return true;
  }
  return false;
}

function structureTrackingContext(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const map = MIGRATION_MAP.tracking?.['tracking-context'] ?? {};
  const sections = { ...(document.sections ?? {}) };
  if (sections.meta !== undefined && sections.header === undefined) sections.header = sections.meta;
  delete sections.meta;
  const remainder = [];
  const meta = {};
  const absorbMeta = (line) => {
    if (!metaLine(line, meta)) return false;
    sections.header = meta;
    return true;
  };
  const absorb = (line) => {
    const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
    if (bullet === null) {
      if (line.trim()) remainder.push(line);
      return;
    }
    const pair = /^([^：:]+)[：:]\s*(.+)$/u.exec(bullet[1]);
    const field = pair === null ? null : lookup(map.position_fields, headingKey(pair[1]));
    if (field) {
      sections.position = { ...(sections.position ?? {}), [field]: pair[2].trim() };
    } else if (/^F\d+[｜|]/u.test(bullet[1])) {
      (sections.active_promises ??= []).push(bullet[1].trim());
    } else if (bullet[1].includes('｜') || bullet[1].includes('|')) {
      (sections.character_states ??= []).push(bullet[1].trim());
    } else {
      remainder.push(line);
    }
  };
  for (const section of splitSections(document.md_body)) {
    if (section.heading === null) {
      for (const line of section.lines) {
        if (!absorbMeta(line)) absorb(line);
      }
      continue;
    }
    const key = headingKey(section.heading);
    if (lookup(map.position, key) === 'position') {
      for (const line of section.lines) {
        const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
        const field = pair === null ? null : lookup(map.position_fields, headingKey(pair[1]));
        if (field === null) {
          if (line.trim()) remainder.push(line);
        } else {
          sections.position = { ...(sections.position ?? {}), [field]: pair[2].trim() };
        }
      }
    } else if (lookup(map.recent, key) === 'recent_chapters') {
      for (const line of section.lines) {
        const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
        const match = bullet === null ? null : /^第?\s*(\d+)\s*章\s*[｜|：: ]\s*(.*)$/u.exec(bullet[1]);
        if (match) (sections.recent_chapters ??= []).push({ chapter: Number(match[1]), summary: match[2].trim() });
        else if (line.trim()) remainder.push(line);
      }
    } else {
      const list = lookup(map.lists, key);
      if (list === null) {
        section.lines.forEach(absorb);
        continue;
      }
      for (const line of section.lines) {
        const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
        if (bullet) (sections[list] ??= []).push(bullet[1].trim());
      }
    }
  }
  return finish(document, sections, remainder, 'tracking-context');
}

function structureTrackingForeshadow(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const columns = MIGRATION_MAP.tracking?.['tracking-foreshadow']?.columns ?? {};
  const entries = { ...(document.sections?.entries ?? {}) };
  const meta = { ...(document.sections?.meta ?? {}) };
  const lines = document.md_body.split(/\r?\n/u);
  const rows = tableRows(lines);
  const remainder = [];
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/u.test(line) || !line.trim()) continue;
    const title = /^#\s+(.+)$/u.exec(line);
    if (title) {
      meta.title = title[1].trim();
      continue;
    }
    if (!metaLine(line, meta)) remainder.push(line);
  }
  if (rows.length >= 2) {
    const header = rows[0].map((cell) => lookup(columns, headingKey(cell)));
    for (const row of rows.slice(1)) {
      const raw = {};
      row.forEach((cell, index) => {
        const field = header[index];
        if (field) raw[field] = cell;
      });
      const planted = chapterNumber(raw.planted_chapter);
      const updated = chapterNumber(raw.updated_chapter);
      if (!raw.id || !raw.summary || planted === null || updated === null) {
        remainder.push(row.join(' ｜ '));
        continue;
      }
      entries[raw.id] = {
        id: raw.id,
        summary: raw.summary,
        planted_chapter: planted,
        planned_resolution_chapter: chapterNumber(raw.planned_resolution_chapter),
        status: raw.status ?? '',
        importance: raw.importance ?? '',
        updated_chapter: updated,
      };
    }
  }
  const sections = { ...document.sections, entries };
  if (sections.meta !== undefined && sections.header === undefined) sections.header = sections.meta;
  delete sections.meta;
  if (Object.keys(meta).length) sections.header = meta;
  return finish(document, sections, remainder, 'tracking-foreshadow');
}

function structureTrackingRecord(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const map = MIGRATION_MAP.tracking?.['tracking-record'] ?? {};
  const sections = { ...(document.sections ?? {}) };
  if (sections.meta !== undefined && sections.header === undefined) sections.header = sections.meta;
  delete sections.meta;
  const remainder = [];
  let list = null;
  for (const line of document.md_body.split(/\r?\n/u)) {
    const heading = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      const title = /^第\d+章\s*[·・]\s*(.+)$/u.exec(heading[1].trim());
      if (title) {
        sections.title = title[1].trim();
        continue;
      }
      list = lookup(map.lists, headingKey(heading[1]));
      if (list === null) remainder.push(line);
      continue;
    }
    const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
    if (bullet === null) {
      if (line.trim() && list === null) remainder.push(line);
      continue;
    }
    const pair = /^([^：:]+)[：:]\s*(.+)$/u.exec(bullet[1]);
    const field = pair === null ? null : lookup(map.fields, headingKey(pair[1]));
    if (field === 'next_chapter_commitments') {
      const value = pair[2].trim();
      sections.next_chapter_commitments = value === '無' || value === '无'
        ? []
        : value.split(/[；;]/u).map((item) => item.trim()).filter(Boolean);
    } else if (field === 'result') {
      sections.result = pair[2].trim();
    } else if (list !== null) {
      if (bullet[1].trim() !== '無' && bullet[1].trim() !== '无') (sections[list] ??= []).push(bullet[1].trim());
    } else {
      remainder.push(line);
    }
  }
  return finish(document, sections, remainder, 'tracking-record');
}

function structureTrackingTimeline(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const columns = MIGRATION_MAP.tracking?.['tracking-timeline']?.columns ?? {};
  const entries = { ...(document.sections?.entries ?? {}) };
  const lines = document.md_body.split(/\r?\n/u);
  const rows = tableRows(lines);
  const remainder = [];
  const absorb = (line) => {
    const match = /^\s*[-*]?\s*(E\d+)\s*[｜|]\s*(.*?)\s*[｜|]\s*第?(\d+)\s*章\s*$/u.exec(line);
    if (match === null) return false;
    const id = match[1];
    const chapter = Number(match[3]);
    if (!entries[id]) {
      entries[id] = {
        id,
        story_time: '',
        objective_fact: '',
        reader_belief: match[2].trim(),
        characters: [],
        first_recorded_chapter: chapter,
        updated_chapter: chapter,
      };
    }
    return true;
  };
  const meta = {};
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/u.test(line) || !line.trim()) continue;
    const title = /^#\s+(.+)$/u.exec(line);
    if (title) {
      meta.title = title[1].trim();
      continue;
    }
    if (metaLine(line, meta)) continue;
    if (!absorb(line)) remainder.push(line);
  }
  if (rows.length >= 2) {
    const header = rows[0].map((cell) => lookup(columns, headingKey(cell)));
    for (const row of rows.slice(1)) {
      const raw = {};
      row.forEach((cell, index) => {
        const field = header[index];
        if (field) raw[field] = cell;
      });
      const first = chapterNumber(raw.first_recorded_chapter) ?? chapterNumber(raw.updated_chapter) ?? chapterNumber(raw.reveal_chapter);
      const updated = chapterNumber(raw.updated_chapter) ?? chapterNumber(raw.reveal_chapter) ?? first;
      if (!raw.id || first === null || updated === null) {
        remainder.push(row.join(' ｜ '));
        continue;
      }
      const entry = {
        id: raw.id,
        story_time: raw.story_time ?? '',
        objective_fact: raw.objective_fact ?? '',
        reader_belief: raw.reader_belief ?? '',
        characters: [],
        first_recorded_chapter: first,
        updated_chapter: updated,
      };
      if (['未揭示', '部分揭示', '已揭示'].includes(raw.reveal_status)) entry.reveal_status = raw.reveal_status;
      const reveal = chapterNumber(raw.reveal_chapter);
      if (reveal !== null) entry.reveal_chapter = reveal;
      entries[raw.id] = entry;
    }
  }
  const sections = { ...document.sections, entries };
  if (sections.meta !== undefined && sections.header === undefined) sections.header = sections.meta;
  delete sections.meta;
  if (Object.keys(meta).length) sections.header = meta;
  return finish(document, sections, remainder, 'tracking-timeline');
}

/**
 * One table for both passes: the function that splits a view's Markdown into
 * its sections, and whether that kind's schema has a `notes` section that text
 * with no matching section may land in. A kind listed as false is refused
 * instead of written, so the writer never emits schema-invalid JSON.
 * Keep this in step with each kind's schema under references/data/.
 */
const TRACKING_STRUCTURERS = {
  'tracking-character': { structure: structureTrackingCharacter, notes: false },
  'tracking-context': { structure: structureTrackingContext, notes: false },
  'tracking-foreshadow': { structure: structureTrackingForeshadow, notes: false },
  'tracking-record': { structure: structureTrackingRecord, notes: false },
  'tracking-timeline': { structure: structureTrackingTimeline, notes: false },
};

function allowsNotes(kind) {
  return TRACKING_STRUCTURERS[kind]?.notes === true;
}

function findRecordJson(layout, id) {
  const dir = layout.dir('tracking.records');
  if (!isDir(dir)) return null;
  const number = Number(id);
  for (const name of fs.readdirSync(dir)) {
    const match = /^(?:ch-(\d+)|第(\d+)章)\.json$/u.exec(name);
    if (match && Number(match[1] ?? match[2]) === number) return path.join(dir, name);
  }
  return null;
}

function viewPath(layout, kind, id) {
  if (kind === 'tracking-context') return path.join(layout.dir('tracking'), 'context.json');
  if (kind === 'tracking-foreshadow') return path.join(layout.dir('tracking'), 'foreshadow.json');
  if (kind === 'tracking-record') return findRecordJson(layout, id);
  if (kind === 'tracking-character') return path.join(layout.dir('tracking.characters'), characterFileId(id) + '.json');
  if (kind === 'tracking-timeline') return path.join(layout.dir('tracking.timeline'), id + '.json');
  return null;
}

/** Structure migrated tracking view JSON documents for the named targets. */
function structureTracking(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const targets = Array.isArray(options.targets) ? options.targets : options.target ? [options.target] : [];
  if (targets.length === 0) throw new UsageError('缺少 --target');
  const rows = [];
  for (const raw of targets) {
    const target = String(raw);
    const colon = target.indexOf(':');
    const kind = colon < 0 ? target : target.slice(0, colon);
    const id = colon < 0 ? null : target.slice(colon + 1);
    if (TRACKING_STRUCTURERS[kind] === undefined || !id) {
      rows.push({ target, action: 'unsupported' });
      continue;
    }
    const file = viewPath(layout, kind, id);
    if (file === null || !isFile(file)) {
      rows.push({ target, action: 'missing', path: file === null ? undefined : layout.rel(file) });
      continue;
    }
    let document;
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new TrackingMigrateError('視圖文件不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    const text = JSON.stringify(TRACKING_STRUCTURERS[kind].structure(document), null, 2) + '\n';
    const changed = fs.readFileSync(file, 'utf8') !== text;
    if (options.apply === true && changed) fsSafe.writeAtomic(file, text);
    rows.push({ target, action: changed ? 'structured' : 'unchanged', path: layout.rel(file) });
  }
  return rows;
}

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

const USAGE = [
  '用法：',
  '  node tracking_migrate.js migrate   --book <dir> [--apply] [--force] [--json]',
  '  node tracking_migrate.js structure --book <dir> --target <kind:id> [--apply] [--json]',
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
    if (command === 'migrate') {
      const rows = migrateTracking(requiredOption(options, 'book'), {
        apply: options.values.apply === true,
        force: options.values.force === true,
      });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: SCHEMA, rows }, null, 2) + '\n');
      } else if (!rows.length) {
        process.stdout.write('（沒有可遷移的追蹤視圖）\n');
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.kind + '  ' + row.to + '\n');
      }
      return 0;
    }
    if (command === 'structure') {
      const rows = structureTracking(requiredOption(options, 'book'), {
        target: requiredOption(options, 'target'),
        apply: options.values.apply === true,
      });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: SCHEMA, rows }, null, 2) + '\n');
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
  SCHEMA,
  TrackingMigrateError,
  UsageError,
  TRACKING_STRUCTURERS,
  hasTrackingLedger,
  keepAsNotes,
  main,
  matchView,
  migrateTracking,
  structureTracking,
};
