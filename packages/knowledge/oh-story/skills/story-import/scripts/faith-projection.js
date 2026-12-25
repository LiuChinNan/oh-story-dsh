'use strict';

/**
 * Faith projection for AI writers.
 *
 * Validator reads x-tag ids, slugs, closed enums and numeric weight/scale.
 * Writers receive only scene-filtered guide-word prose compiled from three
 * layers: the common religions catalog, book-level settings/religions/<slug>.json
 * (same-slug override), and live tracking/religions/<x-tag>.json sections.
 * Guide words are schema JSON paths or keys; Chinese domain words appear only
 * as prose descriptions, never as guide-word keys. A book reduces observances
 * by giving a shorter or empty tenets/rites array in settings/religions/<slug>.json.
 * Nothing here writes to disk; effective weights are derived, never stored.
 */

const fs = require('node:fs');
const path = require('node:path');
const { trackingLayout } = require('./tracking-io.js');

const XTAG = /^[0-9a-f]{16}$/;
const DICTION_ORDER = [
  'high_god',
  'house_of_worship',
  'religious_text',
  'religious_head',
  'priest_male',
  'priest_female',
  'devotee',
  'divine_realm',
  'afterlife_positive',
  'afterlife_negative',
];

const STANCE_PROSE = Object.freeze({
  unaware: '尚未意識到對方的信仰，場景不讓角色引用對方的名相。',
  astray: '視對方為歧途，接觸時以引導或駁斥的語氣處理，不混用彼此尊號。',
  hostile: '與對方敵對，衝突場合須守住各自禁忌，不讓禮法相互讓步。',
  evil: '視對方為邪惡，避忌其儀式與名相，場面以分隔與防衛推進。',
});
const DEVOTION_PROSE = Object.freeze({
  wavering: '動搖',
  observant: '守禮',
  devout: '篤定',
  zealous: '狂熱',
});
const VIRTUE_PROSE = Object.freeze({ charity: '施予', patience: '忍耐', honesty: '誠實' });
const SIN_PROSE = Object.freeze({ pride: '傲慢', greed: '貪求', cruelty: '殘酷' });
const OFFICE_PROSE = Object.freeze({ high_priest: '最高神職' });

function defaultDataDir() {
  const candidates = [
    path.resolve(__dirname, '../references/data/story-sim'),
    path.resolve(__dirname, '../../skills/story-long-write/references/data/story-sim'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'religions.json'))) || candidates[candidates.length - 1];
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
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ stem: path.basename(name, '.json'), document: readJsonIfExists(path.join(dir, name)) }))
    .filter((entry) => entry.document !== null && typeof entry.document === 'object');
}

/** Strip identity tokens and catalog annotations before handing prose to a writer. */
function compileProse(text, slugs) {
  let out = String(text ?? '')
    .replace(/<x-tag[^>]*>([^<]*)<\/x-tag>/g, '$1')
    .replace(/\b[0-9a-f]{16}\b/g, '')
    .replace(/（\s*CK3[^）]*）/g, '')
    .replace(/[，,；;]\s*CK3[^。；;]*?(?=[。；;]|$)/g, '')
    .replace(/^[^：:]{0,40}：CK3[^。]*。?$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const slug of slugs) out = out.split(slug).join('');
  return out.replace(/\s+/g, ' ').trim();
}

function distinct(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value.trim() !== ''))];
}

function definedEntries(object) {
  return Object.fromEntries(Object.entries(object ?? {}).filter(([, value]) => value !== undefined));
}

function mergeFaith(base, overlay) {
  const clean = definedEntries(overlay);
  return {
    ...base,
    ...clean,
    diction: { ...(base.diction ?? {}), ...(clean.diction ?? {}) },
    tenets: clean.tenets ?? base.tenets ?? [],
    rites: clean.rites ?? base.rites ?? [],
    stance: { ...(base.stance ?? {}), ...(clean.stance ?? {}) },
  };
}

function orderedPair(left, right) {
  return [left, right].sort().join(':');
}

function effectiveTier(weight, scale) {
  const effective = Number(weight) * Number(scale);
  if (!Number.isFinite(effective)) return '疏離';
  if (effective >= 55) return '篤定';
  if (effective >= 38) return '動搖';
  return '疏離';
}

function compileVirtueSinLines(display, faithDoc, faithName, compile) {
  const lines = [];
  for (const [kind, label, glossary, jsonPath] of [
    ['virtue', '德行', VIRTUE_PROSE, 'Character.Faith.virtue'],
    ['sin', '罪業', SIN_PROSE, 'Character.Faith.sin'],
  ]) {
    const parts = [];
    for (const [key, entry] of Object.entries(faithDoc?.[kind] ?? {})) {
      if (!entry || typeof entry !== 'object') continue;
      const name = glossary[key] ?? (compile(key).match(/^[\u3400-\u9fff]+$/) ? compile(key) : label);
      const note = compile(entry.note).replace(/[。；;]+$/, '');
      const prose = `「${name}」傾向${effectiveTier(entry.weight, entry.scale)}`;
      parts.push(note ? `${prose}：${note}` : `${prose}，場合不主導決定`);
    }
    if (parts.length > 0) lines.push(`${jsonPath}：${display} 在${faithName}下，${label}${parts.join('；')}。`);
  }
  return lines;
}

function compileDiction(faith, compile) {
  return distinct(DICTION_ORDER.map((key) => compile(faith.diction?.[key]))).join('；');
}

function compileObservances(faith, compile) {
  return {
    tenets: distinct((faith.tenets ?? []).map(compile)).join('；'),
    rites: distinct((faith.rites ?? []).map(compile)).join('；'),
  };
}

function displayNameOf(name, document, state) {
  const fromDoc = document?.sections?.identity?.name;
  if (typeof fromDoc === 'string' && fromDoc.trim() !== '') return fromDoc.trim();
  const fromState = state?.characters?.[name]?.identity;
  if (typeof fromState === 'string') {
    const cleaned = fromState.replace(/<x-tag[^>]*>([^<]*)<\/x-tag>/g, '$1').replace(/\b[0-9a-f]{16}\b/g, '').trim();
    if (cleaned !== '') return cleaned.split(/[，,。；;]/)[0];
  }
  return '在場角色';
}

/**
 * Compile a scene-filtered faith projection for the writer context field.
 * Returns an array of guide-word prose lines; empty when no active faith or
 * scene-related religion applies.
 */
function projectFaithProjection(project, state, { dataDir } = {}) {
  const layout = trackingLayout(path.resolve(String(project)));
  const catalogDir = dataDir ? path.resolve(String(dataDir)) : defaultDataDir();
  const common = readJsonIfExists(path.join(catalogDir, 'religions.json'))?.religions ?? [];
  const places = readJsonIfExists(path.join(catalogDir, 'places.json'))?.places ?? [];
  const settingsReligions = listJson(layout.dir('settings.religions'));
  const settingsCharacters = listJson(layout.dir('settings.characters'));
  const settingsWorld = listJson(layout.dir('settings.world'));

  const slugs = new Set([
    ...common.map((entry) => entry?.slug).filter(Boolean),
    ...settingsReligions.map((entry) => entry.document?.slug).filter(Boolean),
    ...settingsReligions.flatMap((entry) => (entry.document?.sections?.faiths ?? []).map((faith) => faith?.slug).filter(Boolean)),
  ]);
  const compile = (text) => compileProse(text, slugs);
  const lines = [];

  // Layer 1: common catalog. Each entry is both a faith and the base document
  // for its slug; merge key is always the slug, never the x-tag id.
  const faithBySlug = new Map();
  const religionSlugById = new Map();
  for (const entry of common) {
    if (!entry?.slug) continue;
    faithBySlug.set(entry.slug, {
      slug: entry.slug,
      id: entry.id,
      name: entry.name ?? entry.slug,
      religion: entry.religion,
      diction: { ...(entry.diction ?? {}) },
      tenets: [...(entry.tenets ?? [])],
      rites: [...(entry.rites ?? [])],
      conditions: entry.conditions,
      stance: { ...(entry.stance ?? {}) },
    });
    if (XTAG.test(String(entry.id))) religionSlugById.set(entry.id, entry.slug);
  }

  // Layer 2: book-level settings/religions/<slug>.json overrides the common
  // entry of the same slug; nested faiths inherit religion-level prose.
  for (const { document } of settingsReligions) {
    const docSlug = document?.slug;
    if (!docSlug) continue;
    const sections = document.sections ?? {};
    const base = faithBySlug.get(docSlug) ?? {
      slug: docSlug,
      id: document.religion_id,
      name: sections.name ?? docSlug,
      religion: sections.religion,
      diction: {},
      tenets: [],
      rites: [],
      stance: {},
    };
    const religionBase = mergeFaith(base, {
      id: document.religion_id ?? base.id,
      name: sections.name ?? base.name,
      religion: sections.religion ?? base.religion,
      diction: sections.diction,
      tenets: sections.tenets,
      rites: sections.rites,
      conditions: sections.conditions,
      stance: sections.stance,
    });
    if (XTAG.test(String(document.religion_id))) religionSlugById.set(document.religion_id, docSlug);
    for (const faith of sections.faiths ?? []) {
      if (!faith?.slug) continue;
      faithBySlug.set(faith.slug, mergeFaith(religionBase, faith));
    }
    if (!(sections.faiths ?? []).some((faith) => faith?.slug === docSlug)) {
      faithBySlug.set(docSlug, religionBase);
    }
  }

  const faithById = new Map();
  for (const faith of faithBySlug.values()) {
    if (XTAG.test(String(faith.id))) faithById.set(faith.id, faith);
  }

  // Resolve stance maps from target x-tag ids to slugs.
  const stanceBySubjectSlug = new Map();
  for (const faith of faithBySlug.values()) {
    const pairs = new Map();
    for (const [targetId, value] of Object.entries(faith.stance ?? {})) {
      const target = faithById.get(targetId);
      if (target) pairs.set(target.slug, value);
    }
    if (pairs.size > 0) stanceBySubjectSlug.set(faith.slug, pairs);
  }

  // Layer 3: live tracking state, keyed by religion x-tag, with per-pair stance
  // overrides, converted places, office holders and excommunications.
  const trackingStances = new Map();
  const trackingReligions = [];
  for (const [religionId, sections] of Object.entries(state?.religions ?? {})) {
    const faiths = distinct((sections?.faiths ?? []).map((id) => faithById.get(id)?.slug));
    for (const [pair, value] of Object.entries(sections?.stance ?? {})) {
      const [left, right] = String(pair).split(':');
      const a = faithById.get(left)?.slug;
      const b = faithById.get(right)?.slug;
      if (a && b) trackingStances.set(orderedPair(a, b), { subject: a, value });
    }
    trackingReligions.push({ religionId, religionSlug: religionSlugById.get(religionId), sections: sections ?? {}, faiths });
  }
  const stanceFor = (leftSlug, rightSlug) => {
    const override = trackingStances.get(orderedPair(leftSlug, rightSlug));
    if (override && STANCE_PROSE[override.value]) return { ...override, source: 'tracking' };
    for (const [subject, target] of [[leftSlug, rightSlug], [rightSlug, leftSlug]]) {
      const value = stanceBySubjectSlug.get(subject)?.get(target);
      if (STANCE_PROSE[value]) return { subject, value, source: 'catalog' };
    }
    return null;
  };

  const characterByKey = new Map();
  for (const { stem, document } of settingsCharacters) {
    for (const key of [document.id, document.sections?.identity?.slug, document.sections?.identity?.name, stem]) {
      if (key !== undefined && key !== null && String(key) !== '') characterByKey.set(String(key), document);
    }
  }
  const activeNames = Array.isArray(state?.context?.active_character_names)
    ? state.context.active_character_names.map(String)
    : [];
  const activeIds = new Set(activeNames.map((name) => characterByKey.get(name)?.id ?? name));

  const activeBeliefs = [];
  const selectedSlugs = new Set();
  for (const name of activeNames) {
    const doc = characterByKey.get(name);
    const faith = faithById.get(doc?.sections?.faith?.faith_id);
    if (!faith) continue;
    selectedSlugs.add(faith.slug);
    activeBeliefs.push({
      name,
      display: displayNameOf(name, doc, state),
      faithDoc: doc.sections.faith,
      faith,
      characterId: doc.id,
    });
  }
  for (const belief of activeBeliefs) {
    const grade = DEVOTION_PROSE[belief.faithDoc?.devotion] ?? '歸屬未記';
    lines.push(`Character.Faith.faith_id：${belief.display} 信奉${compile(belief.faith.name)}，${grade}。`);
    lines.push(...compileVirtueSinLines(belief.display, belief.faithDoc, compile(belief.faith.name), compile));
  }

  // Scene filter: a religion enters the dump when the current scene or its
  // converted places match its prose, when an active character holds an office
  // or was excommunicated there, or when an active belief belongs to it.
  const scene = typeof state?.context?.position?.scene === 'string' ? state.context.position.scene.trim() : '';
  const placeById = new Map();
  const placeNames = [];
  for (const place of places) {
    if (!place?.id || !place?.name) continue;
    placeById.set(place.id, place.name);
    placeNames.push(compile(place.name));
  }
  for (const { document } of settingsWorld) {
    const name = document?.sections?.name ?? document?.name;
    if (document?.id && name) placeById.set(document.id, name);
    if (name) placeNames.push(compile(name));
  }
  const sceneMatches = (text) => {
    if (scene === '' || typeof text !== 'string') return false;
    const clean = compile(text);
    if (clean.length < 2 || scene.length < 2) return false;
    if (clean.includes(scene) || scene.includes(clean)) return true;
    return placeNames.some((place) => place.length >= 2 && clean.includes(place) && scene.includes(place));
  };

  const activeReligionNotes = [];
  for (const entry of trackingReligions) {
    const faiths = entry.faiths.map((slug) => faithBySlug.get(slug)).filter(Boolean);
    const convertedPlaces = distinct((entry.sections.converted_place_ids ?? [])
      .map((id) => placeById.get(id))
      .filter((name) => typeof name === 'string'));
    const officeHolders = Object.entries(entry.sections.offices ?? {})
      .filter(([, holder]) => activeIds.has(String(holder)));
    const excommunicated = (entry.sections.excommunications ?? [])
      .filter((id) => activeIds.has(String(id)));
    const sceneRelated = convertedPlaces.some(sceneMatches)
      || (entry.religionSlug !== undefined && sceneMatches(entry.religionSlug))
      || faiths.some((faith) => [
        faith.name,
        faith.diction?.house_of_worship,
        faith.conditions,
        ...(faith.tenets ?? []),
        ...(faith.rites ?? []),
      ].some(sceneMatches));
    const activeRelated = officeHolders.length > 0 || excommunicated.length > 0
      || faiths.some((faith) => selectedSlugs.has(faith.slug));
    if (!sceneRelated && !activeRelated) continue;
    for (const faith of faiths) selectedSlugs.add(faith.slug);
    activeReligionNotes.push({ sections: entry.sections, faiths, convertedPlaces, officeHolders, excommunicated });
  }

  const selectedFaiths = [...selectedSlugs].sort().map((slug) => faithBySlug.get(slug)).filter(Boolean);
  for (const faith of selectedFaiths) {
    const name = compile(faith.name);
    const sacred = compileDiction(faith, compile);
    if (sacred !== '') lines.push(`Religion.Document.diction：${name}——${sacred}`);
    const observances = compileObservances(faith, compile);
    if (observances.tenets !== '') lines.push(`Religion.Document.tenets：${name}——${observances.tenets}`);
    if (observances.rites !== '') lines.push(`Religion.Document.rites：${name}——${observances.rites}`);
    const conditions = compile(faith.conditions);
    if (conditions !== '') lines.push(`Religion.Document.conditions：${conditions}`);
  }

  for (let i = 0; i < selectedFaiths.length; i += 1) {
    for (let j = i + 1; j < selectedFaiths.length; j += 1) {
      const left = selectedFaiths[i];
      const right = selectedFaiths[j];
      const found = stanceFor(left.slug, right.slug);
      if (!found) continue;
      const subject = found.subject === left.slug ? left : right;
      const other = found.subject === left.slug ? right : left;
      const stancePath = found.source === 'tracking' ? 'Tracking.Religion.stance' : 'Religion.Faith.stance';
      lines.push(`${stancePath}：${compile(subject.name)} 對 ${compile(other.name)}——${STANCE_PROSE[found.value]}`);
    }
  }

  for (const { sections, faiths, convertedPlaces, officeHolders, excommunicated } of activeReligionNotes) {
    const faithName = compile(faiths[0]?.name ?? '');
    const activeDisplay = (id) => activeBeliefs.find((belief) => belief.characterId === id)?.display
      ?? activeBeliefs.find((belief) => belief.name === String(id))?.display;
    for (const [, holder] of officeHolders) {
      const display = activeDisplay(holder);
      if (display && faithName !== '') {
        const office = OFFICE_PROSE[Object.keys(sections.offices ?? {}).find((key) => sections.offices[key] === holder)]
          ?? '教職';
        lines.push(`Tracking.Religion.offices：${display} 在${faithName}承擔${office}。`);
      }
    }
    for (const id of excommunicated) {
      const display = activeDisplay(id);
      if (display && faithName !== '') lines.push(`Tracking.Religion.excommunications：${display} 已被逐出${faithName}，場合不得以其信徒身分接納。`);
    }
    if (scene !== '' && convertedPlaces.some(sceneMatches) && faithName !== '') {
      lines.push(`Tracking.Religion.converted_place_ids：此場景連着${faithName}的改宗地格，場合須守其禮法。`);
    }
  }

  return distinct(lines);
}

module.exports = { projectFaithProjection, STANCE_PROSE, DEVOTION_PROSE, effectiveTier };
