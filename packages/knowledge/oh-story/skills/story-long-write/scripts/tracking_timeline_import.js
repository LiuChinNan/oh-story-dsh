#!/usr/bin/env node
'use strict';

/**
 * One-time import of the retired `tracking-timeline` container documents into
 * the `tracking-event` entries owned by tracking_commit.
 *
 * The two envelopes are not interchangeable: a tracking-timeline document is a
 * batch (sections.entries) while a tracking-event entry is one event. This tool
 * maps each legacy entry into the internal timeline row shape, allocates a
 * global E-number after the highest existing one, then hands the rows to
 * syncViews so the existing writer produces the entry files and the checkpoint
 * manifest. It never writes a tracking-timeline JSON again.
 *
 * Dry-run by default. `--apply` requires `--purge`: the import is one-shot and
 * the legacy files are renamed aside before the write and deleted after it, so
 * a second run cannot duplicate the same events. `--drop-unmapped` allows apply
 * when a legacy document carries notes that have no event home.
 *
 * CLI:
 *   node tracking_timeline_import.js --book <dir> --from <file-or-dir> [--from ...]
 *     [--apply --purge] [--drop-unmapped] [--json]
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const { loadState } = require('./tracking_commit.js');
const { REVEAL_STATUSES, REVEAL_STATUS } = require('./tracking-commit-utils.js');
const { trackingRoot } = require('./tracking-io.js');
const { syncViews } = require('./tracking-views.js');

class ImportError extends Error {}
class UsageError extends Error {}

const LEGACY_KIND = 'tracking-timeline';

function expandSources(values) {
  const files = [];
  for (const value of values) {
    const full = path.resolve(String(value));
    if (!fs.existsSync(full)) throw new ImportError('找不到來源：' + full);
    if (fs.statSync(full).isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) {
        if (name.endsWith('.json')) files.push(path.join(full, name));
      }
    } else {
      files.push(full);
    }
  }
  return [...new Set(files)];
}

function readLegacy(file) {
  let document;
  try {
    document = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ImportError(`${file} 不是合法 JSON：${error.message}`);
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new ImportError(`${file} 不是物件文件`);
  }
  if (document.kind !== LEGACY_KIND) {
    throw new ImportError(`${file} 的 kind 不是 ${LEGACY_KIND}：${String(document.kind)}`);
  }
  const sections = document.sections ?? {};
  const entries = sections.entries ?? {};
  if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) {
    throw new ImportError(`${file} 的 sections.entries 不是物件`);
  }
  const rows = [];
  for (const [key, entry] of Object.entries(entries)) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ImportError(`${file} 的 entries.${key} 不是物件`);
    }
    const legacyId = typeof entry.id === 'string' && entry.id !== '' ? entry.id : key;
    rows.push({ legacyId, entry });
  }
  rows.sort((left, right) => left.legacyId.localeCompare(right.legacyId, 'en', { numeric: true }));
  const notes = typeof sections.notes?.text === 'string' ? sections.notes.text.trim() : '';
  return {
    file,
    id: String(document.id ?? path.basename(file, '.json')),
    rows,
    header: sections.header ?? null,
    notes,
  };
}

function chapter(value, label) {
  if (!Number.isInteger(value) || value < 1) throw new ImportError(`${label} 必須是從 1 起算的整數章號：${JSON.stringify(value)}`);
  return value;
}

function text(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw new ImportError(`${label} 不能是空字串`);
  return value;
}

/** One legacy entry -> the row shape tracking-state overlays onto state.timeline. */
function toTimelineRow(entry, id, label, throughChapter) {
  const first = chapter(entry.first_recorded_at_chapter, `${label}.first_recorded_at_chapter`);
  const updated = chapter(entry.updated_at_chapter, `${label}.updated_at_chapter`);
  if (first > throughChapter) throw new ImportError(`${label} 首次登記章 ${first} 超過目前章 ${throughChapter}`);
  if (updated > throughChapter) throw new ImportError(`${label} 更新章 ${updated} 超過目前章 ${throughChapter}`);

  const revealStatus = entry.reveal_status === undefined || entry.reveal_status === null || entry.reveal_status === ''
    ? '未揭示'
    : entry.reveal_status;
  if (!REVEAL_STATUSES.includes(revealStatus)) {
    throw new ImportError(`${label}.reveal_status 不是 ${REVEAL_STATUSES.join('、')} 之一：${JSON.stringify(entry.reveal_status)}`);
  }
  let revealChapter = null;
  if (entry.reveal_chapter !== undefined && entry.reveal_chapter !== null && entry.reveal_chapter !== '') {
    revealChapter = chapter(entry.reveal_chapter, `${label}.reveal_chapter`);
    if (revealChapter > throughChapter) throw new ImportError(`${label} 揭示章 ${revealChapter} 超過目前章 ${throughChapter}`);
  }
  if (revealStatus === '未揭示' && revealChapter !== null) {
    throw new ImportError(`${label} 未揭示卻有揭示章 ${revealChapter}`);
  }
  if (revealStatus !== '未揭示' && revealChapter === null) {
    throw new ImportError(`${label} 已${revealStatus}卻缺揭示章`);
  }

  const characters = Array.isArray(entry.characters)
    ? entry.characters.filter((name) => typeof name === 'string' && name !== '')
    : [];
  if (characters.length > 12) throw new ImportError(`${label}.characters 超過 12 筆`);

  return {
    id,
    story_time: text(entry.story_time, `${label}.story_time`),
    objective_fact: text(entry.objective_fact, `${label}.objective_fact`),
    reader_belief: text(entry.reader_belief, `${label}.reader_belief`),
    reveals: revealStatus === '未揭示' ? [] : [{ fact_id: `fact:${id}`, audience: 'reader' }],
    reveal_status: revealStatus,
    reveal_chapter: revealChapter,
    characters,
    first_recorded_at_chapter: first,
    updated_at_chapter: updated,
  };
}

function maxEventNumber(ids) {
  let max = 0;
  for (const id of ids) {
    const match = /^E(\d+)$/u.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

function planImport(book, files) {
  const state = loadState(book, { allowLegacy: true });
  const throughChapter = state.last_committed_chapter;
  const documents = files.map(readLegacy);
  const used = new Set(Object.keys(state.timeline));
  let next = maxEventNumber(used) + 1;
  const rows = [];
  const duplicates = [];
  const identities = new Set();
  const headers = [];
  const notes = [];
  for (const document of documents) {
    const source = path.basename(document.file);
    if (document.header !== null) headers.push({ source, header: document.header });
    if (document.notes !== '') notes.push({ source, text: document.notes });
    for (const { legacyId, entry } of document.rows) {
      const identity = `${document.id}/${legacyId}`;
      if (identities.has(identity)) {
        duplicates.push({ source, legacyId, identity });
        continue;
      }
      identities.add(identity);
      while (used.has('E' + String(next).padStart(3, '0'))) next += 1;
      const id = 'E' + String(next).padStart(3, '0');
      next += 1;
      used.add(id);
      rows.push({
        source,
        legacyId,
        id,
        row: toTimelineRow(entry, id, `${source}[${legacyId}]`, throughChapter),
      });
    }
  }
  return { files, documents, rows, duplicates, headers, notes };
}

function applyImport(book, plan, { apply = false, purge = false, dropUnmapped = false } = {}) {
  if (plan.duplicates.length) {
    throw new ImportError('同一容器有重複的 legacy id，拒絕匯入：'
      + plan.duplicates.map((row) => row.identity).join(', '));
  }
  if (plan.notes.length && !dropUnmapped) {
    throw new ImportError('legacy 文件有 notes 沒有事件可承接：'
      + plan.notes.map((row) => `${row.source}: ${row.text}`).join('；')
      + '（確認要丟棄時加 --drop-unmapped）');
  }
  if (apply && !purge) {
    throw new ImportError('--apply 必須同時 --purge：匯入是一次性且不可逆，不保留 legacy 檔');
  }
  const summary = {
    applied: false,
    purged: [],
    imported: plan.rows.length,
    mapping: plan.rows.map((row) => ({ source: row.source, legacy_id: row.legacyId, id: row.id })),
    duplicates: plan.duplicates,
    headers: plan.headers,
    notes: plan.notes,
  };
  if (!apply) return summary;

  const timeline = Object.fromEntries(plan.rows.map((row) => [row.id, row.row]));
  const staged = [];
  const createdFacts = [];
  const rollback = () => {
    for (const item of staged.reverse()) {
      if (fs.existsSync(item.target)) fs.renameSync(item.target, item.file);
    }
    for (const file of createdFacts) if (fs.existsSync(file)) fs.unlinkSync(file);
  };
  try {
    for (const file of plan.files) {
      const target = file + '.importing';
      if (fs.existsSync(target)) throw new ImportError('暫存檔已存在：' + target);
      fs.renameSync(file, target);
      staged.push({ file, target });
    }
    // A legacy reader reveal is state, and state belongs to a tracking-fact.
    const factsDir = path.join(trackingRoot(book), 'facts');
    for (const { id, row } of plan.rows) {
      if (row.reveal_status === '未揭示') continue;
      const file = path.join(factsDir, `${id}.json`);
      if (fs.existsSync(file)) continue;
      fs.mkdirSync(factsDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({
        schema_version: 1,
        kind: 'tracking-fact',
        id,
        sections: {
          fact_id: id,
          statement: row.objective_fact,
          truth: 'unknown',
          reader: {
            reveal_state: REVEAL_STATUS[row.reveal_status] ?? 'hidden',
            reveal_chapter: row.reveal_chapter,
            method: null,
          },
        },
      }, null, 2) + '\n', 'utf8');
      createdFacts.push(file);
    }
    syncViews(book, { apply: true, timeline });
  } catch (error) {
    rollback();
    throw error;
  }
  for (const item of staged) {
    fs.unlinkSync(item.target);
    summary.purged.push(item.file);
  }
  summary.applied = true;
  return summary;
}

function parseArgs(argv) {
  const options = { json: false, apply: false, purge: false, dropUnmapped: false, book: null, from: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') { options.json = true; continue; }
    if (arg === '--apply') { options.apply = true; continue; }
    if (arg === '--purge') { options.purge = true; continue; }
    if (arg === '--drop-unmapped') { options.dropUnmapped = true; continue; }
    if (arg === '--book' || arg === '--from') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(arg + ' 需要值');
      if (arg === '--book') options.book = value;
      else options.from.push(value);
      index += 1;
      continue;
    }
    if (arg === '-h' || arg === '--help') { options.help = true; continue; }
    throw new UsageError('未知參數：' + arg);
  }
  return options;
}

const USAGE = [
  'usage: node tracking_timeline_import.js --book <dir> --from <file-or-dir> [--from ...]',
  '         [--apply --purge] [--drop-unmapped] [--json]',
].join('\n');

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(error.message + '\n' + USAGE + '\n');
    return 2;
  }
  if (options.help) { process.stdout.write(USAGE + '\n'); return 0; }
  try {
    if (!options.book) throw new UsageError('缺少 --book');
    if (!options.from.length) throw new UsageError('缺少 --from');
    const files = expandSources(options.from);
    const plan = planImport(options.book, files);
    const summary = applyImport(options.book, plan, options);
    if (options.json) {
      process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    } else {
      process.stdout.write(`${summary.applied ? '匯入' : 'dry-run'}：${summary.imported} 筆事件\n`);
      for (const row of summary.mapping) process.stdout.write(`  ${row.source}[${row.legacy_id}] -> ${row.id}\n`);
      for (const row of summary.headers) process.stdout.write(`  未承接 header（${row.source}）：${JSON.stringify(row.header)}\n`);
      for (const row of summary.notes) process.stdout.write(`  未承接 notes（${row.source}）：${row.text}\n`);
      for (const file of summary.purged) process.stdout.write('  已刪除：' + file + '\n');
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(error.message + '\n' + USAGE + '\n');
      return 2;
    }
    process.stderr.write((error && error.message) || String(error));
    process.stderr.write('\n');
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { ImportError, UsageError, applyImport, planImport, readLegacy, toTimelineRow };
