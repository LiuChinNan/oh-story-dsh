#!/usr/bin/env node
'use strict';

/**
 * knowledge_migrate.js - one-time migration of the retired knowledge fields
 * into the typed knowledge layer.
 *
 * Old sources:
 *   tracking/secret/*.json      sections.holder_ids[] / hidden_from_ids[]
 *   tracking/personal/*.json    secrets[] (plain strings)
 *   tracking/characters/*.json  sections.holding_knowledge[]
 *
 * New documents:
 *   tracking/facts/<id>.json       tracking-fact (truth layer)
 *   tracking/knowledge/<id>.json   tracking-knowledge (belief edges)
 *
 * Run this after tracking_migrate.js when the old Markdown carried 「已知信息」:
 * tracking_migrate writes it as sections.beliefs, and this tool is what turns
 * that intermediate into facts and belief edges before tracking_commit check.
 *
 * Dry run by default; --apply writes the new documents and removes the old
 * fields. hidden_from_ids creates no edge: absence already means unaware.
 *
 * tracking/personal is not written here with writeJson (2026-12-24 ruling:
 * tracking owns it): a migrated person state goes through the tracking
 * personal lane, propose → requireProjectablePersonalFragments →
 * applyPersonalFragments — the same auto-projection story-sim uses — so the
 * state becomes a Review candidate in the person's ledger and the checkpoint
 * manifest records it. If the state is not a valid person state once
 * `secrets` is removed (through_chapter, character_id, character_slug,
 * history), the run is refused before anything is written: this tool does
 * not invent those fields.
 *
 * CLI:
 *   node knowledge_migrate.js --book <bookDir> [--apply] [--json]
 *
 * Exit codes: 0 ok, 1 unreadable book, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const layoutLib = require('./layout.js');
// tracking/personal has exactly one writer lane (2026-12-24 ruling): the
// tracking personal flow in tracking-transaction, surfaced through
// tracking_commit. This migration proposes through it, never writes the file.
const trackingCommit = require('./tracking_commit.js');
const { requirePersonStateShape } = require('./tracking-transaction.js');

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readDir(dir) {
  let names;
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
  return names.map((name) => {
    const file = path.join(dir, name);
    try {
      return { file, name, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (error) {
      return { file, name, error: error.message };
    }
  });
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function refHolder(id) {
  const text = String(id ?? '');
  return /^(character|faction|audience):/.test(text) ? text : `character:${text}`;
}

/** Strip the kind prefix from a logical reference such as fact:E001. */
function refId(value) {
  const text = String(value ?? '');
  const at = text.indexOf(':');
  return at === -1 ? text : text.slice(at + 1);
}

/** Retired reader vocabularies, mapped onto Knowledge.BeliefState. */
const MIGRATION_MAP = require('../references/data/migration-map.json');
const REVEAL_STATE = MIGRATION_MAP.values?.reveal_status ?? {};

function migrate(book, { apply = false } = {}) {
  const layout = layoutLib.resolveBookLayout(book);
  const tracking = layout.dirs.tracking;
  const created = { facts: [], beliefs: [], skipped: [], removed: [], errors: [] };
  const changedEntries = [];

  // tracking owns tracking/personal (2026-12-24 ruling), so a legacy personal
  // file may only migrate when its content minus `secrets` is already a valid
  // person state. Check every file BEFORE anything is written; through_chapter,
  // character_id, character_slug and history come from the file, never from
  // this tool inventing fields.
  for (const doc of readDir(path.join(tracking, 'personal'))) {
    if (doc.error || !isObject(doc.value) || doc.value.secrets === undefined) continue;
    const migrated = { ...doc.value };
    delete migrated.secrets;
    try {
      requirePersonStateShape(migrated, `personal/${doc.name}`);
    } catch (error) {
      throw new Error(`${doc.file} 移除 secrets 後不是合法的角色狀態，拒絕遷移、不寫任何檔：${error.message}`);
    }
  }

  const facts = new Map();
  const factUsed = new Set();
  for (const doc of readDir(path.join(tracking, 'facts'))) {
    if (doc.error) { created.errors.push({ at: `facts/${doc.name}`, reason: doc.error }); continue; }
    const id = doc.value?.sections?.fact_id ?? doc.value?.id;
    if (typeof id === 'string') { facts.set(id, doc.value); factUsed.add(id); }
  }
  const beliefUsed = new Set();
  const beliefKeys = new Set();
  for (const doc of readDir(path.join(tracking, 'knowledge'))) {
    if (doc.error) { created.errors.push({ at: `knowledge/${doc.name}`, reason: doc.error }); continue; }
    const sections = doc.value?.sections ?? {};
    if (typeof doc.value?.id === 'string') beliefUsed.add(doc.value.id);
    if (sections.holder_id && sections.fact_id) beliefKeys.add(`${sections.holder_id}|${sections.fact_id}`);
  }

  const nextId = (prefix, used) => {
    let n = 900;
    while (used.has(`${prefix}${n}`)) n += 1;
    const id = `${prefix}${n}`;
    used.add(id);
    return id;
  };

  const ensureFact = (factId, statement) => {
    if (factId && facts.has(factId)) return factId;
    const text = typeof statement === 'string' && statement.trim() ? statement.trim() : null;
    if (!factId && text) {
      for (const [id, document] of facts) {
        if (document?.sections?.statement === text) return id;
      }
    }
    const id = factId || nextId('F', factUsed);
    const document = {
      schema_version: 1,
      kind: 'tracking-fact',
      id,
      sections: {
        fact_id: id,
        statement: text ?? id,
        truth: 'unknown',
        reader: { reveal_state: 'hidden', reveal_chapter: null, method: null },
      },
    };
    if (apply) writeJson(path.join(tracking, 'facts', `${id}.json`), document);
    facts.set(id, document);
    factUsed.add(id);
    created.facts.push({ fact_id: id, statement: document.sections.statement });
    return id;
  };

  const ensureBelief = (holderId, factId, extra = {}) => {
    const key = `${holderId}|${factId}`;
    if (beliefKeys.has(key)) {
      created.skipped.push({ holder_id: holderId, fact_id: factId, reason: '已有 belief 邊' });
      return null;
    }
    const id = nextId('B', beliefUsed);
    const sections = {
      holder_id: holderId,
      fact_id: factId,
      belief_state: extra.belief_state ?? 'knows',
      learned_from: extra.learned_from ?? 'assumed',
      learned_at: { chapter: Number.isInteger(extra.chapter) ? extra.chapter : 1 },
    };
    if (Number.isInteger(extra.confidence)) sections.confidence = extra.confidence;
    if (apply) writeJson(path.join(tracking, 'knowledge', `${id}.json`), { schema_version: 1, kind: 'tracking-knowledge', id, sections });
    beliefKeys.add(key);
    beliefUsed.add(id);
    created.beliefs.push({ id, holder_id: holderId, fact_id: factId, belief_state: sections.belief_state });
    return id;
  };

  for (const doc of readDir(path.join(tracking, 'secret'))) {
    if (doc.error) { created.errors.push({ at: `secret/${doc.name}`, reason: doc.error }); continue; }
    const sections = doc.value?.sections ?? {};
    const factId = ensureFact(typeof sections.fact_id === 'string' ? sections.fact_id : null, sections.notes?.text);
    for (const holder of Array.isArray(sections.holder_ids) ? sections.holder_ids : []) ensureBelief(refHolder(holder), factId);
    if (apply && (sections.holder_ids !== undefined || sections.hidden_from_ids !== undefined)) {
      delete sections.holder_ids;
      delete sections.hidden_from_ids;
      writeJson(doc.file, doc.value);
      created.removed.push({ at: `secret/${doc.name}`, fields: ['holder_ids', 'hidden_from_ids'] });
    }
  }

  for (const doc of readDir(path.join(tracking, 'personal'))) {
    if (doc.error) { created.errors.push({ at: `personal/${doc.name}`, reason: doc.error }); continue; }
    const value = doc.value ?? {};
    const holder = refHolder(value.character_slug ?? value.name);
    for (const secret of Array.isArray(value.secrets) ? value.secrets : []) {
      if (typeof secret !== 'string' || !secret.trim()) continue;
      const factId = ensureFact(null, secret);
      ensureBelief(holder, factId, { belief_state: 'believes_true' });
    }
    if (apply && value.secrets !== undefined) {
      delete value.secrets;
      // Same lane as story-sim's commitPersonalStates (2026-12-24 ruling:
      // tracking is the only writer of tracking/personal): propose the
      // migrated state as a Review candidate in the person's ledger, then let
      // tracking project it onto tracking/personal/<x-tag>.json and name it
      // in the checkpoint manifest. This tool never writes the file itself.
      const through = Number.isInteger(value.through_chapter) ? value.through_chapter : 0;
      const digest = crypto.createHash('md5').update(JSON.stringify(value)).digest('hex').slice(0, 8);
      const proposal = trackingCommit.proposePersonal(book, { states: [value] }, { transactionId: `p${through}-${digest}` });
      trackingCommit.requireProjectablePersonalFragments(book, proposal.fragments);
      trackingCommit.applyPersonalFragments(book, proposal.fragments);
      created.removed.push({ at: `personal/${doc.name}`, fields: ['secrets'] });
      if (path.basename(doc.file) !== `${value.character_id}.json`) {
        fs.rmSync(doc.file);
        created.removed.push({ at: `personal/${doc.name}`, fields: ['舊檔名（person state 一律以 <x-tag>.json 命名）'] });
      }
    }
  }

  for (const doc of readDir(path.join(tracking, 'characters'))) {
    if (doc.error) { created.errors.push({ at: `characters/${doc.name}`, reason: doc.error }); continue; }
    const sections = doc.value?.sections ?? {};
    const holder = refHolder(doc.value.slug ?? doc.value.id);
    for (const item of Array.isArray(sections.holding_knowledge) ? sections.holding_knowledge : []) {
      if (!isObject(item) || typeof item.fact_id !== 'string') continue;
      const factId = ensureFact(item.fact_id, item.fact_id);
      ensureBelief(holder, factId, {
        belief_state: 'knows',
        chapter: item.learned_at_chapter,
        confidence: item.confidence,
      });
    }
    // Free-text beliefs were the second cognitive model. Each one becomes a
    // fact plus an edge; believes_true because the text never said how sure.
    for (const belief of Array.isArray(sections.beliefs) ? sections.beliefs : []) {
      if (typeof belief !== 'string' || !belief.trim()) continue;
      const factId = ensureFact(null, belief);
      ensureBelief(holder, factId, { belief_state: 'believes_true' });
    }
    const hadHolding = sections.holding_knowledge !== undefined;
    const hadBeliefs = sections.beliefs !== undefined;
    if (apply && (hadHolding || hadBeliefs)) {
      delete sections.holding_knowledge;
      delete sections.beliefs;
      writeJson(doc.file, doc.value);
      const fields = [];
      if (hadHolding) fields.push('holding_knowledge');
      if (hadBeliefs) fields.push('beliefs');
      created.removed.push({ at: `characters/${doc.name}`, fields });
      changedEntries.push(`characters/${doc.name}`);
    }
  }

  // Retired World.Fact reveal fields: reader state belongs to tracking-fact.
  for (const doc of readDir(layout.dir('tracking.world'))) {
    if (doc.error) { created.errors.push({ at: `world/${doc.name}`, reason: doc.error }); continue; }
    const items = Array.isArray(doc.value?.sections?.facts) ? doc.value.sections.facts : [];
    let changed = false;
    for (const item of items) {
      if (!isObject(item) || item.reveal_status === undefined) continue;
      const factId = ensureFact(typeof item.fact_id === 'string' ? refId(item.fact_id) : null, item.statement);
      const fact = facts.get(factId);
      fact.sections.reader = {
        reveal_state: REVEAL_STATE[item.reveal_status] ?? 'hidden',
        reveal_chapter: Number.isInteger(item.reveal_chapter) ? item.reveal_chapter : null,
        method: fact.sections.reader?.method ?? null,
      };
      if (apply) writeJson(path.join(tracking, 'facts', `${factId}.json`), fact);
      item.fact_id = `fact:${factId}`;
      delete item.reveal_status;
      delete item.reveal_chapter;
      changed = true;
    }
    if (apply && changed) {
      writeJson(doc.file, doc.value);
      created.removed.push({ at: `world/${doc.name}`, fields: ['reveal_status', 'reveal_chapter'] });
      changedEntries.push(`world/${doc.name}`);
    }
  }

  // Retired tracking-event reader: the event records what it revealed, and the
  // fact keeps the state.
  for (const doc of readDir(layout.dir('tracking.timeline'))) {
    if (doc.error) { created.errors.push({ at: `timeline/${doc.name}`, reason: doc.error }); continue; }
    const sections = doc.value?.sections;
    if (!isObject(sections) || !isObject(sections.reader)) continue;
    const reader = sections.reader;
    if (typeof reader.belief === 'string' && reader.belief.trim()) sections.reader_note = reader.belief.trim();
    if (reader.reveal_status !== undefined && reader.reveal_status !== 'hidden') {
      const eventId = typeof doc.value.slug === 'string' && doc.value.slug !== '' ? doc.value.slug : doc.value.id;
      const factId = ensureFact(eventId, sections.fact);
      const fact = facts.get(factId);
      fact.sections.reader = {
        reveal_state: REVEAL_STATE[reader.reveal_status] ?? 'hidden',
        reveal_chapter: Number.isInteger(reader.reveal_chapter) ? reader.reveal_chapter : null,
        method: fact.sections.reader?.method ?? null,
      };
      if (apply) writeJson(path.join(tracking, 'facts', `${factId}.json`), fact);
      sections.reveals = [{ fact_id: `fact:${factId}`, audience: 'reader' }];
    }
    delete sections.reader;
    if (apply) {
      writeJson(doc.file, doc.value);
      created.removed.push({ at: `timeline/${doc.name}`, fields: ['reader'] });
      changedEntries.push(`timeline/${doc.name}`);
    }
  }

  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(path.join(tracking, '_tracking-state.json'), 'utf8'));
  } catch {
    state = {};
  }

  // The checkpoint may still carry the retired character beliefs and a hand
  // written reader_belief. Beliefs become edges; reader_belief becomes the
  // author note, because the reader state is projected from tracking-fact.
  let ledgerChanged = false;
  for (const [name, row] of Object.entries(isObject(state.characters) ? state.characters : {})) {
    if (!isObject(row) || !Array.isArray(row.beliefs)) continue;
    const holder = refHolder(name);
    for (const belief of row.beliefs) {
      if (typeof belief !== 'string' || !belief.trim()) continue;
      const factId = ensureFact(null, belief);
      ensureBelief(holder, factId, { belief_state: 'believes_true' });
    }
    delete row.beliefs;
    ledgerChanged = true;
    created.removed.push({ at: `_tracking-state.json#characters.${name}`, fields: ['beliefs'] });
  }
  for (const [identifier, row] of Object.entries(isObject(state.timeline) ? state.timeline : {})) {
    if (!isObject(row) || row.reader_belief === undefined) continue;
    if (row.reader_note === undefined) row.reader_note = row.reader_belief;
    delete row.reader_belief;
    ledgerChanged = true;
    created.removed.push({ at: `_tracking-state.json#timeline.${identifier}`, fields: ['reader_belief'] });
  }
  if (apply && ledgerChanged) writeJson(path.join(tracking, '_tracking-state.json'), state);

  // Retired World.RevealTiming: reader_at_chapter -> Fact.reader,
  // characters_at_chapter -> one belief per active character, method -> reader.method.
  for (const entry of readDir(path.join(layout.root, 'settings', 'world'))) {
    if (entry.error) { created.errors.push({ at: `settings/world/${entry.name}`, reason: entry.error }); continue; }
    const sections = entry.value?.sections ?? {};
    const reveal = isObject(sections.reveal) ? sections.reveal : null;
    if (!reveal) continue;
    const factId = ensureFact(null, typeof sections.logline === 'string' ? sections.logline : `世界觀 ${entry.value.id} 的揭示`);
    const reader = { reveal_state: Number.isInteger(reveal.reader_at_chapter) ? 'revealed' : 'hidden' };
    if (Number.isInteger(reveal.reader_at_chapter)) reader.reveal_chapter = reveal.reader_at_chapter;
    if (typeof reveal.method === 'string') reader.method = reveal.method;
    const fact = facts.get(factId);
    fact.sections.reader = { ...(fact.sections.reader ?? {}), ...reader };
    if (apply) writeJson(path.join(tracking, 'facts', `${factId}.json`), fact);
    if (Number.isInteger(reveal.characters_at_chapter)) {
      for (const name of Array.isArray(state.context?.active_character_names) ? state.context.active_character_names : []) {
        ensureBelief(refHolder(name), factId, { belief_state: 'knows', chapter: reveal.characters_at_chapter });
      }
    }
    if (apply) {
      delete sections.reveal;
      writeJson(entry.file, entry.value);
      created.removed.push({ at: `settings/world/${entry.name}`, fields: ['reveal'] });
    }
  }

  // Retired Character.HoldingSecret entries in volume-boundary snapshots.
  for (const doc of readDir(path.join(tracking, 'snapshots'))) {
    if (doc.error) { created.errors.push({ at: `snapshots/${doc.name}`, reason: doc.error }); continue; }
    const entries = Array.isArray(doc.value?.entries) ? doc.value.entries : Array.isArray(doc.value) ? doc.value : [];
    let changed = false;
    const kept = entries.filter((entry) => {
      if (entry?.class_name !== 'Character.HoldingSecret') return true;
      const factId = entry.value?.fact_id;
      const holder = entry.value?.holder_id ?? doc.value?.character_id ?? doc.value?.subject_id;
      if (typeof factId !== 'string' || !factId) {
        created.errors.push({ at: `snapshots/${doc.name}`, reason: 'HoldingSecret 缺 fact_id' });
        return true;
      }
      if (!holder) {
        created.errors.push({ at: `snapshots/${doc.name}`, reason: `HoldingSecret ${factId} 沒有持有者，不猜` });
        return true;
      }
      ensureFact(factId, factId);
      ensureBelief(refHolder(holder), factId, { belief_state: 'believes_true' });
      changed = true;
      return false;
    });
    if (apply && changed) {
      if (Array.isArray(doc.value?.entries)) doc.value.entries = kept;
      else doc.value = kept;
      writeJson(doc.file, doc.value);
      created.removed.push({ at: `snapshots/${doc.name}`, fields: ['Character.HoldingSecret'] });
    }
  }

  // Rewritten entry files are only trusted when the checkpoint manifest digest
  // matches their bytes; refresh it instead of silently falling back to the ledger.
  if (apply && changedEntries.length) {
    const stateFile = path.join(tracking, '_tracking-state.json');
    try {
      const ledger = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (Array.isArray(ledger.manifest)) {
        for (const item of ledger.manifest) {
          if (!item || !changedEntries.includes(item.path)) continue;
          item.md5 = crypto.createHash('md5').update(fs.readFileSync(path.join(tracking, item.path))).digest('hex');
        }
        writeJson(stateFile, ledger);
        created.removed.push({ at: '_tracking-state.json', fields: ['manifest md5 更新'] });
      }
    } catch (error) {
      created.errors.push({ at: '_tracking-state.json', reason: error.message });
    }
  }

  return { book, applied: apply, ...created };
}

function formatText(result) {
  const lines = [`knowledge-migrate ${result.book}${result.applied ? '（已套用）' : '（乾跑）'}`];
  lines.push(`  事實 ${result.facts.length} 筆，belief 邊 ${result.beliefs.length} 條，跳過 ${result.skipped.length} 條`);
  for (const item of result.facts) lines.push(`  fact ${item.fact_id} ${item.statement}`);
  for (const item of result.beliefs) lines.push(`  belief ${item.holder_id} → ${item.fact_id} ${item.belief_state}`);
  for (const item of result.skipped) lines.push(`  跳過 ${item.holder_id} → ${item.fact_id}：${item.reason}`);
  for (const item of result.removed) lines.push(`  移除 ${item.at}：${item.fields.join('、')}`);
  for (const item of result.errors) lines.push(`  錯誤 ${item.at}：${item.reason}`);
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const args = { book: null, apply: false, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--book' || token.startsWith('--book=')) {
      args.book = token.includes('=') ? token.slice(token.indexOf('=') + 1) : argv[++index];
    } else if (token === '--apply') args.apply = true;
    else if (token === '--json') args.json = true;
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
    process.stderr.write(`knowledge-migrate: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node knowledge_migrate.js --book <bookDir> [--apply] [--json]\n');
    return 0;
  }
  if (!args.book) {
    process.stderr.write('knowledge-migrate: 缺少 --book\n');
    return 2;
  }
  let result;
  try {
    result = migrate(args.book, { apply: args.apply });
  } catch (error) {
    process.stderr.write(`knowledge-migrate: ${error.message}\n`);
    return 1;
  }
  process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : formatText(result));
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { migrate, formatText, main, parseArgs };
