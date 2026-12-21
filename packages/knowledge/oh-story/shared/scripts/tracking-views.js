'use strict';

/**
 * Tracking views: the deterministic Markdown projection of a committed state
 * (context, snapshot, foreshadow, timeline and per-subject documents).
 */

const fs = require('node:fs');
const path = require('node:path');

const { mintXTag } = require('./x-tag.js');

const { requireCondition, byteSize, charLen, exists, atomicWriteText, writeIfChanged, trackingRoot, statePath, _hooks } = require('./tracking-io.js');
const { ledgerPayload, entryManifest, loadState } = require('./tracking-state.js');
const { deepClone } = require('./tracking-model.js');
const { VIEW_HARD_CAP_BYTES, SNAPSHOT_MAX_BYTES, CONTEXT_HEADINGS, FORESHADOW_IMPORTANCE, PROMISE_STATUS, TrackingError } = require('./tracking-commit-utils.js');


function activeForeshadowLines(rows) {
  const importance = Object.fromEntries(FORESHADOW_IMPORTANCE.map((v, i) => [v, i]));
  const candidates = Object.values(rows).filter((row) => row.status === '已埋');
  candidates.sort((a, b) => {
    const imp = importance[a.importance] - importance[b.importance];
    if (imp !== 0) return imp;
    const pa = a.planned_at_chapter || 1e12;
    const pb = b.planned_at_chapter || 1e12;
    if (pa !== pb) return pa - pb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return candidates.slice(0, 8).map((row) => {
    const planned = row.planned_at_chapter ? `第${row.planned_at_chapter}章` : '回收章未定';
    return `${row.id}｜${row.summary}｜埋第${row.opened_at_chapter}章｜${planned}｜${row.importance}`;
  });
}


/** Rows for views that are missing or differ on disk; never writes. */
function planViews(tracking, views) {
  const rows = [];
  for (const relative of Object.keys(views).sort()) {
    const file = path.join(tracking, relative);
    let action = 'create';
    try {
      action = fs.readFileSync(file, 'utf8') === views[relative] ? 'unchanged' : 'update';
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    if (action !== 'unchanged') rows.push({ path: relative, action });
  }
  return rows;
}


function renderContext(state) {
  const context = state.context;
  const position = context.position;
  const currentChapter = state.last_committed_chapter === 0 ? '尚未开篇' : `第${state.last_committed_chapter}章`;
  const characterLines = context.active_character_names.map(
    (name) =>
      `${name}｜${state.characters[name].identity}｜${state.characters[name].state}｜目标：${state.characters[name].goal}`
  );
  const sections = [
    [
      '## 当前位置',
      [
        `当前章：${currentChapter}`,
        `卷：${position.volume}（始于第${position.volume_start_chapter}章）`,
        `故事时间：${position.story_time}`,
        `场景：${position.scene}`,
      ],
    ],
    ['## 长期约束', context.long_term_constraints],
    ['## 核心角色状态', characterLines],
    ['## 活跃伏笔', activeForeshadowLines(state.foreshadow)],
    ['## 近三章速记', context.recent_chapters.map((item) => `第${item.chapter}章｜${item.summary}`)],
    ['## 下一章承诺', context.next_chapter_commitments],
    ['## 连贯性风险', context.continuity_risks],
  ];
  const lines = [
    `# 写作连续性上下文 — ${state.book_title}`,
    '',
    `> 状态修订：${state.state_revision}。截至当前章的续写状态卡，只放下一章真正需要的连续性状态。`,
    '',
  ];
  for (const [heading, values] of sections) {
    lines.push(heading);
    for (const val of values.length ? values : ['无']) {
      lines.push(`- ${val}`);
    }
    lines.push('');
  }
  const payload = `${lines.join('\n').replace(/\s+$/, '')}\n`;
  const headings = payload.split('\n').filter((line) => line.startsWith('## '));
  const headingsMatch =
    headings.length === CONTEXT_HEADINGS.length && headings.every((h, idx) => h === CONTEXT_HEADINGS[idx]);
  requireCondition(headingsMatch, 'generated context headings do not match the seven-section schema');
  const contextSize = byteSize(payload);
  requireCondition(
    contextSize <= VIEW_HARD_CAP_BYTES,
    `hot context (${contextSize} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes`
  );
  return payload;
}


/** The JSON twin of one timeline event: its exact ledger values plus an address. */
function renderEventDocument(event, identity) {
  if (!identity || typeof identity.id !== 'string' || typeof identity.slug !== 'string') {
    throw new Error('renderEventDocument requires the event identity { id, slug }');
  }
  return `${JSON.stringify({
    schema_version: 1,
    kind: 'tracking-event',
    id: identity.id,
    slug: identity.slug,
    origin: 'tracking-commit',
    sections: {
      at: { chapter: event.first_recorded_at_chapter, story_time: event.story_time },
      participants: (event.characters || []).map((name) => `character:${name}`),
      fact: event.objective_fact,
      ...((event.reveals || []).length === 0 ? {} : {
        reveals: (event.reveals || []).map((item) => ({
          fact_id: String(item.fact_id).includes(':') ? item.fact_id : `fact:${item.fact_id}`,
          ...(item.audience ? { audience: item.audience } : {}),
          ...(item.holder_id ? { holder_id: item.holder_id } : {}),
          ...(item.method ? { method: item.method } : {}),
        })),
      }),
      ...(event.reader_belief ? { reader_note: event.reader_belief } : {}),
      updated_at: { chapter: event.updated_at_chapter },
    },
  }, null, 2)}\n`;
}


function renderForeshadow(rows, revision) {
  const lines = [
    '# 伏笔当前状态',
    '',
    `> 状态修订：${revision}。每个 ID 只保留一行当前状态；历史变化见 \`逐章记录/\`。`,
    '',
    '| ID | 内容 | 埋设章 | 计划回收章 | 状态 | 重要度 | 最近变更章 |',
    '|---|---|---:|---:|---|---|---:|',
  ];
  for (const identifier of Object.keys(rows).sort()) {
    const row = rows[identifier];
    const planned = row.planned_at_chapter ? `第${row.planned_at_chapter}章` : '—';
    lines.push(
      `| ${identifier} | ${row.summary} | 第${row.opened_at_chapter}章 | ${planned} | ` +
        `${row.status} | ${row.importance} | 第${row.updated_at_chapter}章 |`
    );
  }
  const payload = `${lines.join('\n')}\n`;
  const size = byteSize(payload);
  requireCondition(
    size <= VIEW_HARD_CAP_BYTES,
    `foreshadow view (${size} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes`
  );
  return payload;
}


/** The JSON twin of one foreshadow row: its exact ledger values plus an address. */
function renderPromiseDocument(identifier, row, identity = null) {
  return `${JSON.stringify({
    schema_version: 1,
    kind: 'tracking-promise',
    id: identity?.id ?? identifier,
    ...(identity === null ? {} : { slug: identity.slug }),
    origin: 'tracking-commit',
    sections: {
      summary: row.summary,
      opened_at: { chapter: row.opened_at_chapter },
      due: row.planned_at_chapter === null || row.planned_at_chapter === undefined
        ? null
        : { chapter: row.planned_at_chapter },
      status: PROMISE_STATUS[row.status] ?? 'planted',
      ledger_status: row.status,
      importance: row.importance,
      updated_at: { chapter: row.updated_at_chapter },
    },
  }, null, 2)}\n`;
}


function renderSnapshot(name, snapshot, throughChapter, revision) {
  const section = (title, values) => [
    `## ${title}`,
    ...(values.length ? values : ['无']).map((item) => `- ${item}`),
    '',
  ];
  const lines = [
    `# ${name}｜当前状态`,
    '',
    `- 状态修订：${revision}`,
    `- 截至章节：第${throughChapter}章`,
    `- 身份：${snapshot.identity}`,
    `- 位置：${snapshot.location}`,
    `- 当前目标：${snapshot.goal}`,
    `- 身心状态：${snapshot.state}`,
    '',
    ...section('能力与资源', snapshot.abilities_resources),
    ...section('关键关系', snapshot.relationships),
    ...section('已知信息', snapshot.beliefs),
    ...section('未结事项', snapshot.open_threads),
  ];
  const payload = `${lines.join('\n').replace(/\s+$/, '')}\n`;
  const size = byteSize(payload);
  if (size > SNAPSHOT_MAX_BYTES) {
    const chars = charLen(payload);
    const allowed = Math.max(1, Math.floor((SNAPSHOT_MAX_BYTES * chars) / size));
    const counts = [
      ['能力与资源', snapshot.abilities_resources],
      ['关键关系', snapshot.relationships],
      ['已知信息', snapshot.beliefs],
      ['未结事项', snapshot.open_threads],
    ]
      .map(([title, values]) => `${title} ${values.length} 项`)
      .join('、');
    throw new TrackingError(
      `character snapshot ${name} (${size} bytes) exceeds hard cap of ${SNAPSHOT_MAX_BYTES} bytes` +
        `（现 ${chars} 字，上限约 ${allowed} 字，至少精简 ${chars - allowed} 字；` +
        `当前：${counts}。逐章经过已留在 逐章记录/，快照只保留截至当前章仍有效的状态与条目）`
    );
  }
  return payload;
}


/**
 * The machine-readable twin of the character Markdown view: one
 * tracking-character document per character, the shape the entry-file
 * migration consumes. Sections mirror the rendered view exactly.
 */
function renderSnapshotDocument(name, snapshot, state, identity = null) {
  const header = { title: `${name}｜当前状态` };
  if (Number.isInteger(state.state_revision) && state.state_revision >= 0) header.state_revision = state.state_revision;
  if (Number.isInteger(state.last_committed_chapter) && state.last_committed_chapter >= 1) {
    header.through_chapter = state.last_committed_chapter;
  }
  return `${JSON.stringify({
    schema_version: 1,
    kind: 'tracking-character',
    id: identity?.id ?? name,
    ...(identity === null ? {} : { slug: identity.slug }),
    origin: 'tracking-commit',
    sections: {
      identity: snapshot.identity,
      location: snapshot.location,
      goal: snapshot.goal,
      state: snapshot.state,
      abilities_resources: snapshot.abilities_resources,
      relationships: snapshot.relationships,
      beliefs: snapshot.beliefs,
      open_threads: snapshot.open_threads,
      header,
    },
  }, null, 2)}\n`;
}


/**
 * 派系／世界條目的 JSON 視圖：與 renderSnapshotDocument 同一信封
 * （schema_version 1、id、origin、sections 加 header），段落就是狀態列本身。
 */
function renderSubjectDocument(kind, identifier, row, state, identity = null) {
  const header = { title: `${identifier}｜当前状态` };
  if (Number.isInteger(state.state_revision) && state.state_revision >= 0) header.state_revision = state.state_revision;
  if (Number.isInteger(state.last_committed_chapter) && state.last_committed_chapter >= 1) {
    header.through_chapter = state.last_committed_chapter;
  }
  const sections = { ...deepClone(row), header };
  return `${JSON.stringify({
    schema_version: 1,
    kind,
    id: identity?.id ?? identifier,
    ...(identity === null ? {} : { slug: identity.slug }),
    origin: 'tracking-commit',
    sections,
  }, null, 2)}\n`;
}


function renderTimelineViews(events, revision) {
  const authorLines = [
    '# 作者真相时间线',
    '',
    `> 状态修订：${revision}。客观事实与读者认知的权威对照；未来揭示计划仍留在大纲。`,
    '',
    '| ID | 首次登记章 | 故事时间 | 客观事实 | 读者当前认知 | 揭示状态 | 实际揭示章 |',
    '|---|---:|---|---|---|---|---:|',
  ];
  const readerLines = [
    '# 读者已知时间线',
    '',
    `> 状态修订：${revision}。只呈现读者截至当前章节已经知道或相信的内容，不泄露作者侧客观真相。`,
    '',
    '| ID | 读者当前认知 | 认知截至章 |',
    '|---|---|---:|',
  ];
  for (const identifier of Object.keys(events).sort()) {
    const event = events[identifier];
    const reveal = event.reveal_chapter ? `第${event.reveal_chapter}章` : '—';
    const characters = (event.characters || []).join('、');
    const objective = event.objective_fact + (characters ? `（涉及：${characters}）` : '');
    authorLines.push(
      `| ${identifier} | 第${event.first_recorded_at_chapter}章 | ${event.story_time} | ${objective} | ` +
        `${event.reader_belief} | ${event.reveal_status} | ${reveal} |`
    );
    readerLines.push(`| ${identifier} | ${event.reader_belief} | 第${event.updated_at_chapter}章 |`);
  }
  const author = `${authorLines.join('\n')}\n`;
  const reader = `${readerLines.join('\n')}\n`;
  requireCondition(
    byteSize(author) <= VIEW_HARD_CAP_BYTES,
    `author timeline view (${byteSize(author)} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes`
  );
  requireCondition(
    byteSize(reader) <= VIEW_HARD_CAP_BYTES,
    `reader timeline view (${byteSize(reader)} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes`
  );
  return { author, reader };
}


function renderViews(state) {
  const revision = state.state_revision;
  const views = {
    'context.md': renderContext(state),
    'foreshadow.md': renderForeshadow(state.foreshadow, revision),
  };
  const { author, reader } = renderTimelineViews(state.timeline, revision);
  views['timeline/author-truth.md'] = author;
  views['timeline/reader-known.md'] = reader;
  for (const [identifier, row] of Object.entries(state.foreshadow)) {
    views[`foreshadow/${mintXTag('promises.id', identifier)}.json`] = renderPromiseDocument(identifier, row, { id: mintXTag('promises.id', identifier), slug: identifier });
  }
  for (const [identifier, event] of Object.entries(state.timeline)) {
    views[`timeline/${mintXTag('timeline.id', identifier)}.json`] = renderEventDocument(event, { id: mintXTag('timeline.id', identifier), slug: identifier });
  }
  for (const [name, snapshot] of Object.entries(state.characters)) {
    views[`characters/${name}.md`] = renderSnapshot(name, snapshot, state.last_committed_chapter, revision);
    views[`characters/${name}.json`] = renderSnapshotDocument(name, snapshot, state, { id: name, slug: name });
  }
  for (const [identifier, row] of Object.entries(state.factions ?? {})) {
    views[`factions/${identifier}.json`] = renderSubjectDocument('tracking-faction', identifier, row, state, { id: identifier, slug: identifier });
  }
  for (const [identifier, row] of Object.entries(state.world ?? {})) {
    views[`world/${identifier}.json`] = renderSubjectDocument('tracking-world', identifier, row, state, { id: identifier, slug: identifier });
  }
  return views;
}


/** Rebuild derived views from the ledger; dry-run unless apply is true. */
function syncViews(project, { apply = false, timeline = null } = {}) {
  const tracking = trackingRoot(project);
  const state = loadState(project, { allowLegacy: true });
  if (timeline !== null) {
    for (const [slug, row] of Object.entries(timeline)) {
      if (Object.prototype.hasOwnProperty.call(state.timeline, slug)) {
        throw new TrackingError(`timeline entry ${slug} 已存在；匯入不覆蓋`);
      }
      state.timeline[slug] = row;
    }
  }
  const views = renderViews(state);
  const rows = planViews(tracking, views);
  if (apply) {
    for (const row of rows) writeIfChanged(path.join(tracking, row.path), views[row.path]);
    // The manifest must describe what is on disk after a successful sync.
    const payload = ledgerPayload(state, entryManifest(views));
    const current = exists(statePath(project)) ? fs.readFileSync(statePath(project), 'utf8') : null;
    if (current !== payload) _hooks.atomicWriteText(statePath(project), payload);
  }
  return {
    apply,
    last_committed_chapter: state.last_committed_chapter,
    state_revision: state.state_revision,
    changed: rows.length,
    rows,
  };
}

module.exports = { activeForeshadowLines, planViews, renderContext, renderEventDocument, renderForeshadow, renderPromiseDocument, renderSnapshot, renderSnapshotDocument, renderSubjectDocument, renderTimelineViews, renderViews, syncViews };
