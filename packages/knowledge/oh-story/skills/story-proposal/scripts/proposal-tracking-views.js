'use strict';

/**
 * Tracking views for proposal context: read the live tracking entry files and
 * project them into the chapter, promise and event rows a proposal cites.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const { requireBook } = require('./proposal-ledger.js');
const { ProposalError, isDir, isFile, isObject } = require('./support.js');
const { formatTarget } = require('./targets.js');

const LIST_SECTIONS = ['abilities_resources', 'relationships', 'beliefs', 'open_threads'];
const PROMISE_STATUS_BACK = { planted: '已埋', advanced: '已埋', paid: '已回收', abandoned: '放弃' };
const REVEAL_STATUS_BACK = { hidden: '未揭示', partial: '部分揭示', revealed: '已揭示' };


function readJsonObject(file, label) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ProposalError(label + ' 不是合法 JSON：' + file + '（' + error.message + '）');
  }
  if (!isObject(value)) throw new ProposalError(label + ' 必須是 JSON 物件：' + file);
  return value;
}


/** The Markdown renderer writes 无 for an empty list; it is not an entry. */
function livingList(value) {
  return value.filter((item) => item !== '无' && item !== '無');
}


/** A bare slug gets the character kind; an already logical ref is kept. */
function relationRef(value) {
  if (typeof value !== 'string' || value === '') return value;
  return value.includes(':') ? value : 'character:' + value;
}


/**
 * A personal relation is a relation edge held by one character, not a change
 * record: fill the identity the personal file already knows (from) and keep
 * only the fields Relation.Edge declares.
 */
function relationEdge(person, slug, relation, index) {
  if (!isObject(relation)) return undefined;
  const to = relationRef(relation.to);
  if (to === undefined) return undefined;
  const edge = {
    id: typeof relation.id === 'string' && relation.id !== '' ? relation.id : 'rel-' + String(index + 1).padStart(4, '0'),
    from: relation.from ?? 'character:' + (person.character_id ?? slug),
    to
  };
  for (const key of ['kind', 'attitude', 'since_chapter', 'until_chapter', 'note']) {
    if (relation[key] !== undefined) edge[key] = relation[key];
  }
  return edge;
}


/**
 * Character entry files: the layout's directory first, the canonical English
 * one last so a canonical file wins over a legacy duplicate.
 */
function characterEntryFiles(layout) {
  const files = new Map();
  for (const dir of [layout.dir('tracking.characters'), path.join(layout.root, 'tracking', 'characters')]) {
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
      files.set(path.basename(name, '.json'), path.join(dir, name));
    }
  }
  return files;
}


/**
 * Ledger rows as id/value pairs: an array (init input) or an object map
 * (committed ledger). Ids come from the row, or from position/key.
 */
function ledgerRows(value, prefix, sourceKey) {
  const rows = new Map();
  if (Array.isArray(value)) {
    value.forEach((row, index) => {
      if (!isObject(row)) return;
      const id = typeof row.id === 'string' && row.id ? row.id : prefix + String(index + 1).padStart(3, '0');
      rows.set(id, { value: row, source: sourceKey + '[' + index + ']' });
    });
  } else if (isObject(value)) {
    for (const [id, row] of Object.entries(value)) {
      if (!isObject(row)) continue;
      rows.set(id, { value: row, source: sourceKey + '.' + id });
    }
  }
  return rows;
}


/**
 * Trusted entry files in one tracking directory. Only the commit writer's
 * output is authority; a file without its origin marker is legacy and ignored.
 */
function trackingEntryFiles(layout, sub) {
  const files = new Map();
  const dir = path.join(layout.dir('tracking'), sub);
  if (!isDir(dir)) return files;
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
    const file = path.join(dir, name);
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new ProposalError('追蹤條目不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    if (!isObject(entry) || entry.origin !== 'tracking-commit' || !isObject(entry.sections)) continue;
    files.set(path.basename(name, '.json'), { sections: entry.sections, source: layout.rel(file) });
  }
  return files;
}


/** The ledger row a tracking-promise entry projects back to (same map as tracking_commit). */
function promiseRowFromSections(id, sections) {
  return {
    id,
    summary: sections.summary,
    opened_at_chapter: sections.opened_at?.chapter,
    planned_at_chapter: sections.due?.chapter ?? null,
    status: sections.ledger_status ?? PROMISE_STATUS_BACK[sections.status] ?? '已埋',
    importance: sections.importance ?? '中',
    updated_at_chapter: sections.updated_at?.chapter ?? sections.opened_at?.chapter,
  };
}


/** The ledger row a tracking-event entry projects back to (same map as tracking_commit). */
function eventRowFromSections(id, sections) {
  return {
    id,
    story_time: sections.at?.story_time ?? '',
    objective_fact: sections.fact ?? '',
    reader_belief: sections.reader?.belief ?? '',
    reveal_status: REVEAL_STATUS_BACK[sections.reader?.reveal_status] ?? '未揭示',
    reveal_chapter: sections.reader?.reveal_chapter ?? null,
    characters: (sections.participants ?? []).map((ref) => String(ref).slice(String(ref).indexOf(':') + 1)),
    first_recorded_at_chapter: sections.at?.chapter,
    updated_at_chapter: sections.updated_at?.chapter ?? sections.at?.chapter,
  };
}


/**
 * Project the tracking state into the tracking-* address layer. Read-only:
 * entry files are the living state, the ledger is the checkpoint and legacy
 * fallback.
 */
function trackingViews(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const ledgerPath = layout.path('trackingState');
  if (!isFile(ledgerPath)) return [];
  const ledger = readJsonObject(ledgerPath, '追蹤主帳');
  const entries = [];
  const push = (kind, id, value, source) => entries.push({ target: { kind, id }, value, source });
  const numbered = (prefix, index) => prefix + String(index + 1).padStart(3, '0');

  const events = Array.isArray(ledger.timeline_events)
    ? ledgerRows(ledger.timeline_events, 'E', 'timeline_events')
    : ledgerRows(ledger.timeline, 'E', 'timeline');
  for (const [id, item] of trackingEntryFiles(layout, 'timeline')) {
    events.set(id, { value: eventRowFromSections(id, item.sections), source: item.source });
  }
  for (const [id, item] of events) push('tracking-event', id, item.value, item.source);

  const promises = ledgerRows(ledger.foreshadow, 'F', 'foreshadow');
  for (const [id, item] of trackingEntryFiles(layout, 'foreshadow')) {
    promises.set(id, { value: promiseRowFromSections(id, item.sections), source: item.source });
  }
  for (const [id, item] of promises) push('tracking-promise', id, item.value, item.source);


  const snapshots = isObject(ledger.character_snapshots) ? ledger.character_snapshots
    : isObject(ledger.characters) ? ledger.characters : {};  const entryFiles = characterEntryFiles(layout);
  const names = [...new Set([...Object.keys(snapshots), ...entryFiles.keys()])]
    .sort((left, right) => left.localeCompare(right));
  for (const name of names) {
    const entryFile = entryFiles.get(name);
    if (entryFile !== undefined) {
      const entry = readJsonObject(entryFile, '角色條目');
      const sections = isObject(entry.sections) ? entry.sections : {};
      for (const key of LIST_SECTIONS) {
        if (Array.isArray(sections[key])) sections[key] = livingList(sections[key]);
      }
      const source = layout.rel(entryFile);
      push('tracking-character-state', name, sections, source);
      (Array.isArray(sections.beliefs) ? sections.beliefs : []).forEach((fact, index) => {
        push('tracking-knowledge', name + '/' + numbered('K', index), { holder_id: name, statement: fact },
          source + '.beliefs[' + index + ']');
      });
      (Array.isArray(sections.open_threads) ? sections.open_threads : []).forEach((thread, index) => {
        push('tracking-open-thread', name + '/' + numbered('T', index), { owner: name, summary: thread, status: 'open' },
          source + '.open_threads[' + index + ']');
      });
      continue;
    }
    const snapshot = snapshots[name];
    if (!isObject(snapshot)) continue;
    push('tracking-character-state', name, snapshot, 'character_snapshots.' + name);
    (Array.isArray(snapshot.beliefs) ? snapshot.beliefs : []).forEach((fact, index) => {
      push('tracking-knowledge', name + '/' + numbered('K', index), { holder_id: name, statement: fact },
        'character_snapshots.' + name + '.beliefs[' + index + ']');
    });
    (Array.isArray(snapshot.open_threads) ? snapshot.open_threads : []).forEach((thread, index) => {
      push('tracking-open-thread', name + '/' + numbered('T', index), { owner: name, summary: thread, status: 'open' },
        'character_snapshots.' + name + '.open_threads[' + index + ']');
    });
  }

  for (const [sub, kind] of [['factions', 'tracking-faction'], ['world', 'tracking-world']]) {
    for (const [id, item] of trackingEntryFiles(layout, sub)) {
      push(kind, id, item.sections, item.source);
    }
  }

  const personalDir = path.join(layout.dir('tracking'), 'personal');
  if (isDir(personalDir)) {
    for (const name of fs.readdirSync(personalDir).filter((file) => file.endsWith('.json')).sort()) {
      let person;
      try {
        person = JSON.parse(fs.readFileSync(path.join(personalDir, name), 'utf8'));
      } catch {
        continue;
      }
      if (!isObject(person)) continue;
      const slug = path.basename(name, '.json');
      (Array.isArray(person.secrets) ? person.secrets : []).forEach((secret, index) => {
        push('tracking-secret', slug + '/' + numbered('S', index), secret, 'personal/' + name + '.secrets[' + index + ']');
      });
      (Array.isArray(person.relations) ? person.relations : []).forEach((relation, index) => {
        const edge = relationEdge(person, slug, relation, index);
        if (edge !== undefined) {
          push('tracking-relation', slug + '/personal-' + numbered('R', index), edge,
            'personal/' + name + '.relations[' + index + ']');
        }
      });
    }
  }

  const filtered = options.type === undefined ? entries : entries.filter((entry) => entry.target.kind === options.type);
  return filtered.sort((left, right) => formatTarget(left.target).localeCompare(formatTarget(right.target)));
}

module.exports = { readJsonObject, livingList, characterEntryFiles, ledgerRows, trackingEntryFiles, promiseRowFromSections, eventRowFromSections, trackingViews };
