#!/usr/bin/env node
'use strict';

/**
 * sequence_view.js - read-only projection of a chapter's scenes onto knowledge.
 *
 * It answers, per scene: who is the viewpoint, what does the scene plan to show
 * or withhold from the reader, what does the viewpoint character actually
 * believe by this chapter, and where do plan and tracking disagree.
 *
 * Sources:
 *   - outline/sequence-*.json: scenes with viewpoint_id, shows_fact_ids,
 *     withholds_fact_ids (author intent for this telling).
 *   - tracking/facts/*.json: truth and the reader's reveal (what was shown).
 *   - tracking/knowledge/*.json: character belief edges.
 *   - tracking/_tracking-state.json: default chapter and book title.
 *
 * It never writes a file. It exits 0 even with gaps; gaps are data.
 *
 * CLI:
 *   node sequence_view.js --book <bookDir> [--chapter <N>] [--json]
 *
 * Exit codes: 0 ok, 1 unreadable book or tracking state, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');
const layoutLib = require('./layout.js');

const SCHEMA_NAME = 'sequence-view/v1';
const AWARE = new Set(['knows', 'suspects', 'partial', 'believes_true', 'believes_false']);
const REVIEW_SEVERITY = Object.freeze({
  withheld_but_already_revealed: 'error',
  planned_but_not_revealed: 'warning',
  viewpoint_denies_truth: 'warning',
  shown_but_viewpoint_unaware: 'info',
  viewpoint_misled: 'info',
});
const REVIEW_ACTIONS = Object.freeze({
  withheld_but_already_revealed: '讀者已經看過，改寫 withholds 或調整 Fact.reader 的揭露章',
  planned_but_not_revealed: '場景想給但事實還沒揭露，補 Fact.reader 或改場景',
  viewpoint_denies_truth: '視角否定真事實，確認是有意的誤導還是漏寫 belief',
  shown_but_viewpoint_unaware: '確認是 dramatic irony 還是漏寫視角的 belief',
  viewpoint_misled: '確認是故意的詭計還是視角不該相信',
});

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return Number.isInteger(value);
}

function textOf(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function refId(ref) {
  const text = String(ref ?? '');
  const at = text.indexOf(':');
  return at === -1 ? '' : text.slice(at + 1);
}

function readJsonFile(file, at, unresolved) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    unresolved.push({ at, reason: '不是合法 JSON', raw: error.message });
    return null;
  }
}

function readDir(dir, name, unresolved) {
  let names;
  try {
    names = fs.readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort();
  } catch {
    return [];
  }
  const documents = [];
  for (const file of names) {
    const document = readJsonFile(path.join(dir, file), `${name}/${file}`, unresolved);
    if (isObject(document)) documents.push({ document, at: `${name}/${file}` });
  }
  return documents;
}

function loadFacts(tracking, unresolved) {
  const byId = new Map();
  for (const { document, at } of readDir(path.join(tracking, 'facts'), 'facts', unresolved)) {
    const sections = isObject(document.sections) ? document.sections : {};
    const factId = typeof sections.fact_id === 'string' && sections.fact_id
      ? sections.fact_id
      : typeof document.id === 'string' ? document.id : '';
    if (!factId) {
      unresolved.push({ at: `${at}.fact_id`, reason: '缺少事實 id', raw: textOf(sections.fact_id ?? '') });
      continue;
    }
    if (byId.has(factId)) {
      unresolved.push({ at, reason: `重複事實 ${factId}`, raw: factId });
      continue;
    }
    const reader = isObject(sections.reader) ? sections.reader : {};
    byId.set(factId, {
      fact_id: factId,
      statement: typeof sections.statement === 'string' ? sections.statement : '',
      truth: ['true', 'false', 'unknown'].includes(sections.truth) ? sections.truth : 'unknown',
      reader_at: isInt(reader.reveal_chapter) ? reader.reveal_chapter : null,
      reader_state: typeof reader.reveal_state === 'string' ? reader.reveal_state : null,
    });
  }
  return byId;
}

function loadBeliefs(tracking, unresolved) {
  const beliefs = [];
  for (const { document, at } of readDir(path.join(tracking, 'knowledge'), 'knowledge', unresolved)) {
    const sections = isObject(document.sections) ? document.sections : {};
    if (typeof sections.holder_id !== 'string' || !sections.holder_id) {
      unresolved.push({ at: `${at}.holder_id`, reason: '缺少持有者', raw: textOf(sections.holder_id ?? '') });
      continue;
    }
    if (typeof sections.fact_id !== 'string' || !sections.fact_id) {
      unresolved.push({ at: `${at}.fact_id`, reason: '缺少事實 id', raw: textOf(sections.fact_id ?? '') });
      continue;
    }
    beliefs.push({
      holder_id: sections.holder_id,
      fact_id: sections.fact_id,
      belief_state: typeof sections.belief_state === 'string' ? sections.belief_state : null,
      learned_at_chapter: isObject(sections.learned_at) && isInt(sections.learned_at.chapter)
        ? sections.learned_at.chapter
        : null,
    });
  }
  return beliefs;
}

function loadScenes(outline, unresolved) {
  const scenes = [];
  for (const { document, at } of readDir(outline, 'outline', unresolved)) {
    if (document.kind !== 'sequence') continue;
    if (!Array.isArray(document.scenes)) {
      if (document.scenes !== undefined) unresolved.push({ at: `${at}.scenes`, reason: '不是陣列', raw: textOf(document.scenes) });
      continue;
    }
    document.scenes.forEach((scene, index) => {
      if (!isObject(scene)) {
        unresolved.push({ at: `${at}.scenes[${index}]`, reason: '不是物件', raw: textOf(scene) });
        return;
      }
      scenes.push({ sequence_id: document.id ?? at, scene });
    });
  }
  return scenes;
}

function readerRevealed(fact, chapter) {
  if (!fact) return false;
  if (fact.reader_at !== null) return fact.reader_at <= chapter;
  return fact.reader_state === 'revealed';
}

function beliefAt(beliefs, holder, factId, chapter) {
  return beliefs.find((belief) => belief.holder_id === holder
    && belief.fact_id === factId
    && (belief.learned_at_chapter === null || belief.learned_at_chapter <= chapter));
}

function factIdsOf(refs) {
  return (Array.isArray(refs) ? refs : []).map(refId).filter(Boolean);
}

function buildView({ state, facts, beliefs, scenes, chapter }) {
  const unresolved = [];
  const rows = [];
  for (const { sequence_id: sequenceId, scene } of scenes) {
    if (!isInt(scene.chapter) || scene.chapter !== chapter) continue;
    const viewpoint = typeof scene.viewpoint_id === 'string' ? scene.viewpoint_id : null;
    const row = {
      sequence_id: sequenceId,
      scene_id: typeof scene.id === 'string' ? scene.id : null,
      chapter,
      order: isInt(scene.order) ? scene.order : 0,
      viewpoint_id: viewpoint,
      shows: [],
      withholds: [],
      viewpoint_knows: beliefs
        .filter((belief) => belief.holder_id === viewpoint
          && AWARE.has(belief.belief_state)
          && (belief.learned_at_chapter === null || belief.learned_at_chapter <= chapter))
        .map((belief) => ({ fact_id: belief.fact_id, belief_state: belief.belief_state, learned_at_chapter: belief.learned_at_chapter })),
      gaps: [],
    };
    const describe = (factId) => {
      const fact = facts.get(factId);
      if (!fact) {
        unresolved.push({ at: `${row.scene_id ?? sequenceId}.${factId}`, reason: `指向不存在的事實 ${factId}`, raw: factId });
        return null;
      }
      return {
        fact_id: factId,
        statement: fact.statement,
        truth: fact.truth,
        reader_revealed: readerRevealed(fact, chapter),
      };
    };
    for (const factId of factIdsOf(scene.shows_fact_ids)) {
      const entry = describe(factId);
      if (!entry) continue;
      const belief = beliefAt(beliefs, viewpoint, factId, chapter);
      row.shows.push({ ...entry, viewpoint_state: belief ? belief.belief_state : null });
      if (!entry.reader_revealed) row.gaps.push({ kind: 'planned_but_not_revealed', fact_id: factId });
      if (!belief || !AWARE.has(belief.belief_state)) {
        row.gaps.push({ kind: 'shown_but_viewpoint_unaware', fact_id: factId });
      } else if (entry.truth === 'false' && ['knows', 'believes_true', 'partial'].includes(belief.belief_state)) {
        row.gaps.push({ kind: 'viewpoint_misled', fact_id: factId });
      } else if (entry.truth === 'true' && belief.belief_state === 'believes_false') {
        row.gaps.push({ kind: 'viewpoint_denies_truth', fact_id: factId });
      }
    }
    for (const factId of factIdsOf(scene.withholds_fact_ids)) {
      const entry = describe(factId);
      if (!entry) continue;
      row.withholds.push(entry);
      if (entry.reader_revealed) row.gaps.push({ kind: 'withheld_but_already_revealed', fact_id: factId });
    }
    rows.push(row);
  }
  rows.sort((left, right) => left.chapter - right.chapter
    || left.order - right.order
    || String(left.scene_id).localeCompare(String(right.scene_id)));
  const reviewItems = [];
  for (const scene of rows) {
    for (const gap of scene.gaps) {
      reviewItems.push({
        item_id: `${scene.scene_id ?? scene.sequence_id}:${gap.kind}:${gap.fact_id}`,
        kind: gap.kind,
        fact_id: gap.fact_id,
        scene_id: scene.scene_id,
        sequence_id: scene.sequence_id,
        severity: REVIEW_SEVERITY[gap.kind] ?? 'info',
        suggested_action: REVIEW_ACTIONS[gap.kind] ?? '檢視這條落差',
        item_status: 'suggested',
      });
    }
  }
  return {
    schema: SCHEMA_NAME,
    book_title: typeof state.book_title === 'string' && state.book_title ? state.book_title : '（未命名）',
    chapter,
    scenes: rows,
    review_items: reviewItems,
    unresolved: unresolved.sort((left, right) => String(left.at).localeCompare(String(right.at))),
  };
}

function formatText(view) {
  const lines = [`sequence-view ${view.book_title} 第${view.chapter}章`];
  for (const scene of view.scenes) {
    lines.push(`  ${scene.scene_id ?? '（無 id）'} 序${scene.order} 視角 ${scene.viewpoint_id ?? '未記'}`);
    for (const item of scene.shows) {
      lines.push(`    給讀者 ${item.fact_id} ${item.statement}（真相 ${item.truth}，讀者${item.reader_revealed ? '已知' : '未知'}，視角 ${item.viewpoint_state ?? '無 belief'}）`);
    }
    for (const item of scene.withholds) {
      lines.push(`    藏 ${item.fact_id} ${item.statement}（讀者${item.reader_revealed ? '已看過' : '還不知道'}）`);
    }
    for (const item of scene.viewpoint_knows) {
      lines.push(`    視角知道 ${item.fact_id} ${item.belief_state}`);
    }
    for (const gap of scene.gaps) lines.push(`    落差 ${gap.kind} ${gap.fact_id}`);
  }
  for (const item of view.unresolved) lines.push(`  未歸戶 ${item.at} ${item.reason}：${item.raw}`);
  return `${lines.join('\n')}\n`;
}

/** Item ids already decided in the proposal ledger, accepted or rejected. */
function decidedGapIds(book) {
  const decided = new Set();
  for (const status of ['accepted', 'rejected']) {
    const dir = path.join(book, '.story', 'proposals', status);
    let names;
    try {
      names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
    } catch {
      continue;
    }
    for (const name of names) {
      let record;
      try {
        record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      } catch {
        continue;
      }
      for (const item of Array.isArray(record.items) ? record.items : []) {
        if (item && typeof item.item_id === 'string' && item.item_status !== 'pending') decided.add(item.item_id);
      }
    }
  }
  return decided;
}

/** Proposal input that turns undecided scene gaps into findings for accept/reject. */
function proposalInput(view, book) {
  const decided = decidedGapIds(book);
  const items = view.review_items
    .filter((review) => !decided.has(String(review.item_id).replace(/[^A-Za-z0-9._-]/g, '-')))
    .map((review) => {
      const sequence = /(\d+)$/.exec(String(review.sequence_id ?? ''));
      return {
        item_id: String(review.item_id).replace(/[^A-Za-z0-9._-]/g, '-'),
        target: `sequence:${sequence ? sequence[1] : view.chapter}`,
        op: 'append',
        item_type: 'finding',
        after: {
          gap_id: review.item_id,
          kind: review.kind,
          fact_id: review.fact_id,
          scene_id: review.scene_id,
          severity: review.severity,
          suggested_action: review.suggested_action,
        },
      };
    });
  return { node: 'volume.sequence-plan', items };
}

function parseArgs(argv) {
  const args = { book: null, chapter: undefined, json: false, proposal: false, help: false };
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
    else if (token === '--proposal') args.proposal = true;
    else if (token === '-h' || token === '--help') args.help = true;
    else throw new Error(`無法辨識的參數：${token}`);
  }
  return args;
}

/**
 * Project one book chapter. Throws when the book or its checkpoint cannot be
 * read; the CLI turns that into exit 1, the writer prompt catches it.
 */
function projectBook(book, chapterArg) {
  const layout = layoutLib.resolveBookLayout(book);
  const statePath = path.join(layout.dirs.tracking, '_tracking-state.json');
  let state;
  try {
    state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch (error) {
    throw new Error(`讀不到 tracking state ${statePath}：${error.message}`);
  }
  if (!isObject(state)) throw new Error(`tracking state 必須是物件：${statePath}`);
  const chapter = chapterArg === undefined
    ? (isInt(state.last_committed_chapter) ? state.last_committed_chapter : null)
    : chapterArg;
  if (!isInt(chapter) || chapter < 0) {
    throw new Error('無法判斷章號；請給 --chapter 或先建立 tracking state');
  }
  const readUnresolved = [];
  const facts = loadFacts(layout.dirs.tracking, readUnresolved);
  const beliefs = loadBeliefs(layout.dirs.tracking, readUnresolved);
  const scenes = loadScenes(layout.dirs.outline, readUnresolved);
  const view = buildView({ state, facts, beliefs, scenes, chapter });
  view.unresolved = [...readUnresolved, ...view.unresolved]
    .sort((left, right) => String(left.at).localeCompare(String(right.at)));
  return view;
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`sequence-view: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node sequence_view.js --book <bookDir> [--chapter <N>] [--json]\n');
    return 0;
  }
  if (!args.book) {
    process.stderr.write('sequence-view: 缺少 --book\n');
    return 2;
  }
  let view;
  try {
    view = projectBook(args.book, args.chapter);
  } catch (error) {
    process.stderr.write(`sequence-view: ${error.message}\n`);
    return 1;
  }
  if (args.proposal) {
    const input = proposalInput(view, args.book);
    if (input.items.length) process.stdout.write(`${JSON.stringify(input, null, 2)}\n`);
    return 0;
  }
  process.stdout.write(args.json ? `${JSON.stringify(view, null, 2)}\n` : formatText(view));
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { SCHEMA_NAME, buildView, formatText, main, parseArgs, projectBook, proposalInput };
