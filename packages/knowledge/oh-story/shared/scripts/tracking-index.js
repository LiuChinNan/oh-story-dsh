#!/usr/bin/env node
'use strict';

/**
 * tracking-index.js - a disposable SQLite read index over the tracking JSON.
 *
 * The JSON stays authoritative. This module only reads from tracking/ and only
 * ever writes under the book's .story/cache/ (tracking-index.sqlite, WAL); it
 * never touches tracking/, and no write path reads the index. The whole cache
 * directory can be deleted at any time.
 *
 * Freshness is cheap: only tracking/_tracking-state.json is read — its
 * state_revision plus the manifest rows — to compute a fingerprint. When the
 * fingerprint differs from what the DB recorded (or the DB is missing,
 * corrupt, or written by an incompatible schema), the entries table is
 * rebuilt in one transaction from the entry files. Entry bytes that no
 * longer match their manifest md5 are skipped, exactly as loadState skips
 * drifted entries, so the JSON path and the index path agree by
 * construction.
 *
 * Schema (deliberately small, no speculative tables):
 *   meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)        -- fingerprint, schema_version
 *   entries(kind TEXT, id TEXT, chapter INTEGER, payload TEXT JSON,
 *           PRIMARY KEY (kind, id))                        -- one row per entry file
 *   CREATE INDEX entries_kind_chapter ON entries (kind, chapter)
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { trackingRoot } = require('./tracking-io.js');

const CACHE_DIR = path.join('.story', 'cache');
const DB_NAME = 'tracking-index.sqlite';
const SCHEMA_VERSION = '1';

/** Entry kinds a live book's manifest can carry; these are indexable. */
const INDEXABLE_KINDS = new Set([
  'tracking-character',
  'tracking-promise',
  'tracking-event',
  'tracking-faction',
  'tracking-world',
]);

function bookRoot(project) {
  const root = path.resolve(project);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('書目錄不存在：' + root);
  return root;
}

function indexPath(project) {
  return path.join(bookRoot(project), CACHE_DIR, DB_NAME);
}

/** The only state read for freshness: _tracking-state.json, nothing else. */
function stateDocument(project) {
  const file = path.join(trackingRoot(bookRoot(project)), '_tracking-state.json');
  if (!fs.existsSync(file)) throw new Error('tracking state is missing; run init first');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Cheap fingerprint: state_revision plus the manifest rows, nothing else. */
function stateFingerprint(project) {
  const state = stateDocument(project);
  const rows = (Array.isArray(state.manifest) ? state.manifest : [])
    .map((row) => [String(row.path), String(row.md5), String(row.kind), String(row.id)])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  return crypto.createHash('sha256')
    .update(JSON.stringify({ schema: SCHEMA_VERSION, revision: Number.isInteger(state.state_revision) ? state.state_revision : null, rows }))
    .digest('hex');
}

function chapterOf(document) {
  const sections = document.sections ?? {};
  const candidates = [
    document.first_recorded_at_chapter,
    document.opened_at_chapter,
    sections.at?.chapter,
    sections.opened_at?.chapter,
    sections.updated_at?.chapter,
  ];
  for (const value of candidates) if (Number.isInteger(value)) return value;
  return null;
}

/**
 * The JSON entry path: manifest rows plus the entry files they committed.
 * A row whose file is gone, or whose bytes no longer match the committed
 * md5, is drift and is skipped here exactly as loadState skips it there.
 */
function entryRecords(project) {
  const tracking = trackingRoot(bookRoot(project));
  const state = stateDocument(project);
  const records = [];
  for (const row of Array.isArray(state.manifest) ? state.manifest : []) {
    const file = path.join(tracking, row.path);
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    if (crypto.createHash('md5').update(bytes).digest('hex') !== String(row.md5)) continue;
    let document;
    try {
      document = JSON.parse(bytes.toString('utf8'));
    } catch {
      continue;
    }
    const kind = String(row.kind ?? document.kind ?? '');
    const id = String(row.id ?? document.id ?? '');
    if (kind === '' || id === '') continue;
    records.push({ kind, id, chapter: chapterOf(document), document });
  }
  return records;
}

function openIndex(project) {
  const file = indexPath(project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  db.exec('CREATE TABLE IF NOT EXISTS entries (kind TEXT, id TEXT, chapter INTEGER, payload TEXT, PRIMARY KEY (kind, id));');
  db.exec('CREATE INDEX IF NOT EXISTS entries_kind_chapter ON entries (kind, chapter);');
  return db;
}

function metaValue(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row === undefined ? null : row.value;
}

function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** One transaction: every entry file the manifest committed, plus the new fingerprint. */
function rebuild(db, project, fingerprint) {
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM entries');
    const insert = db.prepare('INSERT INTO entries (kind, id, chapter, payload) VALUES (?, ?, ?, ?)');
    for (const record of entryRecords(project)) insert.run(record.kind, record.id, record.chapter, JSON.stringify(record.document));
    setMeta(db, 'schema_version', SCHEMA_VERSION);
    setMeta(db, 'fingerprint', fingerprint);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function removeIndexFiles(project) {
  const base = indexPath(project);
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(base + suffix, { force: true });
    } catch {
      // the cache is disposable; a failed delete changes nothing about correctness
    }
  }
}

/**
 * Ensure the index matches the current state fingerprint. A corrupt or
 * incompatible DB file is discarded once and rebuilt from the JSON.
 */
function withFreshIndex(project, work) {
  let db = null;
  try {
    db = openIndex(project);
    const fingerprint = stateFingerprint(project);
    if (metaValue(db, 'schema_version') !== SCHEMA_VERSION || metaValue(db, 'fingerprint') !== fingerprint) rebuild(db, project, fingerprint);
    return work(db);
  } catch (error) {
    if (db !== null) {
      try {
        db.close();
      } catch {
        // already failing
      }
    }
    removeIndexFiles(project);
    db = openIndex(project);
    rebuild(db, project, stateFingerprint(project));
    return work(db);
  } finally {
    if (db !== null) {
      try {
        db.close();
      } catch {
        // closing a failed handle is noise
      }
    }
  }
}

/** Build (or refresh) the index now. */
function buildIndex(project) {
  return withFreshIndex(project, (db) => ({ indexed: db.prepare('SELECT COUNT(*) AS n FROM entries').get().n }));
}

function indexQuery(project, { kind, id, chapter } = {}) {
  return withFreshIndex(project, (db) => {
    const where = ['kind = ?'];
    const args = [String(kind)];
    if (id !== undefined && id !== null) {
      where.push('id = ?');
      args.push(String(id));
    }
    if (chapter !== undefined && chapter !== null) {
      where.push('chapter = ?');
      args.push(Number(chapter));
    }
    return db
      .prepare(`SELECT payload FROM entries WHERE ${where.join(' AND ')} ORDER BY id`)
      .all(...args)
      .map((row) => JSON.parse(row.payload));
  });
}

/** The JSON entry path, same records as the index returns. */
function jsonQueryEntries(project, { kind, id, chapter } = {}) {
  return entryRecords(project)
    .filter((record) => record.kind === String(kind)
      && (id === undefined || id === null || record.id === String(id))
      && (chapter === undefined || chapter === null || record.chapter === Number(chapter)))
    .map((record) => record.document)
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

/**
 * The query helper. The cache must never break correctness: any index failure
 * falls back to the JSON entry path, which returns the same records.
 */
function queryEntries(project, { kind, id, chapter } = {}) {
  try {
    return indexQuery(project, { kind, id, chapter });
  } catch {
    return jsonQueryEntries(project, { kind, id, chapter });
  }
}

module.exports = {
  DB_NAME,
  INDEXABLE_KINDS,
  SCHEMA_VERSION,
  buildIndex,
  entryRecords,
  indexPath,
  jsonQueryEntries,
  queryEntries,
  stateFingerprint,
};
