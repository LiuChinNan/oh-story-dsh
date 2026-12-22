#!/usr/bin/env node
'use strict';

/**
 * knowledge_report.js - read-only projection of who knows what at one chapter.
 *
 * Sources (first version, character only):
 *   - tracking_commit.loadState: the checkpoint plus the per-entry living
 *     state files (timeline events: truth and reader reveal projection).
 *   - tracking/facts and tracking/knowledge: the typed fact catalog and the
 *     belief edges; character knowledge comes only from the edges.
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
const { md5Hex } = require('./tracking-io.js');

const SCHEMA_PATH = path.join(__dirname, '..', 'references', 'data', 'knowledge-report.schema.json');
const SCHEMA_NAME = 'knowledge-report/v1';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return Number.isInteger(value);
}

/** Strip the kind prefix from a logical reference such as fact:E001. */
function refId(value) {
  const text = String(value ?? '');
  const at = text.indexOf(':');
  return at === -1 ? text : text.slice(at + 1);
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
function buildReport(state, chapter, sources = {}, typed = {}) {
  const unresolved = [];
  for (const item of Array.isArray(typed.unresolved) ? typed.unresolved : []) unresolved.push(item);
  const typedFacts = Array.isArray(typed.facts) ? typed.facts : [];
  const typedBeliefs = Array.isArray(typed.beliefs) ? typed.beliefs : [];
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
    const first = isInt(raw.first_recorded_at_chapter) ? raw.first_recorded_at_chapter : null;
    if (first !== null && first > chapter) continue;
    const fact = typeof raw.objective_fact === 'string' ? raw.objective_fact.trim() : '';
    if (!fact) {
      unresolved.push({ at: `timeline.${key}.objective_fact`, reason: '不是文字或為空', raw: textOf(raw.objective_fact ?? '') });
    }
    // The ledger's timeline field is named `characters`, but it lists the people
    // present at the event. The report calls it what it is: participants. Who
    // knows the fact is only ever `known_by`, from the belief edges.
    let participants = [];
    if (Array.isArray(raw.characters)) {
      participants = raw.characters.filter((item) => typeof item === 'string');
    } else if (raw.characters !== undefined) {
      unresolved.push({ at: `timeline.${key}.characters`, reason: '不是陣列', raw: textOf(raw.characters) });
    }
    rows.push({
      fact_id: typeof raw.id === 'string' && raw.id ? raw.id : key,
      fact,
      story_time: typeof raw.story_time === 'string' ? raw.story_time : null,
      revealed_at: isInt(raw.reveal_chapter) ? raw.reveal_chapter : null,
      participants,
      reveals: Array.isArray(raw.reveals) ? raw.reveals.filter((item) => isObject(item)) : [],
      reveal_status: typeof raw.reveal_status === 'string' ? raw.reveal_status : null,
      reader_text: typeof raw.reader_belief === 'string' && raw.reader_belief.trim() ? raw.reader_belief.trim() : fact,
    });
  }
  const world = isObject(state.world) ? state.world : {};
  if (state.world !== undefined && !isObject(state.world)) {
    unresolved.push({ at: 'world', reason: '不是物件', raw: textOf(state.world) });
  }
  const worldLinks = [];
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
      // A world fact that names its canonical Fact is a pointer, not a second
      // reader state: the reveal lives on tracking-fact.reader.
      if (typeof fact.fact_id === 'string' && fact.fact_id) {
        worldLinks.push({
          fact_id: refId(fact.fact_id),
          at: where + '.fact_id',
        });
        return;
      }
      rows.push({
        fact_id: `world:${topic}:${typeof fact.id === 'string' && fact.id ? fact.id : index}`,
        fact: statement,
        story_time: null,
        revealed_at: isInt(fact.reveal_chapter) ? fact.reveal_chapter : null,
        participants: [],
        reveal_status: typeof fact.reveal_status === 'string' ? fact.reveal_status : null,
        reader_text: statement,
      });
    });
  }
  // Typed knowledge layer: the fact catalog carries truth and the reader
  // reveal; belief edges carry who is aware. Both are live sources, so the
  // report reconciles them with the timeline instead of picking a winner.
  const catalogById = new Map(typedFacts.map((fact) => [fact.fact_id, fact]));
  const knownByFact = new Map();
  for (const edge of typedBeliefs) {
    if (!edge.holder_id || !BELIEF_AWARE.has(edge.belief_state)) continue;
    if (!knownByFact.has(edge.fact_id)) knownByFact.set(edge.fact_id, new Set());
    knownByFact.get(edge.fact_id).add(edge.holder_id);
  }
  const secrets = typedFacts
    .filter((fact) => fact.secret === true)
    .map((fact) => ({
      fact_id: fact.fact_id,
      statement: fact.statement,
      subject_id: fact.subject_id,
      reader_known: fact.readerKnown,
      known_by: [...(knownByFact.get(fact.fact_id) ?? [])].sort(),
    }))
    .sort((left, right) => compare(left.fact_id, right.fact_id));
  for (const row of rows) {
    const catalog = catalogById.get(row.fact_id);
    if (catalog) {
      row.truth = catalog.truth;
      row.catalog_statement = catalog.statement;
      row.reader_known = catalog.readerKnown;
    }
    const knownBy = knownByFact.get(row.fact_id);
    if (catalog) row.known_by = [...(knownBy ?? [])].sort();
    else if (knownBy) row.known_by = [...knownBy].sort();
  }
  for (const catalog of typedFacts) {
    if (rows.some((row) => row.fact_id === catalog.fact_id)) continue;
    rows.push({
      fact_id: catalog.fact_id,
      fact: catalog.statement,
      story_time: null,
      revealed_at: catalog.readerAt,
      participants: [],
      reveal_status: null,
      reader_text: catalog.statement,
      truth: catalog.truth,
      catalog_statement: catalog.statement,
      reader_known: catalog.readerKnown,
      known_by: [...(knownByFact.get(catalog.fact_id) ?? [])].sort(),
    });
  }
  rows.sort((left, right) => compare(left.fact_id, right.fact_id));

  const facts = rows.map((row) => {
    const item = {
      fact_id: row.fact_id,
      fact: row.fact,
      story_time: row.story_time,
      revealed_at: row.revealed_at,
      participants: row.participants,
    };
    if (row.truth !== undefined) item.truth = row.truth;
    if (row.catalog_statement !== undefined) item.catalog_statement = row.catalog_statement;
    if (row.reader_known !== undefined) item.reader_known = row.reader_known;
    if (row.known_by !== undefined) item.known_by = row.known_by;
    return item;
  });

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
  const statementsKnownBy = (holder) => {
    const seen = new Set();
    const out = [];
    for (const edge of typedBeliefs) {
      if (edge.holder_id !== holder || !BELIEF_AWARE.has(edge.belief_state)) continue;
      if (seen.has(edge.fact_id)) continue;
      seen.add(edge.fact_id);
      const catalog = catalogById.get(edge.fact_id);
      const row = catalog ? null : rows.find((item) => item.fact_id === edge.fact_id);
      out.push(catalog ? catalog.statement : row ? row.fact : edge.fact_id);
    }
    return out;
  };
  for (const [name, raw] of Object.entries(isObject(state.characters) ? state.characters : {})) {
    if (!isObject(raw)) {
      unresolved.push({ at: `characters.${name}`, reason: '不是物件', raw: textOf(raw) });
      continue;
    }
    // Free-text beliefs are retired: character knowledge is only the typed
    // edges. An old entry file is reported, never read as a second model.
    if (raw.beliefs !== undefined) {
      unresolved.push({
        at: `characters.${name}.beliefs`,
        reason: '已退役的自由文字認知；先跑 knowledge_migrate 轉成型別邊',
        raw: textOf(raw.beliefs),
      });
    }
    characterKnowledge.push({
      character: name,
      beliefs: statementsKnownBy(`character:${name}`),
      path: sources[name] ?? `_tracking-state.json#characters.${name}`,
      as_of_chapter: null,
    });
  }
  for (const holder of new Set(typedBeliefs.map((edge) => edge.holder_id).filter(Boolean))) {
    if (!holder.startsWith('character:')) continue;
    const name = holder.slice('character:'.length);
    if (characterKnowledge.some((entry) => entry.character === name)) continue;
    characterKnowledge.push({
      character: name,
      beliefs: statementsKnownBy(holder),
      path: `knowledge/（${holder}）`,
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

  const timelineKnown = (row) => (row.revealed_at !== null ? row.revealed_at <= chapter : row.reveal_status === '已揭示');

  const beliefs = typedBeliefs
    .filter((edge) => edge.holder_id && (catalogById.has(edge.fact_id) || rows.some((row) => row.fact_id === edge.fact_id)))
    .map((edge) => {
      const catalog = catalogById.get(edge.fact_id);
      const row = catalog ? null : rows.find((item) => item.fact_id === edge.fact_id);
      return {
        holder_id: edge.holder_id,
        fact_id: edge.fact_id,
        belief_state: edge.belief_state,
        learned_from: edge.learned_from,
        learned_at_chapter: edge.learned_at_chapter,
        confidence: edge.confidence,
        reveal: {
          // author 是常數：作者永遠看得到真相，所以不落盤。
          author: true,
          character: BELIEF_AWARE.has(edge.belief_state),
          reader: catalog ? catalog.readerKnown : row ? timelineKnown(row) : false,
        },
      };
    }).sort((left, right) => compare(left.holder_id ?? '', right.holder_id ?? '') || compare(left.fact_id, right.fact_id));

  const conflicts = [];
  for (const row of rows) {
    for (const reveal of row.reveals ?? []) {
      const target = refId(reveal.fact_id);
      if (catalogById.has(target) || rows.some((item) => item.fact_id === target)) continue;
      conflicts.push({
        kind: 'reveal_without_fact',
        at: `timeline.${row.fact_id}.reveals`,
        detail: `揭露指向不存在的事實 ${target}`,
      });
    }
    // A participant is someone present at the event, not someone who knows the
    // fact. This only reports the gap between the two sources; it never turns a
    // participant into a knower. `known_by` stays the only answer to who knows.
    for (const name of row.participants) {
      const holder = `character:${name}`;
      if (typedBeliefs.some((edge) => edge.fact_id === row.fact_id && edge.holder_id === holder)) continue;
      conflicts.push({
        kind: 'timeline_character_without_belief',
        at: `timeline.${row.fact_id}.characters`,
        detail: `${holder} 出現在事件，但沒有對應的 belief 邊`,
      });
    }
  }
  for (const link of worldLinks) {
    const catalog = catalogById.get(link.fact_id);
    if (!catalog) {
      unresolved.push({ at: link.at, reason: `指向不存在的事實 ${link.fact_id}`, raw: link.fact_id });
    }
  }

  conflicts.sort((left, right) => compare(left.at, right.at) || compare(left.kind, right.kind));

  unresolved.sort((left, right) => compare(left.at, right.at) || compare(left.reason, right.reason));

  return {
    schema: SCHEMA_NAME,
    book_title: typeof state.book_title === 'string' && state.book_title ? state.book_title : '（未命名）',
    chapter,
    facts,
    character_knowledge: characterKnowledge,
    faction_knowledge: factionKnowledge,
    beliefs,
    secrets,
    conflicts,
    reader: { known, hidden },
    unresolved,
  };
}

/**
 * Trusted character entry files, as display sources. The living state itself
 * comes from tracking_commit.loadState; this only reports where it came from.
 * The checkpoint manifest names the exact bytes the commit wrote, so an entry
 * file whose digest no longer matches is not what the report read: it gets no
 * path. Only without a manifest does the commit writer's origin marker stand in.
 */
function characterEntrySources(layout, manifest) {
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
  const committed = Array.isArray(manifest)
    ? new Map(manifest
      .filter((row) => row && typeof row.path === 'string')
      .map((row) => [row.path, row.md5]))
    : null;
  for (const name of names) {
    const id = path.basename(name, '.json');
    const relative = `characters/${name}`;
    if (committed !== null && !committed.has(relative)) continue;
    let raw;
    try {
      raw = fs.readFileSync(path.join(dir, name));
    } catch {
      continue;
    }
    if (committed !== null && md5Hex(raw) !== committed.get(relative)) continue;
    let entry;
    try {
      entry = JSON.parse(raw.toString('utf8'));
    } catch {
      continue;
    }
    if (!isObject(entry) || !isObject(entry.sections)) continue;
    if (committed === null && entry.origin !== 'tracking-commit') continue;
    sources[id] = relative;
  }
  return sources;
}

/** A holder counts as aware when the belief state is anything but plain unaware. */
const BELIEF_AWARE = new Set(['knows', 'suspects', 'partial', 'believes_true', 'believes_false']);

/** Read a directory of address documents; unreadable entries are kept, not skipped. */
function readAddressDocuments(tracking, name, unresolved) {
  let names;
  try {
    names = fs.readdirSync(path.join(tracking, name)).filter((entry) => entry.endsWith('.json')).sort();
  } catch {
    return [];
  }
  const documents = [];
  for (const file of names) {
    const at = `${name}/${file}`;
    let document;
    try {
      document = JSON.parse(fs.readFileSync(path.join(tracking, name, file), 'utf8'));
    } catch (error) {
      unresolved.push({ at, reason: '不是合法 JSON', raw: error.message });
      continue;
    }
    if (!isObject(document)) {
      unresolved.push({ at, reason: '不是物件', raw: textOf(document) });
      continue;
    }
    documents.push({ document, at });
  }
  return documents;
}

/**
 * Normalize the typed knowledge layer: facts (truth and reader reveal) and
 * belief edges (holder, target, state, provenance). Edges learned after the
 * queried chapter are not yet knowledge at that chapter.
 */
function normalizeTypedKnowledge(tracking, chapter, unresolved) {
  const facts = [];
  const byId = new Map();
  for (const { document, at } of readAddressDocuments(tracking, 'facts', unresolved)) {
    const sections = isObject(document.sections) ? document.sections : null;
    if (!sections) {
      unresolved.push({ at: `${at}.sections`, reason: '不是物件', raw: textOf(document.sections) });
      continue;
    }
    const factId = typeof sections.fact_id === 'string' && sections.fact_id
      ? sections.fact_id
      : typeof document.id === 'string' ? document.id : '';
    if (!factId) {
      unresolved.push({ at: `${at}.fact_id`, reason: '缺少事實 id', raw: textOf(sections.fact_id ?? '') });
      continue;
    }
    const statement = typeof sections.statement === 'string' ? sections.statement.trim() : '';
    if (!statement) unresolved.push({ at: `${at}.statement`, reason: '不是文字或為空', raw: textOf(sections.statement ?? '') });
    const TRUTHS = ['true', 'false', 'unknown'];
    if (sections.truth !== undefined && !TRUTHS.includes(sections.truth)) {
      unresolved.push({ at: `${at}.truth`, reason: '不是 true、false 或 unknown', raw: textOf(sections.truth) });
    }
    const truth = TRUTHS.includes(sections.truth) ? sections.truth : 'unknown';
    const reader = isObject(sections.reader) ? sections.reader : {};
    const READER_STATES = ['hidden', 'partial', 'revealed'];
    if (reader.reveal_state !== undefined && !READER_STATES.includes(reader.reveal_state)) {
      unresolved.push({ at: `${at}.reader.reveal_state`, reason: '不是 hidden、partial 或 revealed', raw: textOf(reader.reveal_state) });
    }
    if (reader.reveal_chapter !== undefined && reader.reveal_chapter !== null && !isInt(reader.reveal_chapter)) {
      unresolved.push({ at: `${at}.reader.reveal_chapter`, reason: '不是整數或 null', raw: textOf(reader.reveal_chapter) });
    }
    const readerAt = isInt(reader.reveal_chapter) ? reader.reveal_chapter : null;
    const readerKnown = readerAt !== null ? readerAt <= chapter : reader.reveal_state === 'revealed';
    if (byId.has(factId)) {
      unresolved.push({ at, reason: `重複事實 ${factId}`, raw: factId });
      continue;
    }
    const fact = { fact_id: factId, statement, truth, readerKnown, readerAt, at,
      secret: sections.secret === true,
      subject_id: typeof sections.subject_id === 'string' ? sections.subject_id : null };
    byId.set(factId, fact);
    facts.push(fact);
  }

  const beliefs = [];
  for (const { document, at } of readAddressDocuments(tracking, 'knowledge', unresolved)) {
    const sections = isObject(document.sections) ? document.sections : null;
    if (!sections) {
      unresolved.push({ at: `${at}.sections`, reason: '不是物件', raw: textOf(document.sections) });
      continue;
    }
    const holder = typeof sections.holder_id === 'string' ? sections.holder_id : '';
    const factId = typeof sections.fact_id === 'string' ? sections.fact_id : '';
    if (!holder) unresolved.push({ at: `${at}.holder_id`, reason: '缺少持有者', raw: textOf(sections.holder_id ?? '') });
    if (!factId) {
      unresolved.push({ at: `${at}.fact_id`, reason: '缺少事實 id', raw: textOf(sections.fact_id ?? '') });
      continue;
    }
    if (!byId.has(factId)) unresolved.push({ at: `${at}.fact_id`, reason: `指向不存在的事實 ${factId}`, raw: factId });
    const BELIEF_STATES = ['unaware', 'suspects', 'partial', 'believes_true', 'believes_false', 'knows'];
    if (sections.belief_state !== undefined && !BELIEF_STATES.includes(sections.belief_state)) {
      unresolved.push({ at: `${at}.belief_state`, reason: '不在 BeliefState 的封閉集合', raw: textOf(sections.belief_state) });
    }
    if (sections.confidence !== undefined && !(isInt(sections.confidence) && sections.confidence >= 0 && sections.confidence <= 100)) {
      unresolved.push({ at: `${at}.confidence`, reason: '不是 0 到 100 的整數', raw: textOf(sections.confidence) });
    }
    if (isObject(sections.learned_at) && sections.learned_at.chapter !== undefined && !isInt(sections.learned_at.chapter)) {
      unresolved.push({ at: `${at}.learned_at.chapter`, reason: '不是整數', raw: textOf(sections.learned_at.chapter) });
    }
    const learnedAt = isObject(sections.learned_at) && isInt(sections.learned_at.chapter)
      ? sections.learned_at.chapter
      : null;
    if (learnedAt !== null && learnedAt > chapter) continue;
    beliefs.push({
      holder_id: holder || null,
      fact_id: factId,
      belief_state: BELIEF_STATES.includes(sections.belief_state) ? sections.belief_state : null,
      learned_from: typeof sections.learned_from === 'string' ? sections.learned_from : null,
      learned_at_chapter: learnedAt,
      confidence: isInt(sections.confidence) ? sections.confidence : null,
      at,
    });
  }
  return { facts, beliefs };
}

function formatText(report) {
  const lines = [`knowledge-report ${report.book_title} 第${report.chapter}章`];
  lines.push(`  事實 ${report.facts.length} 筆`);
  for (const item of report.facts) {
    const reveal = item.revealed_at === null ? '未揭示' : `第${item.revealed_at}章揭示`;
    const truth = item.truth === undefined ? '' : `真相 ${item.truth}，`;
    const knownBy = item.known_by && item.known_by.length ? `，知道：${item.known_by.join('、')}` : '';
    lines.push(`  ${item.fact_id} ${item.story_time ?? '—'} ${item.fact}（${truth}${reveal}${knownBy}）`);
  }
  lines.push(`  讀者已知 ${report.reader.known.length} 筆，未知 ${report.reader.hidden.length} 筆`);
  for (const character of report.character_knowledge) {
    if (!character.beliefs.length) continue;
    lines.push(`  ${character.character} 已知 ${character.beliefs.length} 項：${character.beliefs.join('、')}`);
  }
  for (const edge of report.beliefs) {
    lines.push(`  belief ${edge.holder_id} → ${edge.fact_id} ${edge.belief_state ?? '未記'}（author:truth character:${edge.reveal.character} reader:${edge.reveal.reader}）`);
  }
  for (const item of report.secrets) {
    const about = item.subject_id ? `，關於 ${item.subject_id}` : '';
    const known = item.known_by.length ? `，知情：${item.known_by.join('、')}` : '，無人知情';
    lines.push(`  秘密 ${item.fact_id} ${item.statement}（讀者${item.reader_known ? '已知' : '未知'}${about}${known}）`);
  }
  for (const conflict of report.conflicts) lines.push(`  衝突 ${conflict.kind} ${conflict.at}：${conflict.detail}`);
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
  const sources = characterEntrySources(layout, state.manifest);
  const typedUnresolved = [];
  const typed = normalizeTypedKnowledge(layout.dirs.tracking, chapter, typedUnresolved);
  typed.unresolved = typedUnresolved;
  const report = buildReport(state, chapter, sources, typed);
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
