'use strict';

/** X rules: cross-file consistency and leftover Novel Studio names. */

const fs = require('node:fs');
const path = require('node:path');

const { isDir, isPlainObject, outlineNumbers, parseVolumeRange, readJson, readText, rel } = require('./book-lint-utils.js');
const { NOVEL_STUDIO_NAMES } = require('./book-lint-rules-n.js');

const SPEECH_GATE_RULE = 'X007';
const RELATION_FILE = 'settings/relationships.json';
const TITLE_REGISTERS = new Set(['keigo', 'plain']);


function checkCrossFile(root, layout, state, chapters, findings) {
  const outlineDir = layout.dirs.outline;
  const outlineEntries = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      const numbers = outlineNumbers(name);
      if (numbers) outlineEntries.push({ name, ...numbers });
    }
  }

  const volumeRanges = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      if (!/^volume-\d+\.md$/.test(name)) continue;
      const range = parseVolumeRange(readText(path.join(outlineDir, name)));
      if (range) volumeRanges.push({ name, ...range });
    }
  }

  // X005 volume ranges overlap
  for (let i = 0; i < volumeRanges.length; i += 1) {
    for (let j = i + 1; j < volumeRanges.length; j += 1) {
      const a = volumeRanges[i];
      const b = volumeRanges[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X005', 'error', rel(root, path.join(outlineDir, b.name)), `卷綱章節範圍與 ${a.name} 重疊`);
      }
    }
  }

  // X006 chapter outline ranges overlap
  for (let i = 0; i < outlineEntries.length; i += 1) {
    for (let j = i + 1; j < outlineEntries.length; j += 1) {
      const a = outlineEntries[i];
      const b = outlineEntries[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X006', 'error', rel(root, path.join(outlineDir, b.name)), `章綱區間與 ${a.name} 重疊`);
      }
    }
  }

  // X001 chapter outline not covered by any parsed volume range
  if (volumeRanges.length) {
    for (const entry of outlineEntries) {
      const covered = volumeRanges.some((range) => entry.first >= range.first && entry.last <= range.last);
      if (!covered) {
        findings.add('X001', 'warning', rel(root, path.join(outlineDir, entry.name)), '章綱章號沒有卷綱涵蓋');
      }
    }
  }

  const chapterNumbers = new Set(chapters.map((item) => item.chapter).filter((n) => n !== null));
  const outlineCovered = new Set();
  for (const entry of outlineEntries) {
    for (let chapter = entry.first; chapter <= entry.last; chapter += 1) outlineCovered.add(chapter);
  }

  // X002 prose chapter has no chapter outline
  for (const chapter of [...chapterNumbers].sort((a, b) => a - b)) {
    if (outlineEntries.length && !outlineCovered.has(chapter)) {
      findings.add('X002', 'warning', rel(root, layout.dirs.chapters), `正文第${chapter}章沒有章綱`);
    }
  }

  // X003 record has no prose chapter
  const recordsDir = layout.dir('tracking.records');
  if (recordsDir && isDir(recordsDir)) {
    for (const name of fs.readdirSync(recordsDir).sort()) {
      const match = /^(?:ch-(\d+)|第(\d+)章)\.md$/.exec(name);
      if (!match) continue;
      const chapter = Number(match[1] || match[2]);
      if (!chapterNumbers.has(chapter)) {
        findings.add('X003', 'warning', rel(root, path.join(recordsDir, name)), `逐章記錄第${chapter}章沒有對應正文`);
      }
    }
  }

  // X004 last_committed_chapter exceeds the highest prose chapter
  if (state && Number.isInteger(state.last_committed_chapter) && chapterNumbers.size) {
    const highest = Math.max(...chapterNumbers);
    if (state.last_committed_chapter > highest) {
      findings.add('X004', 'error', rel(root, layout.dirs.tracking), `last_committed_chapter=${state.last_committed_chapter} 大於正文最大章號 ${highest}`);
    }
  }
}


function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}


function splitRef(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const index = trimmed.indexOf(':');
  if (index > 0) return { kind: trimmed.slice(0, index), id: trimmed.slice(index + 1) };
  return { kind: null, id: trimmed };
}


function indexByIdentity(docs, keysOf) {
  const map = new Map();
  for (const doc of Array.isArray(docs) ? docs : []) {
    if (!isPlainObject(doc)) continue;
    for (const key of keysOf(doc)) {
      if (!map.has(key)) map.set(key, doc);
    }
  }
  return map;
}


function characterKeys(doc) {
  const identity = doc?.sections?.identity;
  const keys = [];
  for (const value of [doc.id, doc.slug, doc.name, identity?.slug, identity?.name]) {
    if (nonEmptyString(value)) keys.push(value.trim());
  }
  if (nonEmptyString(doc.file)) keys.push(doc.file.replace(/\.json$/i, ''));
  return keys;
}


function cultureKeys(doc) {
  const identity = doc?.sections?.identity;
  const keys = [];
  for (const value of [doc.id, doc.slug, doc.name, identity?.slug, identity?.name]) {
    if (nonEmptyString(value)) keys.push(value.trim());
  }
  if (nonEmptyString(doc.file)) keys.push(doc.file.replace(/\.json$/i, ''));
  return keys;
}


function declaredDictions(culture) {
  const raw = Array.isArray(culture?.dictions)
    ? culture.dictions
    : Array.isArray(culture?.sections?.dictions)
      ? culture.sections.dictions
      : [];
  return raw.filter((entry) => {
    if (typeof entry === 'string') return entry.trim().length > 0;
    if (isPlainObject(entry)) return Object.keys(entry).length > 0;
    return false;
  });
}


function resolveEndpoint(ref, characters, cultures) {
  const raw = typeof ref === 'string'
    ? ref
    : isPlainObject(ref) && nonEmptyString(ref.id)
      ? String(ref.id)
      : '';
  const fallback = { name: raw || '（未知）', hasDictions: false, character: null };
  const parsed = splitRef(raw);
  if (!parsed || (parsed.kind !== null && parsed.kind !== 'character')) return fallback;
  const character = characters.get(parsed.id);
  if (!character) return fallback;
  const identity = isPlainObject(character.sections) ? character.sections.identity : undefined;
  const name = nonEmptyString(identity?.name)
    ? identity.name
    : nonEmptyString(character.id) ? character.id : fallback.name;
  const cultureRef = identity?.culture;
  if (!nonEmptyString(cultureRef)) return { name, hasDictions: false, character };
  const parsedCulture = splitRef(cultureRef);
  if (!parsedCulture || (parsedCulture.kind !== null && parsedCulture.kind !== 'culture')) {
    return { name, hasDictions: false, character };
  }
  const culture = cultures.get(parsedCulture.id);
  return { name, hasDictions: Boolean(culture) && declaredDictions(culture).length > 0, character };
}


function titleKeys(doc) {
  const body = isPlainObject(doc?.sections?.title) ? doc.sections.title : doc;
  const keys = [];
  for (const value of [doc?.id, body?.id, doc?.slug, body?.slug]) {
    if (nonEmptyString(value)) keys.push(value.trim());
  }
  if (nonEmptyString(doc?.file)) keys.push(doc.file.replace(/\.json$/i, ''));
  return keys;
}


function titleBody(doc) {
  return isPlainObject(doc?.sections?.title) ? doc.sections.title : doc;
}


function officeEntries(docs) {
  const entries = [];
  for (const doc of Array.isArray(docs) ? docs : []) {
    if (!isPlainObject(doc)) continue;
    const offices = isPlainObject(doc.sections?.offices) ? doc.sections.offices
      : isPlainObject(doc.offices) ? doc.offices : null;
    if (!offices) continue;
    for (const [titleRef, holderRef] of Object.entries(offices)) {
      if (nonEmptyString(titleRef) && nonEmptyString(holderRef)) {
        entries.push([titleRef.trim(), holderRef.trim()]);
      }
    }
  }
  return entries;
}


function heldTitleIds(character, offices) {
  const ids = [];
  const raw = Array.isArray(character?.sections?.title_ids)
    ? character.sections.title_ids
    : Array.isArray(character?.title_ids) ? character.title_ids : [];
  for (const item of raw) if (nonEmptyString(item)) ids.push(item.trim());
  const keys = new Set(character ? characterKeys(character) : []);
  for (const [titleRef, holderRef] of offices) {
    const parsedHolder = splitRef(holderRef);
    const holderId = parsedHolder && parsedHolder.kind === 'character' ? parsedHolder.id : holderRef;
    if (keys.has(holderRef) || keys.has(holderId)) ids.push(titleRef);
  }
  return [...new Set(ids)];
}


function resolveTitleDefault(endpoint, titles, offices) {
  const ids = heldTitleIds(endpoint.character, offices);
  const resolved = [];
  let unresolved = null;
  for (const id of ids) {
    const parsed = splitRef(id);
    const titleRef = parsed && parsed.kind === 'title' ? parsed.id : id;
    const doc = titles.get(titleRef);
    const body = doc ? titleBody(doc) : null;
    if (!isPlainObject(body) || !Number.isInteger(body.tier) || !TITLE_REGISTERS.has(body.default_register)) {
      if (unresolved === null) unresolved = id;
      continue;
    }
    resolved.push({
      id,
      tier: body.tier,
      default_register: body.default_register,
      permits_endearment: body.permits_endearment === true,
    });
  }
  resolved.sort((a, b) => b.tier - a.tier);
  return { best: resolved[0] ?? null, unresolved };
}


/**
 * X007 speech gate: when either endpoint of a relation edge belongs to a culture
 * that declares dictions, the edge must resolve a speech profile from one of
 * three mutually ordered sources: a non-empty per-character `speech` profile,
 * a non-empty `speech_exempt` reason, or a resolvable title default from an
 * x-tag title held by either endpoint (`sections.title_ids` or religious
 * `offices`). The first two are mutually exclusive; `speech` overrides the
 * title default. `docs` = { characters, cultures, dictions, titles, religions,
 * relations }; relations are relation-map documents whose `sections.edges`
 * hold the edge list.
 */
function checkSpeechGate(docs, findings) {
  const characters = indexByIdentity(docs?.characters, characterKeys);
  const cultures = indexByIdentity(docs?.cultures, cultureKeys);
  const titles = indexByIdentity(docs?.titles, titleKeys);
  const offices = officeEntries(docs?.religions);
  const relations = Array.isArray(docs?.relations) ? docs.relations : [];
  for (const relation of relations) {
    if (!isPlainObject(relation)) continue;
    const edges = Array.isArray(relation.sections?.edges)
      ? relation.sections.edges
      : Array.isArray(relation.edges) ? relation.edges : null;
    if (!edges) continue;
    const pathLabel = nonEmptyString(relation.path) ? relation.path : RELATION_FILE;
    edges.forEach((edge, position) => {
      if (!isPlainObject(edge)) return;
      const edgeId = nonEmptyString(edge.id) ? edge.id : `#${position + 1}`;
      const from = resolveEndpoint(edge.from, characters, cultures);
      const to = resolveEndpoint(edge.to, characters, cultures);
      const label = `edge ${edgeId}（${from.name} → ${to.name}）`;
      const requiresSpeech = from.hasDictions || to.hasDictions;
      const hasSpeech = Object.prototype.hasOwnProperty.call(edge, 'speech') && edge.speech !== undefined;
      const hasExempt = Object.prototype.hasOwnProperty.call(edge, 'speech_exempt') && edge.speech_exempt !== undefined;
      const add = (message, extra) => findings.add(SPEECH_GATE_RULE, 'error', pathLabel, `${label}${message}`, {
        edge_id: edgeId,
        from: from.name,
        to: to.name,
        ...extra,
      });

      if (hasSpeech && hasExempt) {
        add(' 的 speech 與 speech_exempt 不可並存', { conflict: ['speech', 'speech_exempt'] });
        return;
      }
      if (hasSpeech) {
        if (!isPlainObject(edge.speech)) {
          add(' 的 speech 必須是物件', { field: 'speech' });
          return;
        }
        const voiceOk = [edge.speech.from_voice, edge.speech.to_voice]
          .some((voice) => isPlainObject(voice) && Object.keys(voice).length > 0);
        if (!voiceOk) add(' 的 speech 缺 from_voice 或 to_voice 非空物件', { field: 'speech' });
        if (Object.prototype.hasOwnProperty.call(edge.speech, 'turn') && edge.speech.turn !== undefined) {
          const turn = edge.speech.turn;
          if (!isPlainObject(turn)) {
            add(' 的 speech.turn 必須是物件', { field: 'speech.turn' });
          } else {
            if (!Number.isInteger(turn.at_chapter) || turn.at_chapter < 1) {
              add(' 的 speech.turn.at_chapter 必須是 ≥1 整數', { field: 'speech.turn.at_chapter' });
            }
            if (!nonEmptyString(turn.how)) add(' 的 speech.turn 缺 how', { field: 'speech.turn.how' });
          }
        }
        return;
      }
      if (hasExempt) {
        if (!nonEmptyString(edge.speech_exempt)) {
          add(' 的 speech_exempt 必須是非空字串理由', { field: 'speech_exempt' });
        }
        return;
      }
      if (requiresSpeech) {
        const fromTitle = resolveTitleDefault(from, titles, offices);
        const toTitle = resolveTitleDefault(to, titles, offices);
        const unresolved = fromTitle.unresolved ?? toTitle.unresolved;
        if (unresolved !== null) {
          add(` 的 title default 無法解析：${unresolved} 不是具 tier 與 default_register 的 title x-tag`, {
            missing: ['title_default'],
            title: unresolved,
          });
          return;
        }
        if (fromTitle.best || toTitle.best) return;
        const carriers = [from, to].filter((item) => item.hasDictions).map((item) => item.name).join('、');
        add(` 缺少 speech 或 speech_exempt：${carriers} 所屬文化有 diction`, { missing: ['speech', 'speech_exempt'] });
      }
    });
  }
}


function readJsonDocuments(root, dir) {
  if (!dir || !isDir(dir)) return [];
  const docs = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name.startsWith('_')) continue;
    const file = path.join(dir, name);
    const parsed = readJson(file);
    if (!parsed.ok || !isPlainObject(parsed.value)) continue;
    docs.push({ ...parsed.value, path: rel(root, file), file: name });
  }
  return docs;
}


function checkSpeechGateSettings(root, layout, findings) {
  const settingsDir = layout?.dirs?.settings;
  if (!settingsDir || !isDir(settingsDir)) return;
  const characters = readJsonDocuments(root, layout?.dirs?.['settings.Characters'] || path.join(settingsDir, 'characters'));
  const cultures = readJsonDocuments(root, path.join(settingsDir, 'cultures'));
  const dictions = readJsonDocuments(root, path.join(settingsDir, 'dictions'));
  const titles = readJsonDocuments(root, layout?.dirs?.['settings.titles'] || path.join(settingsDir, 'titles'));
  const trackingDir = layout?.dirs?.tracking;
  const religionsDir = layout?.dirs?.['tracking.religions']
    || (trackingDir ? path.join(trackingDir, 'religions') : null);
  const religions = religionsDir ? readJsonDocuments(root, religionsDir) : [];
  const relations = [];
  for (const name of fs.readdirSync(settingsDir).sort()) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(settingsDir, name);
    const parsed = readJson(file);
    if (!parsed.ok || !isPlainObject(parsed.value)) continue;
    if (!Array.isArray(parsed.value?.sections?.edges) && !Array.isArray(parsed.value?.edges)) continue;
    relations.push({ ...parsed.value, path: rel(root, file), file: name });
  }
  for (const sub of ['relationships', 'relations']) {
    for (const doc of readJsonDocuments(root, path.join(settingsDir, sub))) {
      if (Array.isArray(doc?.sections?.edges) || Array.isArray(doc?.edges)) relations.push(doc);
    }
  }
  if (!relations.length) return;
  checkSpeechGate({ characters, cultures, dictions, titles, religions, relations }, findings);
}


function checkNovelStudio(root, findings) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!NOVEL_STUDIO_NAMES.has(entry.name)) continue;
    findings.add('M001', 'warning', entry.name, '書內出現 novel-studio 版面產物，Oh Story 不讀取');
  }
}

module.exports = { checkCrossFile, checkNovelStudio, checkSpeechGate, checkSpeechGateSettings };
