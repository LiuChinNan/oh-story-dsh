'use strict';

/**
 * TrackingQuery - the query interface over the tracking state.
 *
 * Callers ask story questions (who knows a fact at a chapter, which promises
 * are open, what a character believes) instead of grepping the entry files.
 * The file format stays private to this module: today JSON entries, and any
 * derived view can change without changing the questions.
 *
 * Records are { title, fields: [{ label, value }] }; field-block.js renders
 * them for people, and the CLI offers --json for programs.
 */

const { loadState, loadFactCatalog, loadBeliefs } = require('./tracking-state.js');
const { trackingRoot } = require('./tracking-io.js');
const { projectFaithProjection } = require('./faith-projection.js');
const { projectSpeechRegister } = require('./speech-projection.js');

class TrackingQueryError extends Error {}

/** A holder counts as aware when the belief state is anything but plain unaware. */
const AWARE = new Set(['knows', 'suspects', 'partial', 'believes_true', 'believes_false']);

function refId(value) {
  const text = String(value ?? '');
  const at = text.indexOf(':');
  return at === -1 ? text : text.slice(at + 1);
}

function editDistance(left, right) {
  const a = String(left);
  const b = String(right);
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function nearMatches(wanted, known) {
  const text = String(wanted ?? '');
  return [...known]
    .filter((id) => id !== text)
    .map((id) => ({ id, distance: editDistance(id, text) }))
    .filter((item) => item.distance <= 2)
    .sort((left, right) => left.distance - right.distance || left.id.localeCompare(right.id))
    .slice(0, 5)
    .map((item) => item.id);
}

function missing(kind, id, known) {
  const near = nearMatches(id, known);
  return new TrackingQueryError(
    `找不到 ${kind} ${id}${near.length ? `；相近的 id：${near.join('、')}` : ''}`
  );
}

/**
 * Build the query surface for one project at one chapter. The chapter defaults
 * to the last committed chapter; every time-aware answer filters on it.
 */
function createQuery(project, { chapter } = {}) {
  const state = loadState(project);
  const at = Number.isInteger(chapter) ? chapter : state.last_committed_chapter;
  if (!Number.isInteger(at) || at < 0) throw new TrackingQueryError('無法判斷章號；請給 --chapter');
  const catalog = loadFactCatalog(trackingRoot(project));
  const beliefs = loadBeliefs(trackingRoot(project));

  const statementOf = (factId) => {
    const statement = catalog.get(factId)?.statement;
    return statement !== undefined && statement !== '' ? statement : factId;
  };
  const awareEdges = (holder) => beliefs.filter((edge) => {
    if (!edge.holder_id || !AWARE.has(edge.belief_state)) return false;
    if (holder !== undefined && edge.holder_id !== holder) return false;
    return edge.learned_at_chapter === null || edge.learned_at_chapter <= at;
  });

  const events = Object.values(state.timeline ?? {})
    .filter((event) => Number.isInteger(event.first_recorded_at_chapter) && event.first_recorded_at_chapter <= at)
    .sort((left, right) => left.first_recorded_at_chapter - right.first_recorded_at_chapter
      || String(left.id).localeCompare(String(right.id)));
  const eventIds = new Set(events.map((event) => String(event.id)));

  const eventRecord = (event) => ({
    title: `event ${event.id}`,
    fields: [
      { label: '首次登記章', value: event.first_recorded_at_chapter },
      { label: '故事時間', value: event.story_time },
      { label: '客觀事實', value: event.objective_fact },
      { label: '讀者認知（投影）', value: event.reader_belief },
      { label: '讀者註記', value: event.reader_note },
      { label: '揭示狀態', value: event.reveal_status },
      { label: '揭示章', value: event.reveal_chapter },
      { label: '參與者', value: event.characters },
      { label: '揭露事實', value: (event.reveals ?? []).map((item) => item.fact_id) },
    ],
  });

  const event = (id) => {
    const found = events.find((item) => String(item.id) === String(id));
    if (!found) throw missing('event', id, eventIds);
    return eventRecord(found);
  };

  const timeline = ({ limit } = {}) => {
    const rows = Number.isInteger(limit) && limit > 0 ? events.slice(-limit) : events;
    return rows.map(eventRecord);
  };

  const promiseRows = Object.values(state.foreshadow ?? {})
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const promiseIds = new Set(promiseRows.map((row) => String(row.id)));

  const promiseRecord = (row) => ({
    title: `promise ${row.id}`,
    fields: [
      { label: '內容', value: row.summary },
      { label: '埋設章', value: row.opened_at_chapter },
      { label: '計劃回收章', value: row.planned_at_chapter },
      { label: '狀態', value: row.status },
      { label: '重要度', value: row.importance },
      { label: '最近變更章', value: row.updated_at_chapter },
    ],
  });

  const promise = (id) => {
    const found = promiseRows.find((row) => String(row.id) === String(id));
    if (!found) throw missing('promise', id, promiseIds);
    return promiseRecord(found);
  };

  /** A promise is open while it is planted; it is due when its planned chapter has arrived. */
  const openPromises = () => promiseRows
    .filter((row) => row.status === '已埋')
    .filter((row) => !Number.isInteger(row.opened_at_chapter) || row.opened_at_chapter <= at)
    .map((row) => {
      const record = promiseRecord(row);
      if (Number.isInteger(row.planned_at_chapter) && row.planned_at_chapter <= at) {
        record.fields.push({ label: '到期', value: '是' });
      }
      return record;
    });

  const character = (id) => {
    const key = String(id);
    const snapshot = state.characters?.[key];
    const known = awareEdges(`character:${key}`);
    if (!snapshot && known.length === 0) throw missing('character', key, Object.keys(state.characters ?? {}));
    return {
      title: `character ${key}`,
      fields: [
        { label: '身份', value: snapshot?.identity },
        { label: '位置', value: snapshot?.location },
        { label: '目標', value: snapshot?.goal },
        { label: '身心狀態', value: snapshot?.state },
        { label: '能力與資源', value: snapshot?.abilities_resources },
        { label: '關鍵關係', value: snapshot?.relationships },
        { label: '未結事項', value: snapshot?.open_threads },
        { label: '已知（截至本章）', value: known.map((edge) => statementOf(edge.fact_id)) },
      ],
    };
  };

  const characters = () => Object.keys(state.characters ?? {}).sort().map(character);

  const religionRecord = (identifier, sections) => ({
    title: `religion ${identifier}`,
    fields: [
      { label: '信仰清單', value: sections.faiths ?? [] },
      { label: '信仰序對立場', value: sections.stance ?? {} },
      { label: '改宗地點', value: sections.converted_place_ids ?? [] },
      { label: '教職持有', value: sections.offices ?? {} },
      { label: '逐出教門', value: sections.excommunications ?? [] },
    ],
  });

  const religion = (id) => {
    const key = String(id);
    const sections = state.religions?.[key];
    if (!sections) throw missing('religion', key, Object.keys(state.religions ?? {}));
    return religionRecord(key, sections);
  };

  const religions = () => Object.keys(state.religions ?? {}).sort().map((key) => religionRecord(key, state.religions[key]));

  const context = () => {
    const position = state.context?.position ?? {};
    return {
      title: 'context',
      fields: [
        { label: '章', value: at },
        { label: '狀態修訂', value: state.state_revision },
        { label: '卷', value: position.volume },
        { label: '卷起章', value: position.volume_start_chapter },
        { label: '故事時間', value: position.story_time },
        { label: '場景', value: position.scene },
        { label: '活躍角色', value: state.context?.active_character_names },
        { label: '長期約束', value: state.context?.long_term_constraints },
        { label: '近三章速記', value: (state.context?.recent_chapters ?? []).map((item) => `第${item.chapter}章｜${item.summary}`) },
        { label: '下一章承諾', value: state.context?.next_chapter_commitments },
        { label: '連貫性風險', value: state.context?.continuity_risks },
        { label: '信仰與立場', value: projectFaithProjection(project, state) },
        { label: '語體與格差', value: projectSpeechRegister(project, state) },
      ],
    };
  };

  const whoKnows = (factId) => {
    const target = refId(factId);
    const known = catalog.has(target) || beliefs.some((edge) => edge.fact_id === target);
    if (!known) throw missing('fact', target, new Set([...catalog.keys(), ...beliefs.map((edge) => edge.fact_id)]));
    const reader = catalog.get(target)?.reader ?? null;
    const readerKnown = reader?.reveal_state === 'revealed'
      && (!Number.isInteger(reader.reveal_chapter) || reader.reveal_chapter <= at);
    return awareEdges()
      .filter((edge) => edge.fact_id === target)
      .sort((left, right) => String(left.holder_id).localeCompare(String(right.holder_id)))
      .map((edge) => ({
        title: `${target}：${edge.holder_id}`,
        fields: [
          { label: '事實', value: statementOf(target) },
          { label: '認知程度', value: edge.belief_state },
          { label: '來源', value: edge.learned_from },
          { label: '學到章', value: edge.learned_at_chapter },
          { label: '確信', value: edge.confidence },
          { label: '讀者已知', value: readerKnown ? '是' : '否' },
        ],
      }));
  };

  /** Reader state for one fact, filtered to the queried chapter. */
  const readerKnownAt = (fact) => {
    const reader = fact?.reader ?? null;
    if (reader?.reveal_state !== 'revealed') return false;
    return !Number.isInteger(reader.reveal_chapter) || reader.reveal_chapter <= at;
  };

  /** Aware edges grouped by fact, computed once per query. */
  let awareByFact = null;
  const edgesFor = (factId) => {
    if (awareByFact === null) {
      awareByFact = new Map();
      for (const edge of awareEdges()) {
        if (!awareByFact.has(edge.fact_id)) awareByFact.set(edge.fact_id, []);
        awareByFact.get(edge.fact_id).push(edge);
      }
    }
    return awareByFact.get(factId) ?? [];
  };

  /**
   * Every secret fact with who is aware of it. The secret flag and the holders
   * already live in the ledger, so this is a projection: no stored pointer from
   * a character to a fact.
   */
  const secrets = () => [...catalog.entries()]
    .filter(([, fact]) => fact.secret === true)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([factId, fact]) => ({
      title: `secret ${factId}`,
      fields: [
        { label: '事實', value: statementOf(factId) },
        { label: '關於', value: fact.subject_id },
        { label: '讀者已知', value: readerKnownAt(fact) ? '是' : '否' },
        { label: '讀者揭示章', value: Number.isInteger(fact.reader?.reveal_chapter) ? fact.reader.reveal_chapter : null },
        { label: '知情者', value: edgesFor(factId)
          .map((edge) => `${edge.holder_id}（${edge.belief_state}）`)
          .sort() },
      ],
    }));

  /**
   * One character's secrets: the secret facts they are aware of, plus the
   * secret facts that are about them. The answer to "what does this character
   * hide" is derived, never stored on the character document.
   */
  const characterSecrets = (id) => {
    const holder = String(id).startsWith('character:') ? String(id) : `character:${id}`;
    const known = awareEdges(holder);
    const edgeByFact = new Map(known.map((edge) => [edge.fact_id, edge]));
    const exists = state.characters?.[refId(holder)] !== undefined
      || beliefs.some((edge) => edge.holder_id === holder)
      || [...catalog.values()].some((fact) => fact.subject_id === holder);
    if (!exists) throw missing('character', refId(holder), new Set(Object.keys(state.characters ?? {})));
    return [...catalog.entries()]
      .filter(([factId, fact]) => fact.secret === true && (edgeByFact.has(factId) || fact.subject_id === holder))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([factId, fact]) => {
        const edge = edgeByFact.get(factId);
        const subject = fact.subject_id === holder;
        return {
          title: `secret ${factId}`,
          fields: [
            { label: '角色', value: holder },
            { label: '關係', value: edge && subject ? '持有者與主體' : edge ? '持有者' : '主體' },
            { label: '事實', value: statementOf(factId) },
            { label: '認知程度', value: edge?.belief_state },
            { label: '學到章', value: edge?.learned_at_chapter },
            { label: '讀者已知', value: readerKnownAt(fact) ? '是' : '否' },
            { label: '其他知情者', value: edgesFor(factId)
              .filter((other) => other.holder_id !== holder)
              .map((other) => other.holder_id)
              .sort() },
          ],
        };
      });
  };

  const query = (kind, { id } = {}) => {
    if (kind === 'secrets') return secrets();
    if (kind === 'character-secrets') return characterSecrets(id);
    if (kind === 'event') return [event(id)];
    if (kind === 'timeline') return timeline();
    if (kind === 'promise' || kind === 'foreshadow') return [promise(id)];
    if (kind === 'open-promises' || kind === 'open-foreshadows') return openPromises();
    if (kind === 'character') return [character(id)];
    if (kind === 'characters') return characters();
    if (kind === 'tracking-religion' || kind === 'religion') return [religion(id)];
    if (kind === 'tracking-religions' || kind === 'religions') return religions();
    if (kind === 'context') return [context()];
    throw new TrackingQueryError(`不支援的 kind：${kind}`);
  };

  return {
    chapter: at,
    state,
    event,
    timeline,
    promise,
    foreshadow: promise,
    openPromises,
    openForeshadows: openPromises,
    character,
    characters,
    religion,
    religions,
    context,
    whoKnows,
    secrets,
    characterSecrets,
    query,
  };
}

module.exports = { AWARE, TrackingQueryError, createQuery, refId };
