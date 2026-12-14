#!/usr/bin/env node
'use strict';

/**
 * knowledge_report.js - read-only projection of who knows what at one chapter.
 *
 * Sources (first version, character only):
 *   - tracking/_tracking-state.json: timeline events (truth, reader reveal)
 *     and character snapshots (knowledge).
 * It never writes a file. Settings, world and materialized tracking-*.json
 * documents are deliberately out of scope until the projection is trusted.
 *
 * CLI:
 *   node knowledge_report.js --book <bookDir> [--chapter <N>] [--json]
 *
 * Exit codes: 0 ok, 1 unreadable book or tracking state, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');
const layoutLib = require('./layout.js');
const jsonSchema = require('./json-schema.js');

const SCHEMA_PATH = path.join(__dirname, '..', 'references', 'data', 'knowledge-report.schema.json');
const SCHEMA_NAME = 'knowledge-report/v1';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return Number.isInteger(value);
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function textOf(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Build the report from one tracking state document. Malformed entries go to
 * `unresolved` with their raw value; nothing is inferred.
 */
function buildReport(state, chapter, sources = {}) {
  const unresolved = [];
  const timeline = isObject(state.timeline) ? state.timeline : {};
  if (state.timeline !== undefined && !isObject(state.timeline)) {
    unresolved.push({ source: 'timeline', reason: '不是物件', text: textOf(state.timeline) });
  }

  const rows = [];
  for (const [key, raw] of Object.entries(timeline)) {
    if (!isObject(raw)) {
      unresolved.push({ source: `timeline.${key}`, reason: '不是物件', text: textOf(raw) });
      continue;
    }
    const first = isInt(raw.first_recorded_chapter) ? raw.first_recorded_chapter : null;
    if (first !== null && first > chapter) continue;
    const fact = typeof raw.objective_fact === 'string' ? raw.objective_fact.trim() : '';
    if (!fact) {
      unresolved.push({ source: `timeline.${key}.objective_fact`, reason: '不是文字或為空', text: textOf(raw.objective_fact ?? '') });
    }
    let characters = [];
    if (Array.isArray(raw.characters)) {
      characters = raw.characters.filter((item) => typeof item === 'string');
    } else if (raw.characters !== undefined) {
      unresolved.push({ source: `timeline.${key}.characters`, reason: '不是陣列', text: textOf(raw.characters) });
    }
    rows.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : key,
      fact,
      story_time: typeof raw.story_time === 'string' ? raw.story_time : null,
      revealed_at: isInt(raw.reveal_chapter) ? raw.reveal_chapter : null,
      characters,
      reveal_status: typeof raw.reveal_status === 'string' ? raw.reveal_status : null,
      reader_text: typeof raw.reader_knowledge === 'string' && raw.reader_knowledge.trim() ? raw.reader_knowledge.trim() : fact,
    });
  }
  rows.sort((left, right) => compare(left.id, right.id));

  const truth = rows.map(({ id, fact, story_time, revealed_at, characters }) => ({
    id, fact, story_time, revealed_at, characters,
  }));

  const known = [];
  const hidden = [];
  for (const row of rows) {
    const revealed = (row.revealed_at !== null && row.revealed_at <= chapter)
      || (row.revealed_at === null && row.reveal_status === '已揭示');
    const item = { id: row.id, text: row.reader_text };
    (revealed ? known : hidden).push(item);
  }

  const characterKnowledge = [];
  if (state.characters !== undefined && !isObject(state.characters)) {
    unresolved.push({ source: 'characters', reason: '不是物件', text: textOf(state.characters) });
  }
  for (const [name, raw] of Object.entries(isObject(state.characters) ? state.characters : {})) {
    if (!isObject(raw)) {
      unresolved.push({ source: `characters.${name}`, reason: '不是物件', text: textOf(raw) });
      continue;
    }
    const knowledge = [];
    if (raw.knowledge !== undefined && !Array.isArray(raw.knowledge)) {
      unresolved.push({ source: `characters.${name}.knowledge`, reason: '不是陣列', text: textOf(raw.knowledge) });
    }
    (Array.isArray(raw.knowledge) ? raw.knowledge : []).forEach((item, index) => {
      if (typeof item === 'string') knowledge.push(item);
      else unresolved.push({ source: `characters.${name}.knowledge[${index}]`, reason: '不是文字', text: textOf(item) });
    });
    characterKnowledge.push({
      id: name,
      knowledge,
      source: sources[name] ?? `_tracking-state.json#characters.${name}`,
      as_of_chapter: null,
    });
  }
  characterKnowledge.sort((left, right) => compare(left.id, right.id));
  unresolved.sort((left, right) => compare(left.source, right.source) || compare(left.reason, right.reason));

  return {
    schema: SCHEMA_NAME,
    book_title: typeof state.book_title === 'string' && state.book_title ? state.book_title : '（未命名）',
    chapter,
    truth,
    character_knowledge: characterKnowledge,
    reader: { known, hidden },
    unresolved,
  };
}

/**
 * Trusted entry files win over the ledger for character knowledge. Only files
 * the commit writer produced carry origin "tracking-commit"; legacy migration
 * output may hold renderer placeholders and is ignored.
 */
function overlayCharacterEntries(layout, state) {
  const sources = {};
  const tracking = layout.dirs.tracking;
  if (!tracking) return sources;
  const dir = path.join(tracking, 'characters');
  let names;
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return sources;
  }
  for (const name of names) {
    const id = path.basename(name, '.json');
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      continue;
    }
    if (!isObject(entry) || entry.origin !== 'tracking-commit' || !isObject(entry.sections)) continue;
    if (!isObject(state.characters)) state.characters = {};
    state.characters[id] = entry.sections;
    sources[id] = `characters/${name}`;
  }
  return sources;
}

function formatText(report) {
  const lines = [`knowledge-report ${report.book_title} 第${report.chapter}章`];
  lines.push(`  事實 ${report.truth.length} 筆`);
  for (const item of report.truth) {
    const reveal = item.revealed_at === null ? '未揭示' : `第${item.revealed_at}章揭示`;
    lines.push(`  ${item.id} ${item.story_time ?? '—'} ${item.fact}（${reveal}）`);
  }
  lines.push(`  讀者已知 ${report.reader.known.length} 筆，未知 ${report.reader.hidden.length} 筆`);
  for (const character of report.character_knowledge) {
    lines.push(`  ${character.id} 知道 ${character.knowledge.length} 項`);
  }
  for (const item of report.unresolved) lines.push(`  未歸戶 ${item.source} ${item.reason}：${item.text}`);
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const args = { book: null, chapter: undefined, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const readValue = () => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (index + 1 >= argv.length) throw new Error(`${token} 需要值`);
      index += 1;
      return argv[index];
    };
    if (token === '--book' || token.startsWith('--book=')) args.book = readValue();
    else if (token === '--chapter' || token.startsWith('--chapter=')) {
      const raw = readValue();
      if (!/^\d+$/.test(raw)) throw new Error(`--chapter 需要非負整數：${raw}`);
      args.chapter = Number(raw);
    } else if (token === '--json') args.json = true;
    else if (token === '-h' || token === '--help') args.help = true;
    else throw new Error(`無法辨識的參數：${token}`);
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`knowledge-report: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node knowledge_report.js --book <bookDir> [--chapter <N>] [--json]\n');
    return 0;
  }
  if (!args.book) {
    process.stderr.write('knowledge-report: 缺少 --book\n');
    return 2;
  }
  let layout;
  try {
    layout = layoutLib.resolveBookLayout(args.book);
  } catch (error) {
    process.stderr.write(`knowledge-report: ${error.message}\n`);
    return 1;
  }
  const statePath = path.join(layout.dirs.tracking, '_tracking-state.json');
  let state;
  try {
    state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch (error) {
    process.stderr.write(`knowledge-report: 讀不到 tracking state ${statePath}：${error.message}\n`);
    return 1;
  }
  if (!isObject(state)) {
    process.stderr.write(`knowledge-report: tracking state 必須是物件：${statePath}\n`);
    return 1;
  }
  const chapter = args.chapter === undefined ? state.last_committed_chapter : args.chapter;
  if (!isInt(chapter) || chapter < 0) {
    process.stderr.write('knowledge-report: 無法判斷章號；請給 --chapter 或先建立 tracking state\n');
    return 1;
  }
  const sources = overlayCharacterEntries(layout, state);
  const report = buildReport(state, chapter, sources);
  try {
    const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    jsonSchema.compile(schema, SCHEMA_NAME)(report);
  } catch (error) {
    process.stderr.write(`knowledge-report: 輸出未通過 schema：${error.message}\n`);
    return 1;
  }
  process.stdout.write(args.json ? `${JSON.stringify(report, null, 2)}\n` : formatText(report));
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { SCHEMA_NAME, buildReport, formatText, main, parseArgs };
