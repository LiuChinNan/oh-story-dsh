#!/usr/bin/env node
'use strict';
/**
 * story-lint.js - one lint entry for a book project.
 *
 * Every check delegates to the script that owns the rule; this file only runs
 * the checks and aggregates their reports:
 *   catalog     story-sim data catalogs (schema + cross references), always run
 *   personal    tracking/personal/*.json via validatePersonDir
 *   plans       every volume plan JSON under outline/ via validatePlan
 *   candidates  .story/candidates metadata: parse + target containment
 *   reverse     .story/work/reverse drafts via reverse-settings status
 *
 * A missing directory is a warning, not an error. Exit codes: 0 ok (all checks
 * OK or WARN), 1 any ERROR, 2 usage error.
 *
 * CLI:
 *   node story-lint.js [--book <dir>] [--json]
 *
 * --json prints { checks: [{ id, status, messages }], counts: { ok, warn, error } }.
 */

const fs = require('node:fs');
const path = require('node:path');

const candidate = require('./candidate.js');
const fsSafe = require('./fs-safe.js');
const layoutCore = require('./layout.js');
const reverse = require('./reverse-settings.js');
const sim = require('./story-sim.js');

const USAGE = [
  '用法：',
  '  node story-lint.js [--book <dir>] [--json]',
].join('\n');

class UsageError extends Error {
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

function rel(book, target) {
  return path.relative(book, target).split(path.sep).join('/');
}

function posix(relative) {
  return relative.split(path.sep).join('/');
}

function newCheck(id) {
  return { id, status: 'OK', summary: '', messages: [] };
}

function fail(check, message) {
  check.messages.push('ERROR ' + message);
}

function warn(check, message) {
  check.messages.push('WARN ' + message);
}

/** A check is ERROR when any message is an error, WARN when it has warnings. */
function finish(check) {
  if (check.messages.some((message) => message.startsWith('ERROR '))) check.status = 'ERROR';
  else if (check.messages.length) check.status = 'WARN';
  else check.status = 'OK';
  return check;
}

function stripLevel(message) {
  return message.replace(/^(ERROR|WARN) /, '');
}

function detailOf(check) {
  const parts = [];
  if (check.summary) parts.push(check.summary);
  const shown = check.messages.slice(0, 2).map(stripLevel);
  parts.push(...shown);
  if (check.messages.length > shown.length) parts.push('（另有 ' + (check.messages.length - shown.length) + ' 則）');
  return parts.join('；');
}

function tally(checks) {
  const counts = { ok: 0, warn: 0, error: 0 };
  for (const check of checks) {
    if (check.status === 'ERROR') counts.error += 1;
    else if (check.status === 'WARN') counts.warn += 1;
    else counts.ok += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Checks.
// ---------------------------------------------------------------------------

function checkCatalog() {
  const check = newCheck('catalog');
  let catalog = null;
  try {
    catalog = sim.loadCatalog();
    const report = sim.validateCatalog(catalog);
    for (const item of report.errors) fail(check, item.where + ': ' + item.message);
    for (const item of report.warnings) warn(check, item.where + ': ' + item.message);
    const counts = report.counts;
    check.summary = 'traits ' + counts.traits + '、skills ' + counts.skills
      + '、events ' + counts.events + '、decisions ' + counts.decisions;
  } catch (error) {
    fail(check, error.message);
  }
  finish(check);
  return { check, catalog };
}

function checkPersonal(book, layout, catalog) {
  const check = newCheck('personal');
  const dir = path.join(layout.dir('tracking'), 'personal');
  if (!isDir(dir)) {
    warn(check, rel(book, dir) + ' 不存在，略過');
    return finish(check);
  }
  if (!catalog) {
    warn(check, 'story-sim 資料模型不可用，略過驗證');
    return finish(check);
  }
  try {
    const report = sim.validatePersonDir(dir, catalog);
    for (const item of report.errors) fail(check, item.where + ': ' + item.message);
    for (const item of report.warnings) warn(check, item.where + ': ' + item.message);
    check.summary = report.files + ' 個角色狀態';
  } catch (error) {
    fail(check, error.message);
  }
  return finish(check);
}

function listJsonFiles(dir) {
  const files = [];
  const walk = (current) => {
    const entries = fs.readdirSync(current, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) files.push(full);
    }
  };
  walk(dir);
  return files;
}

function checkPlans(book, layout, catalog) {
  const check = newCheck('plans');
  const dir = layout.dir('outline');
  if (!isDir(dir)) {
    warn(check, rel(book, dir) + ' 不存在，略過');
    return finish(check);
  }
  const files = listJsonFiles(dir);
  check.summary = files.length + ' 個卷綱檔';
  if (!files.length) return finish(check);
  if (!catalog) {
    warn(check, 'story-sim 資料模型不可用，略過驗證');
    return finish(check);
  }
  for (const file of files) {
    const name = rel(book, file);
    let plan;
    try {
      plan = fsSafe.readJsonFile(file, '卷綱', { ErrorClass: sim.SimError });
    } catch (error) {
      fail(check, name + ': ' + error.message);
      continue;
    }
    const report = sim.validatePlan(plan, catalog);
    for (const item of report.errors) fail(check, name + ':' + item.where + ': ' + item.message);
    for (const item of report.warnings) warn(check, name + ':' + item.where + ': ' + item.message);
  }
  return finish(check);
}

function checkCandidates(book) {
  const check = newCheck('candidates');
  const dir = path.join(book, candidate.CANDIDATES_DIR);
  if (!isDir(dir)) {
    warn(check, posix(candidate.CANDIDATES_DIR) + ' 不存在，略過');
    return finish(check);
  }
  let records;
  try {
    records = candidate.listCandidates(book);
  } catch (error) {
    fail(check, error.message);
    return finish(check);
  }
  for (const record of records) {
    try {
      candidate.resolveInside(book, record.target, '候選稿 target');
    } catch (error) {
      fail(check, record.id + ': ' + error.message);
    }
  }
  check.summary = records.length + ' 份候選稿';
  return finish(check);
}

function checkReverse(book) {
  const check = newCheck('reverse');
  const dir = path.join(book, reverse.REVERSE_DIR);
  if (!isDir(dir)) {
    warn(check, posix(reverse.REVERSE_DIR) + ' 不存在，略過');
    return finish(check);
  }
  let result;
  try {
    result = reverse.status(book);
  } catch (error) {
    fail(check, error.message);
    return finish(check);
  }
  check.summary = '待套用 ' + result.pending + '、已套用 ' + result.applied;
  for (const run of result.runs) {
    if (run.applied) continue;
    if (run.conflicts.length) warn(check, 'run ' + run.run + ' 有 ' + run.conflicts.length + ' 個衝突待處理');
  }
  return finish(check);
}

const PRESETS_DIR = path.join(__dirname, '..', 'references', 'data', 'presets');

/**
 * Validate the shipped structure presets and key maps.
 * Errors are { code, where, message } like the story-sim report.
 */
function validatePresets(structures, keys, schema) {
  const errors = [];
  const collect = (where, message) => errors.push({ where, message });
  for (const [name, doc] of [['structures.json', structures], ['keys.json', keys]]) {
    const found = [];
    sim.checkSchema(doc, schema, schema, name, found);
    for (const item of found) collect(item.where, item.message);
  }
  if (structures && Array.isArray(structures.structures)) {
    const ids = new Set();
    for (const structure of structures.structures) {
      const where = 'structures.json:' + (structure && structure.id);
      if (!structure || typeof structure.id !== 'string') continue;
      if (ids.has(structure.id)) collect(where, '結構 id 重複');
      ids.add(structure.id);
      if (!Array.isArray(structure.beats) || !structure.beats.length) {
        collect(where, '至少要有一個節拍');
        continue;
      }
      const names = new Set();
      let total = 0;
      for (const beat of structure.beats) {
        if (!beat || typeof beat.name !== 'string') continue;
        if (names.has(beat.name)) collect(where, '節拍名稱重複：' + beat.name);
        names.add(beat.name);
        if (Number.isInteger(beat.share)) total += beat.share;
      }
      if (total !== 100) collect(where, '節拍篇幅合計必須是 100，現在是 ' + total);
    }
  }
  if (keys && keys.json && keys.tables) {
    const jsonKeys = keys.json.keys || {};
    const native = new Set(Array.isArray(keys.json.native) ? keys.json.native : []);
    for (const key of Object.keys(jsonKeys)) {
      if (native.has(key)) collect('keys.json:json', '英文鍵與工作台原生鍵相撞：' + key);
    }
    const zhValues = new Set(Object.values(jsonKeys));
    for (const [zh, kind] of Object.entries(keys.json.value_kinds || {})) {
      if (!zhValues.has(zh)) collect('keys.json:value_kinds', '列舉值的中文鍵不在 json.keys：' + zh);
      if (typeof kind !== 'string' || !kind) collect('keys.json:value_kinds', '列舉值缺少 kind：' + zh);
    }
    const pairs = new Set();
    for (const pair of (keys.frontmatter && keys.frontmatter.pairs) || []) {
      if (!pair || typeof pair.en !== 'string' || typeof pair.zh !== 'string') continue;
      const id = pair.en + '\u0000' + pair.zh;
      if (pairs.has(id)) collect('keys.json:frontmatter', '鍵名對照重複：' + pair.en + ' / ' + pair.zh);
      pairs.add(id);
    }
    for (const [table, mapping] of Object.entries(keys.tables)) {
      const seen = new Map();
      for (const [from, to] of Object.entries(mapping || {})) {
        if (seen.has(to)) {
          collect('keys.json:data.' + table, '同一個英文鍵對到多個來源：' + to + '（' + seen.get(to) + '、' + from + '）');
        } else {
          seen.set(to, from);
        }
      }
    }
  }
  return errors;
}

function checkPresets() {
  const check = newCheck('presets');
  try {
    const schema = fsSafe.readJsonFile(path.join(PRESETS_DIR, 'presets.schema.json'), 'presets schema');
    const structures = fsSafe.readJsonFile(path.join(PRESETS_DIR, 'structures.json'), 'structures');
    const keys = fsSafe.readJsonFile(path.join(PRESETS_DIR, 'keys.json'), 'keys');
    for (const item of validatePresets(structures, keys, schema)) fail(check, item.where + ': ' + item.message);
    check.summary = structures.structures.length + ' 個結構、' + Object.keys(keys.json.keys).length + ' 組 JSON 鍵';
  } catch (error) {
    fail(check, error.message);
  }
  return finish(check);
}

function checkBook(bookPath, catalog) {
  const book = path.resolve(bookPath);
  if (!isDir(book)) {
    const check = newCheck('book');
    fail(check, '書目錄不存在：' + book);
    return [finish(check)];
  }
  const layout = layoutCore.resolveBookLayout(book);
  return [
    checkPersonal(book, layout, catalog),
    checkPlans(book, layout, catalog),
    checkCandidates(book),
    checkReverse(book),
  ];
}

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { book: null, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--book') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError('--book 需要目錄');
      options.book = value;
      index += 1;
      continue;
    }
    throw new UsageError('未知參數：' + arg);
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(error.message + '\n' + USAGE + '\n');
    return 2;
  }
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const { check, catalog } = checkCatalog();
  const checks = [check, checkPresets()];
  if (options.book !== null) checks.push(...checkBook(options.book, catalog));
  const counts = tally(checks);
  if (options.json) {
    process.stdout.write(JSON.stringify({
      checks: checks.map((item) => ({ id: item.id, status: item.status, messages: item.messages })),
      counts,
    }, null, 2) + '\n');
  } else {
    for (const item of checks) {
      process.stdout.write(item.status + ' ' + item.id + ' ' + detailOf(item) + '\n');
    }
    process.stdout.write('summary: ' + counts.ok + ' ok, ' + counts.warn + ' warn, ' + counts.error + ' error\n');
  }
  return counts.error > 0 ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  UsageError,
  checkBook,
  checkCatalog,
  checkPresets,
  validatePresets,
  main,
  parseArgs,
  tally,
};
