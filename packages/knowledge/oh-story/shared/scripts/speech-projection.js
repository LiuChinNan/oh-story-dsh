'use strict';

/**
 * Speech projection for AI writers.
 *
 * Validator reads x-tag ids, slugs, closed enums, tier integers and intimacy
 * percentages. Writers receive only scene-filtered guide-word prose compiled
 * from title defaults, culture/diction parameters and relation edges. Guide
 * words are schema JSON paths or keys; Chinese domain words appear only as
 * prose descriptions, never as guide-word keys. Nothing here writes to disk;
 * gap grades are derived, never stored.
 */

const fs = require('node:fs');
const path = require('node:path');
const { trackingLayout } = require('./tracking-io.js');

const XTAG = /^[0-9a-f]{16}$/;
const REGISTER_PROSE = Object.freeze({ keigo: '敬格', plain: '平格' });
const GAP_TIERS = Object.freeze([
  { limit: 1, name: '微差' },
  { limit: 2.5, name: '可感' },
  { limit: 5, name: '分明' },
  { limit: 10, name: '決絕' },
  { limit: Infinity, name: '決裂' },
]);
const MAX_PAIRS = 6;
const MAX_CHARS = 900;

function defaultDataDir() {
  return path.resolve(__dirname, '../references/data/story-sim');
}

function readJsonIfExists(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listJson(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ stem: path.basename(name, '.json'), document: readJsonIfExists(path.join(dir, name)) }))
    .filter((entry) => entry.document !== null && typeof entry.document === 'object');
}

function commonList(dataDir, file, key) {
  const doc = readJsonIfExists(path.join(dataDir, file));
  return Array.isArray(doc?.[key]) ? doc[key] : [];
}

/** Strip identity tokens and catalog annotations before handing prose to a writer. */
function compileProse(text, slugs) {
  let out = String(text ?? '')
    .replace(/<x-tag[^>]*>([^<]*)<\/x-tag>/g, '$1')
    .replace(/\b[0-9a-f]{16}\b/g, '')
    .replace(/（\s*CK3[^）]*）/g, '')
    .replace(/[，,；;]\s*CK3[^。；;]*?(?=[。；;]|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const slug of slugs) out = out.split(slug).join('');
  return out.replace(/\s+/g, ' ').trim();
}

function distinct(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value.trim() !== ''))];
}

function keysOf(doc, body, stem) {
  const keys = [];
  for (const value of [doc?.id, doc?.slug, doc?.name, body?.id, body?.slug, body?.name, stem]) {
    if (typeof value === 'string' && value.trim() !== '') keys.push(value.trim());
  }
  return [...new Set(keys)];
}

function refKey(value) {
  const text = String(value ?? '').trim();
  const at = text.indexOf(':');
  return at === -1 ? text : text.slice(at + 1);
}

function orderedPair(left, right) {
  return [left, right].sort().join(':');
}

function acceptanceTier(score) {
  const magnitude = Math.abs(Number(score) || 0);
  return (GAP_TIERS.find((tier) => magnitude < tier.limit) ?? GAP_TIERS[GAP_TIERS.length - 1]).name;
}

function titleLevelOf(title) {
  return Number.isInteger(title?.tier) && title.tier >= 1 ? title.tier : null;
}

function intersection(left, right) {
  const other = new Set(right ?? []);
  return (left ?? []).filter((item) => other.has(item));
}

function displayNameOf(doc, state, key) {
  const fromDoc = doc?.sections?.identity?.name ?? doc?.name;
  if (typeof fromDoc === 'string' && fromDoc.trim() !== '') return fromDoc.trim();
  const fromState = state?.characters?.[key]?.identity;
  if (typeof fromState === 'string') {
    const cleaned = fromState.replace(/<x-tag[^>]*>([^<]*)<\/x-tag>/g, '$1').replace(/\b[0-9a-f]{16}\b/g, '').trim();
    if (cleaned !== '') return cleaned.split(/[，,。；;]/)[0];
  }
  return '在場角色';
}

/**
 * Compile a scene-filtered speech projection for the writer context field.
 * Returns an array of guide-word prose lines; empty when no active speech
 * register applies. Bounded to at most six pairs and nine hundred characters;
 * overflow keeps only stance pairs and registered speech turns.
 */
function projectSpeechRegister(project, state, { dataDir } = {}) {
  const layout = trackingLayout(path.resolve(String(project)));
  const catalogDir = dataDir ? path.resolve(String(dataDir)) : defaultDataDir();
  const settingsTitles = listJson(layout.dir('settings.titles'));
  const settingsCharacters = listJson(layout.dir('settings.characters'));
  const settingsCultures = listJson(layout.dir('settings.cultures'));
  const settingsDictions = listJson(layout.dir('settings.dictions'));
  const relations = readJsonIfExists(path.join(layout.dir('settings'), 'relationships.json'));
  const trackingReligions = listJson(layout.dir('tracking.religions'));

  const commonTitles = commonList(catalogDir, 'titles.json', 'titles');
  const commonCultures = commonList(catalogDir, 'cultures.json', 'cultures');
  const commonDictions = commonList(catalogDir, 'dictions.json', 'dictions');

  const slugs = new Set([
    ...settingsTitles.map((entry) => entry.document?.slug).filter(Boolean),
    ...commonTitles.map((entry) => entry?.slug).filter(Boolean),
    ...settingsCultures.map((entry) => entry.document?.slug).filter(Boolean),
    ...commonCultures.map((entry) => entry?.slug).filter(Boolean),
    ...settingsDictions.map((entry) => entry.document?.slug).filter(Boolean),
    ...commonDictions.map((entry) => entry?.slug).filter(Boolean),
    ...settingsCultures.flatMap((entry) => entry.document?.dictions ?? []).filter(Boolean),
    ...commonCultures.flatMap((entry) => entry?.dictions ?? []).filter(Boolean),
  ]);
  const compile = (text) => compileProse(text, slugs);
  const lines = [];

  const titleByKey = new Map();
  const registerTitle = (doc, stem) => {
    const body = doc?.sections?.title && typeof doc.sections.title === 'object' ? doc.sections.title : doc;
    if (!body || typeof body !== 'object') return;
    for (const key of keysOf(doc, body, stem)) titleByKey.set(key, body);
  };
  for (const entry of commonTitles) registerTitle(entry, entry?.slug);
  for (const { stem, document } of settingsTitles) registerTitle(document, stem);

  // Office holders: tracking/religions offices map a title x-tag to a character x-tag.
  const officeTitles = new Map();
  for (const { document } of trackingReligions) {
    for (const [titleRef, holderRef] of Object.entries(document?.sections?.offices ?? {})) {
      if (!XTAG.test(String(holderRef))) continue;
      if (!officeTitles.has(holderRef)) officeTitles.set(holderRef, []);
      officeTitles.get(holderRef).push(String(titleRef));
    }
  }
  for (const sections of Object.values(state?.religions ?? {})) {
    for (const [titleRef, holderRef] of Object.entries(sections?.offices ?? {})) {
      if (!XTAG.test(String(holderRef))) continue;
      if (!officeTitles.has(holderRef)) officeTitles.set(holderRef, []);
      officeTitles.get(holderRef).push(String(titleRef));
    }
  }

  const characterByKey = new Map();
  for (const { stem, document } of settingsCharacters) {
    for (const key of keysOf(document, document.sections?.identity, stem)) characterByKey.set(key, document);
  }

  const cultureByKey = new Map();
  for (const entry of commonCultures) {
    for (const key of keysOf(entry, entry, entry?.slug)) cultureByKey.set(key, entry);
  }
  for (const { stem, document } of settingsCultures) {
    for (const key of keysOf(document, document, stem)) cultureByKey.set(key, document);
  }
  const dictionByKey = new Map();
  for (const entry of commonDictions) {
    for (const key of keysOf(entry, entry, entry?.slug)) dictionByKey.set(key, entry);
  }
  for (const { stem, document } of settingsDictions) {
    for (const key of keysOf(document, document, stem)) dictionByKey.set(key, document);
  }

  const titlesOf = (character, key) => {
    const raw = Array.isArray(character?.sections?.title_ids) ? character.sections.title_ids : [];
    const officeRefs = officeTitles.get(String(character?.id ?? key)) ?? [];
    const resolved = [];
    for (const ref of [...raw, ...officeRefs]) {
      const body = titleByKey.get(refKey(ref));
      if (!body || !Number.isInteger(body.tier) || !REGISTER_PROSE[body.default_register]) continue;
      resolved.push(body);
    }
    resolved.sort((left, right) => right.tier - left.tier);
    return resolved;
  };
  const cultureOf = (character) => cultureByKey.get(refKey(character?.sections?.identity?.culture));
  const dictionsOf = (character) => {
    const culture = cultureOf(character);
    if (!culture) return [];
    const seen = new Set();
    const out = [];
    for (const slug of culture.dictions ?? []) {
      if (seen.has(slug)) continue;
      seen.add(slug);
      const doc = dictionByKey.get(slug);
      if (doc) out.push({ slug, parameters: doc?.sections?.parameters ?? doc?.parameters ?? {} });
    }
    return out;
  };
  const parametersOf = (character) => {
    const dictions = dictionsOf(character);
    const first = dictions[0]?.parameters ?? {};
    const culture = cultureOf(character);
    return {
      ...(culture?.parameters ?? {}),
      ...first,
      intimacy_relief_at: first.intimacy_relief_at ?? culture?.parameters?.intimacy_relief_at ?? 60,
      intimacy_endearment_at: first.intimacy_endearment_at
        ?? culture?.parameters?.intimacy_endearment_at ?? 85,
      group_bend: first.group_bend ?? culture?.parameters?.group_bend ?? '',
      politeness_default: first.politeness_default ?? culture?.parameters?.politeness_default ?? '',
    };
  };

  const activeNames = Array.isArray(state?.context?.active_character_names)
    ? state.context.active_character_names.map(String)
    : [];
  const active = activeNames.map((name) => {
    const doc = characterByKey.get(name) ?? null;
    const key = String(doc?.id ?? name);
    return {
      key,
      name,
      doc,
      display: displayNameOf(doc, state, key),
      titles: titlesOf(doc, key),
      dictions: (cultureOf(doc)?.dictions ?? []).map(String),
      parameters: parametersOf(doc),
    };
  });

  const scene = typeof state?.context?.position?.scene === 'string'
    ? state.context.position.scene.trim() : '';
  const sceneMatches = (...texts) => {
    if (scene.length < 2) return true;
    for (const text of texts) {
      const clean = compile(text);
      if (clean.length >= 2 && (clean.includes(scene) || scene.includes(clean))) return true;
    }
    return false;
  };

  const edgeByPair = new Map();
  for (const edge of relations?.sections?.edges ?? []) {
    const fromKey = refKey(edge?.from);
    const toKey = refKey(edge?.to);
    if (!fromKey || !toKey) continue;
    edgeByPair.set(orderedPair(fromKey, toKey), edge);
  }
  const edgeFor = (left, right) => edgeByPair.get(orderedPair(left.key, right.key))
    ?? edgeByPair.get(orderedPair(left.name, right.name)) ?? null;

  const chapter = Number.isInteger(state?.last_committed_chapter) ? state.last_committed_chapter : 0;
  const pairs = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const left = active[i];
      const right = active[j];
      const edge = edgeFor(left, right);
      const sceneRelated = sceneMatches(
        left.doc?.sections?.position,
        right.doc?.sections?.position,
        left.titles[0]?.address,
        right.titles[0]?.address,
        state?.characters?.[left.key]?.location,
        state?.characters?.[right.key]?.location,
        left.dictions.join(' '),
        right.dictions.join(' ')
      );
      const explicit = Boolean(edge?.speech || edge?.speech_exempt || edge?.intimacy || edge?.politics);
      if (!sceneRelated && !explicit) continue;
      pairs.push({ left, right, edge, explicit });
    }
  }
  pairs.sort((a, b) => Number(b.explicit) - Number(a.explicit)
    || orderedPair(a.left.key, a.right.key).localeCompare(orderedPair(b.left.key, b.right.key)));

  const overflow = pairs.length > MAX_PAIRS;
  // When the scene exceeds six candidate pairs, keep only stance pairs and
  // registered turns; automatic voice projection and title prose are turned off.
  const selected = overflow
    ? pairs.filter((pair) => pair.edge?.speech || pair.edge?.speech_exempt).slice(0, MAX_PAIRS)
    : pairs.slice(0, MAX_PAIRS);

  const registerOf = (title) => REGISTER_PROSE[title?.default_register] ?? null;
  const titleProse = (title) => {
    const out = [];
    for (const [key, label] of [
      ['address', 'Title.Document.sections.title.address'],
      ['sample_line', 'Title.Document.sections.title.sample_line'],
      ['intimacy_relief', 'Title.Document.sections.title.intimacy_relief'],
    ]) {
      const text = compile(title?.[key]);
      if (text !== '') out.push(`${label}：${text}`);
    }
    return out;
  };

  // Diction politeness baseline stays on even under overflow.
  const cultureWithParameters = active.find((entry) => entry.parameters.politeness_default);
  if (cultureWithParameters) {
    const prose = compile(cultureWithParameters.parameters.politeness_default);
    if (prose !== '') lines.push(`Diction.Parameters.politeness_default：${prose}`);
  }

  // Global title default: printed once per active holder, not once per pair;
  // direction is "others toward the holder". Exempt pairs skip this entirely.
  if (!overflow) {
    const exempt = new Set();
    for (const pair of selected) {
      if (!pair.edge?.speech_exempt) continue;
      exempt.add(pair.left.key);
      exempt.add(pair.right.key);
    }
    const shownTitles = new Set();
    for (const entry of active) {
      if (exempt.has(entry.key)) continue;
      const title = entry.titles[0];
      const register = registerOf(title);
      if (!title || !register) continue;
      lines.push(`Title.Document.sections.title.default_register：別人對${entry.display}以${register}應對（${compile(title.name) || '在場角色'}）。`);
      if (!shownTitles.has(title.id)) {
        shownTitles.add(title.id);
        lines.push(...titleProse(title));
      }
    }
  }

  const activeByKey = new Map(active.map((entry) => [entry.key, entry]));
  let pairLineCount = 0;
  const addPairLine = (line) => {
    if (overflow && pairLineCount >= 6) return;
    pairLineCount += 1;
    lines.push(line);
  };

  for (const pair of selected) {
    const { left, right, edge } = pair;
    const p = { ...left.parameters, ...right.parameters };
    const reliefAt = Number.isFinite(Number(p.intimacy_relief_at)) ? Number(p.intimacy_relief_at) : 60;
    const endearmentAt = Number.isFinite(Number(p.intimacy_endearment_at)) ? Number(p.intimacy_endearment_at) : 85;
    const intimacy = Number.isFinite(Number(edge?.intimacy?.level)) ? Number(edge.intimacy.level) : null;
    const attitude = Number.isFinite(Number(edge?.politics?.attitude)) ? Number(edge.politics.attitude) : 0;

    if (edge?.speech_exempt) {
      addPairLine(`Relation.Edge.speech_exempt：${left.display} 與 ${right.display} 這一段豁免語體投影：${compile(edge.speech_exempt)}`);
      continue;
    }

    const from = activeByKey.get(refKey(edge?.from)) ?? left;
    const to = activeByKey.get(refKey(edge?.to)) ?? right;
    const fromTitle = from.titles[0] ?? null;
    const toTitle = to.titles[0] ?? null;
    const holder = edge ? to : (fromTitle && (!toTitle || fromTitle.tier > toTitle.tier) ? from : to);
    const speaker = holder === from ? to : from;
    const holderTitle = holder.titles[0] ?? null;
    const holderRegister = registerOf(holderTitle) ?? registerOf(speaker.titles[0]) ?? '平格';

    // Registered turn: only after its chapter and only when the named grade crosses a threshold.
    const turn = edge?.speech?.turn;
    const turnDue = turn && Number.isInteger(turn.at_chapter) && turn.at_chapter >= 1 && turn.at_chapter <= chapter;
    const sameDiction = intersection(left.dictions, right.dictions).length > 0;
    const titleDelta = (titleLevelOf(fromTitle) ?? 0) - (titleLevelOf(toTitle) ?? 0);
    const base = titleDelta * (sameDiction ? 0.5 : 1.0);
    const attitudeAdj = Math.max(-5, Math.min(5, -attitude / 20));
    const intimacyAdj = intimacy !== null && intimacy >= reliefAt
      ? Math.max(-2.5, Math.min(0, -(intimacy - reliefAt) / 10)) : 0;
    const gapTier = acceptanceTier(base + attitudeAdj + intimacyAdj);
    const crossed = gapTier === '分明' || gapTier === '決絕' || gapTier === '決裂';

    if (edge?.speech) {
      const fromPoliteness = compile(edge.speech.from_voice?.politeness);
      const toPoliteness = compile(edge.speech.to_voice?.politeness);
      if (fromPoliteness !== '') addPairLine(`Relation.Speech.from_voice.politeness：${from.display} 對 ${to.display}——${fromPoliteness}`);
      if (toPoliteness !== '') addPairLine(`Relation.Speech.to_voice.politeness：${to.display} 對 ${from.display}——${toPoliteness}`);
      const rankGap = compile(edge.speech.rank_gap);
      addPairLine(`Relation.Speech.rank_gap：${from.display} 與 ${to.display} 的格差落在「${gapTier}」${rankGap ? `；${rankGap}` : '，依此 Pull 語距，不寫原始位階。'}`);
    }

    // Automatic voice projection is off under overflow.
    if (!overflow && !edge?.speech) {
      if (intimacy !== null && intimacy >= reliefAt) {
        const permits = holder.titles.some((title) => title.permits_endearment === true);
        if (intimacy > endearmentAt) {
          if (permits) {
            addPairLine(`Title.Document.sections.title.permits_endearment：${speaker.display} 對 ${holder.display} 可翻愛稱，${compile(holder.titles.find((t) => t.permits_endearment === true)?.intimacy_relief) || '以親密場景指定的愛稱改口，仍不違背場合禮法。'}`);
          } else {
            addPairLine(`Relation.Speech.rank_gap：${speaker.display} 對 ${holder.display} 維持${holderRegister}，親密已過愛稱門檻而頭銜未明示寬容，寫「想叫卻不能叫」的格差張力，不翻愛稱。`);
          }
        } else {
          addPairLine(`Relation.Speech.rank_gap：${speaker.display} 對 ${holder.display} 在親密放寬後改採「${gapTier}」格差，以${holderRegister}為底、依個人語體微調，不寫原始數值。`);
        }
      } else {
        addPairLine(`Relation.Speech.rank_gap：${speaker.display} 對 ${holder.display} 維持${holderRegister}，格差落在「${gapTier}」。`);
      }
    }

    if (turnDue && crossed) {
      const how = compile(turn.how);
      if (how !== '') addPairLine(`Relation.Speech.turn.how：至本章語體跨過「${gapTier}」門檻，${how}`);
    }
  }

  // N-to-M group bend: a named prose grade, never an enum code or raw rank list.
  if (!overflow && active.length >= 3) {
    const bends = distinct(active.map((entry) => compile(entry.parameters.group_bend)));
    const registers = distinct(active.map((entry) => registerOf(entry.titles[0])).filter(Boolean));
    const dictions = new Set(active.flatMap((entry) => entry.dictions));
    const grade = registers.length > 1 || dictions.size > 1
      ? '同場混用不同語體，依各自與在場者的格差分配說法'
      : active.some((entry) => entry.titles.length > 0)
        ? '依頭銜位階排定發言次序，由高位定語體底線'
        : '對外以共同體名義應對，對內維持同儕語體';
    lines.push(`Diction.Parameters.group_bend：多人同場——${bends.length > 0 ? bends.join('；') : grade}`);
  }

  const bounded = distinct(lines);
  const total = bounded.join('\n').length;
  if (total <= MAX_CHARS) return bounded;
  const fallback = bounded.filter((line) => /^Relation\.(?:Speech|Edge)\./.test(line)
    || /^Diction\.Parameters\.politeness_default：/.test(line));
  const kept = [];
  let length = 0;
  for (const line of fallback) {
    if (length + line.length + (kept.length ? 1 : 0) > MAX_CHARS) break;
    kept.push(line);
    length += line.length + (kept.length ? 1 : 0);
  }
  return kept;
}

module.exports = { projectSpeechRegister, acceptanceTier, GAP_TIERS, MAX_PAIRS, MAX_CHARS };
