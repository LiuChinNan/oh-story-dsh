'use strict';

/**
 * Tracking views: the machine-readable entry documents of a committed state.
 *
 * Markdown is the prose format. Tracking state is data, so it has no .md
 * views: the JSON entries are the living state, and people read them through
 * tracking_query.js field blocks. This module writes those entries and the
 * checkpoint manifest that names them.
 */

const fs = require('node:fs');
const path = require('node:path');

const { mintXTag } = require('./x-tag.js');

const { exists, atomicWriteText, writeIfChanged, trackingRoot, statePath, charactersDir, _hooks } = require('./tracking-io.js');
const { ledgerPayload, entryManifest, personalManifestRows, loadState } = require('./tracking-state.js');
const { deepClone } = require('./tracking-model.js');
const { PROMISE_STATUS, RETIRED_VIEW_FILES, TrackingError } = require('./tracking-commit-utils.js');


/** Delete the retired Markdown views; absence is fine. */
function removeRetiredViews(tracking) {
  for (const relative of RETIRED_VIEW_FILES) {
    try {
      fs.unlinkSync(path.join(tracking, relative));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
  }
  const charDir = charactersDir(tracking);
  let names = [];
  try {
    names = fs.readdirSync(charDir);
  } catch {
    return;
  }
  for (const name of names) {
    if (name.endsWith('.md')) fs.unlinkSync(path.join(charDir, name));
  }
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
      ...(event.reader_note ? { reader_note: event.reader_note } : {}),
      updated_at: { chapter: event.updated_at_chapter },
    },
  }, null, 2)}\n`;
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


/**
 * The machine-readable twin of one character: one tracking-character document
 * per character. Character knowledge is not stored here; it is the typed
 * belief edges under tracking/knowledge.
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


/** Every living-state entry document; no Markdown views. */
function renderViews(state) {
  const views = {};
  for (const [identifier, row] of Object.entries(state.foreshadow)) {
    views[`foreshadow/${mintXTag('promises.id', identifier)}.json`] = renderPromiseDocument(identifier, row, { id: mintXTag('promises.id', identifier), slug: identifier });
  }
  for (const [identifier, event] of Object.entries(state.timeline)) {
    views[`timeline/${mintXTag('timeline.id', identifier)}.json`] = renderEventDocument(event, { id: mintXTag('timeline.id', identifier), slug: identifier });
  }
  for (const [name, snapshot] of Object.entries(state.characters)) {
    views[`characters/${name}.json`] = renderSnapshotDocument(name, snapshot, state, { id: name, slug: name });
  }
  for (const [identifier, row] of Object.entries(state.factions ?? {})) {
    views[`factions/${identifier}.json`] = renderSubjectDocument('tracking-faction', identifier, row, state, { id: identifier, slug: identifier });
  }
  for (const [identifier, row] of Object.entries(state.world ?? {})) {
    views[`world/${identifier}.json`] = renderSubjectDocument('tracking-world', identifier, row, state, { id: identifier, slug: identifier });
  }
  for (const [identifier, row] of Object.entries(state.religions ?? {})) {
    views[`religions/${identifier}.json`] = renderSubjectDocument('tracking-religion', identifier, row, state, { id: identifier, slug: identifier });
  }
  return views;
}


/** Rebuild the entry files from the ledger; dry-run unless apply is true. */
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
    removeRetiredViews(tracking);
    for (const row of rows) writeIfChanged(path.join(tracking, row.path), views[row.path]);
    // The manifest must describe what is on disk after a successful sync;
    // person-state rows are carried unchanged (that lane commits on its own).
    const payload = ledgerPayload(state, entryManifest(views).concat(personalManifestRows(state.manifest)));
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


module.exports = {
  planViews,
  removeRetiredViews,
  renderEventDocument,
  renderPromiseDocument,
  renderSnapshotDocument,
  renderSubjectDocument,
  renderViews,
  syncViews,
};
