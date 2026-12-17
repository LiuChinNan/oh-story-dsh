#!/usr/bin/env node
'use strict';

/**
 * knowledge_report.js - read-only projection of who knows what at one chapter.
 *
 * Sources (first version, character only):
 *   - tracking_commit.loadState: the checkpoint plus the per-entry living
 *     state files (timeline events: truth and reader reveal; character
 *     snapshots: beliefs).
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
const trackingCommit = require('./tracking_commit.js');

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
    unresolved.push({ at: 'timeline', reason: '不是物件', raw: textOf(state.timeline) });
  }

  const rows = [];
  for (const [key, raw] of Object.entries(timeline)) {
    if (!isObject(raw)) {
      unresolved.push({ at: `timeline.${key}`, reason: '不是物件', raw: textOf(raw) });
      continue;
    }
    const first = isInt(raw.first_recorded_chapter) ? raw.first_recorded_chapter : null;
    if (first !== null && first > chapter) continue;
    const fact = typeof raw.objective_fact === 'string' ? raw.objective_fact.trim() : '';
    if (!fact) {
      unresolved.push({ at: `timeline.${key}.objective_fact`, reason: '不是文字或為空', raw: textOf(raw.objective_fact ?? '') });
    }
    let characters = [];
    if (Array.isArray(raw.characters)) {
      characters = raw.characters.filter((item) => typeof item === 'string');
    } else if (raw.characters !== undefined) {
      unresolved.push({ at: `timeline.${key}.characters`, reason: '不是陣列', raw: textOf(raw.characters) });
    }
    rows.push({
      fact_id: typeof raw.id === 'string' && raw.id ? raw.id : key,
      fact,
      story_time: typeof raw.story_time === 'string' ? raw.story_time : null,
      revealed_at: isInt(raw.reveal_chapter) ? raw.reveal_chapter : null,
      characters,
      reveal_status: typeof raw.reveal_status === 'string' ? raw.reveal_status : null,
      reader_text: typeof raw.reader_belief === 'string' && raw.reader_belief.trim() ? raw.reader_belief.trim() : fact,
    });
  }
  const world = isObject(state.world) ? state.world : {};
  if (state.world !== undefined && !isObject(state.world)) {
    unresolved.push({ at: 'world', reason: '不是物件', raw: textOf(state.world) });
  }
  for (const [topic, raw] of Object.entries(world)) {
    if (!isObject(raw)) {
      unresolved.push({ at: `world.${topic}`, reason: '不是物件', raw: textOf(raw) });
      continue;
    }
    if (raw.facts !== undefined && !Array.isArray(raw.facts)) {
      unresolved.push({ at: `world.${topic}.facts`, reason: '不是陣列', raw: textOf(raw.facts) });
    }
    (Array.isArray(raw.facts) ? raw.facts : []).forEach((fact, index) => {
      const where = `world.${topic}.facts[${index}]`;
      if (!isObject(fact)) {
        unresolved.push({ at: where, reason: '不是物件', raw: textOf(fact) });
        return;
      }
      const statement = typeof fact.statement === 'string' ? fact.statement.trim() : '';
      if (!statement) {
        unresolved.push({ at: where + '.statement', reason: '不是文字或為空', raw: textOf(fact.statement ?? '') });
      }
      rows.push({
        fact_id: `world:${topic}:${typeof fact.id === 'string' && fact.id ? fact.id : index}`,
        fact: statement,
        story_time: null,
        revealed_at: isInt(fact.reveal_chapter) ? fact.reveal_chapter : null,
        characters: [],
        reveal_status: typeof fact.reveal_status === 'string' ? fact.reveal_status : null,
        reader_text: statement,
      });
    });
  }
  rows.sort((left, right) => compare(left.fact_id, right.fact_id));

  const facts = rows.map(({ fact_id, fact, story_time, revealed_at, characters }) => ({
    fact_id, fact, story_time, revealed_at, characters,
  }));

  const known = [];
  const hidden = [];
  for (const row of rows) {
    const revealed = (row.revealed_at !== null && row.revealed_at <= chapter)
      || (row.revealed_at === null && row.reveal_status === '已揭示');
    const item = { fact_id: row.fact_id, statement: row.reader_text };
    (revealed ? known : hidden).push(item);
  }

  const characterKnowledge = [];
  if (state.characters !== undefined && !isObject(state.characters)) {
    unresolved.push({ at: 'characters', reason: '不是物件', raw: textOf(state.characters) });
  }
  for (const [name, raw] of Object.entries(isObject(state.characters) ? state.characters : {})) {
    if (!isObject(raw)) {
      unresolved.push({ at: `characters.${name}`, reason: '不是物件', raw: textOf(raw) });
      continue;
    }
    const beliefs = [];
    if (raw.beliefs !== undefined && !Array.isArray(raw.beliefs)) {
      unresolved.push({ at: `characters.${name}.beliefs`, reason: '不是陣列', raw: textOf(raw.beliefs) });
    }
    (Array.isArray(raw.beliefs) ? raw.beliefs : []).forEach((item, index) => {
      if (typeof item === 'string') beliefs.push(item);
      else unresolved.push({ at: `characters.${name}.beliefs[${index}]`, reason: '不是文字', raw: textOf(item) });
    });
    characterKnowledge.push({
      character: name,
      beliefs,
      path: sources[name] ?? `_tracking-state.json#characters.${name}`,
      as_of_chapter: null,
    });
  }
  characterKnowledge.sort((left, right) => compare(left.character, right.character));

  const factionKnowledge = [];
  if (state.factions !== undefined && !isObject(state.factions)) {
    unresolved.push({ at: 'factions', reason: '不是物件', raw: textOf(state.factions) });
  }
  for (const [name, raw] of Object.entries(isObject(state.factions) ? state.factions : {})) {
    if (!isObject(raw)) {
      unresolved.push({ at: `factions.${name}`, reason: '不是物件', raw: textOf(raw) });
      continue;
    }
    const list = (key) => {
      const values = [];
      if (raw[key] !== undefined && !Array.isArray(raw[key])) {
        unresolved.push({ at: `factions.${name}.${key}`, reason: '不是陣列', raw: textOf(raw[key]) });
      }
      (Array.isArray(raw[key]) ? raw[key] : []).forEach((item, index) => {
        if (typeof item === 'string') values.push(item);
        else unresolved.push({ at: `factions.${name}.${key}[${index}]`, reason: '不是文字', raw: textOf(item) });
      });
      return values;
    };
    factionKnowledge.push({ faction: name, stance: list('stance'), secrets: list('secrets') });
  }
  factionKnowledge.sort((left, right) => compare(left.faction, right.faction));
  unresolved.sort((left, right) => compare(left.at, right.at) || compare(left.reason, right.reason));

  return {
    schema: SCHEMA_NAME,
    book_title: typeof state.book_title === 'string' && state.book_title ? state.book_title : '（未命名）',
    chapter,
    facts,
    character_knowledge: characterKnowledge,
    faction_knowledge: factionKnowledge,
    reader: { known, hidden },
    unresolved,
  };
}

/**
 * Trusted character entry files, as display sources. The living state itself
 * comes from tracking_commit.loadState; this only reports where it came from.
 * Only files the commit writer produced carry origin "tracking-commit".
 */
function characterEntrySources(layout) {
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
    sources[id] = `characters/${name}`;
  }
  return sources;
}

function formatText(report) {
  const lines = [`knowledge-report ${report.book_title} 第${report.chapter}章`];
  lines.push(`  事實 ${report.facts.length} 筆`);
  for (const item of report.facts) {
    const reveal = item.revealed_at === null ? '未揭示' : `第${item.revealed_at}章揭示`;
    lines.push(`  ${item.fact_id} ${item.story_time ?? '—'} ${item.fact}（${reveal}）`);
  }
  lines.push(`  讀者已知 ${report.reader.known.length} 筆，未知 ${report.reader.hidden.length} 筆`);
  for (const character of report.character_knowledge) {
    lines.push(`  ${character.character} 知道 ${character.beliefs.length} 項`);
  }
  for (const item of report.unresolved) lines.push(`  未歸戶 ${item.at} ${item.reason}：${item.raw}`);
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
  // Entry files are the living state; the ledger stays the tolerant fallback.
  try {
    trackingCommit.overlayEntryFiles(args.book, state);
  } catch (error) {
    process.stderr.write(`knowledge-report: 追蹤條目檔無法讀取，改用主帳：${error.message}\n`);
  }
  const chapter = args.chapter === undefined
    ? (isInt(state.last_committed_chapter) ? state.last_committed_chapter : state.last_chapter)
    : args.chapter;
  if (!isInt(chapter) || chapter < 0) {
    process.stderr.write('knowledge-report: 無法判斷章號；請給 --chapter 或先建立 tracking state\n');
    return 1;
  }
  const sources = characterEntrySources(layout);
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
