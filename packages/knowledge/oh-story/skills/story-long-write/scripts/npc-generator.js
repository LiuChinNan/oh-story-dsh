'use strict';

/**
 * Seeded NPC generation. Everything is derived from the catalog and one seed,
 * so the same seed always produces the same person.
 */

const { mintXTag } = require('./x-tag.js');
const { createRng, pick, randInt, shuffle } = require('./story-sim-random.js');
const { ABILITY_NAMES, ADULT_MINIMUM_AGE, SimError, isAdultTerm, isInt } = require('./story-sim-utils.js');

const NPC_SURNAMES = ['林', '沈', '顧', '蘇', '江', '陸', '白', '陳', '許', '周'];
const NPC_GIVEN = ['妍', '舟', '澈', '寧', '曦', '遙', '嵐', '祈', '書', '棠', '衡', '雪'];
const SKIN_TONES = ['白皙', '自然', '小麥', '深色'];
const HAIR_STYLES = ['黑色長髮', '黑色短髮', '亞麻色中長髮', '棕色捲髮', '銀灰短髮'];
const EYE_COLORS = ['深褐', '琥珀', '灰藍', '墨黑', '淺栗'];
const FACE_SHAPES = ['鵝蛋臉', '圓臉', '瓜子臉', '方臉', '長臉'];

function generateNpc(catalog, options = {}) {
  const seed = isInt(options.seed) ? options.seed : 1;
  const rng = createRng(seed);
  const age = isInt(options.age) ? options.age : randInt(rng, 16, 19);
  const name = options.name || (pick(rng, NPC_SURNAMES) + pick(rng, NPC_GIVEN));
  const slug = options.slug || ('npc-' + seed.toString(36) + '-' + randInt(rng, 100, 999));

  const traits = [];
  for (const trait of shuffle(rng, catalog.traits.filter((item) => !isAdultTerm(item)))) {
    if (traits.length >= 3) break;
    if (trait.opposite && traits.some((entry) => entry.trait_slug === trait.opposite)) continue;
    traits.push({ trait_slug: trait.id, awareness: 'known', visibility: 'public' });
  }

  const dynamicTraits = [];
  for (const skill of shuffle(rng, catalog.skills).slice(0, 3)) {
    const top = Math.max(1, Math.min(2, (skill.levels || []).length));
    dynamicTraits.push({ kind: 'skill', target_slug: skill.id, level: randInt(rng, 1, top), since_chapter: 0 });
  }
  if (age <= 22) {
    const stage = age <= 18 ? 'high-school' : 'university';
    const year = stage === 'high-school'
      ? Math.max(1, Math.min(3, age - 15))
      : Math.max(1, Math.min(4, age - 18));
    dynamicTraits.push({ kind: 'student', target_slug: 'default-school', stage, year, since_chapter: 0 });
  }
  if (catalog.places.length) {
    dynamicTraits.push({ kind: 'place', target_id: pick(rng, catalog.places).id, since_chapter: 0 });
  }
  if (options.faction !== undefined) {
    const chosen = catalog.factionById.get(options.faction) || catalog.factionBySlug.get(options.faction);
    if (!chosen) throw new SimError('未知派閥：' + options.faction);
    dynamicTraits.push({ kind: 'faction-role', target_id: chosen.id, role: 'member', visibility: 'public', since_chapter: 0 });
  } else if (catalog.factions.length) {
    const primary = pick(rng, catalog.factions);
    dynamicTraits.push({ kind: 'faction-role', target_id: primary.id, role: pick(rng, ['member', 'officer']), visibility: 'public', since_chapter: 0 });
    if (rng() < 0.4) {
      const hidden = pick(rng, catalog.factions.filter((item) => item.id !== primary.id));
      if (hidden) dynamicTraits.push({ kind: 'faction-role', target_id: hidden.id, role: 'member', visibility: 'secret', since_chapter: 0 });
    }
  }

  const abilities = {};
  for (const name of ABILITY_NAMES) abilities[name] = randInt(rng, 20, 80);

  const desires = {};
  for (const desire of shuffle(rng, catalog.desires).slice(0, 3)) {
    desires[desire.id] = randInt(rng, 30, 90);
  }

  const body = {
    height_cm: randInt(rng, 150, 185),
    weight_kg: randInt(rng, 42, 80),
    skin: pick(rng, SKIN_TONES),
    hair: pick(rng, HAIR_STYLES),
    eyes: pick(rng, EYE_COLORS),
    face: pick(rng, FACE_SHAPES),
    build: pick(rng, ['纖細', '勻稱', '結實', '豐腴', '高挑']),
    voice: pick(rng, ['低沉', '清亮', '沙啞', '溫和', '冷冽']),
    marks: rng() < 0.5 ? [pick(rng, ['左眉疤', '眼角痣', '手腕刺青', '耳後小痣'])] : [],
  };
  if (age >= ADULT_MINIMUM_AGE) {
    body.bust_cm = randInt(rng, 72, 100);
    body.waist_cm = randInt(rng, 55, 80);
    body.hip_cm = randInt(rng, 78, 105);
  }

  const wishes = [];
  const ownedSkills = new Set(dynamicTraits.filter((entry) => entry.kind === 'skill').map((entry) => entry.target_slug));
  const wishSkill = shuffle(rng, catalog.skills).find((item) => !ownedSkills.has(item.id));
  if (wishSkill) {
    wishes.push({
      target_kind: 'skill',
      target_slug: wishSkill.id,
      level: Math.min(2, (wishSkill.levels || []).length),
      why: '想變得更強',
      priority: randInt(rng, 30, 90),
    });
  }

  const state = {
    schema_version: 1,
    character_id: mintXTag('characters.id', slug),
    character_slug: slug,
    name,
    age,
    ...(catalog.species.length ? { species_slug: pick(rng, catalog.species).id } : {}),
    abilities,
    dynamic_traits: dynamicTraits,
    static_traits: traits,
    wishes,
    desires,
    health: randInt(rng, 70, 100),
    stress: randInt(rng, 0, 40),
    body,
    relations: [],
    secrets: [],
    history: [],
  };
  return state;
}

module.exports = { generateNpc };
