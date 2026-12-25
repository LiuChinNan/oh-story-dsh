'use strict';

/**
 * Seeded NPC generation. Everything is derived from the catalog and one seed,
 * so the same seed always produces the same person.
 */

const { mintXTag } = require('./x-tag.js');
const { createRng, pick, randInt, shuffle } = require('./story-sim-random.js');
const { ABILITY_NAMES, SimError, isAdultTerm, isInt } = require('./story-sim-utils.js');

const NPC_SURNAMES = ['林', '沈', '顧', '蘇', '江', '陸', '白', '陳', '許', '周'];
const NPC_GIVEN = ['妍', '舟', '澈', '寧', '曦', '遙', '嵐', '祈', '書', '棠', '衡', '雪'];
const SKIN_TONES = ['fair', 'light', 'light_beige', 'beige', 'olive', 'tan', 'bronze'];
const SKIN_TEXTURES = ['smooth', 'fine', 'pored', 'freckled', 'dry', 'dewy'];
const HAIR_COLORS = ['black', 'dark_brown', 'brown', 'light_brown', 'chestnut', 'auburn', 'blonde', 'gray'];
const HAIR_LENGTHS = ['short', 'medium', 'long'];
const HAIR_TEXTURES = ['fine', 'medium', 'coarse', 'wiry'];
const HAIR_STYLES = ['loose', 'straight', 'wavy', 'curly', 'bob', 'ponytail', 'bun'];
const IRIS_COLORS = ['dark_brown', 'brown', 'hazel', 'amber', 'green', 'blue', 'gray'];
const EYE_SHAPES = ['almond', 'round', 'oval', 'hooded', 'upturned', 'downturned'];
const EYE_SIZES = ['small', 'medium', 'large'];
const EYELIDS = ['single', 'double', 'hooded'];
const LASHES = ['sparse', 'short', 'medium', 'long', 'thick', 'curled'];
const BROW_SHAPES = ['straight', 'arched', 'angled', 'rounded', 'sparse', 'thick'];
const FACE_SHAPES = ['oval', 'round', 'square', 'heart', 'diamond', 'oblong'];
const JAWLINES = ['soft', 'defined', 'square', 'pointed', 'round'];
const CHEEKBONES = ['low', 'moderate', 'prominent', 'wide'];
const NOSE_SHAPES = ['straight', 'aquiline', 'snub', 'bulbous', 'hooked', 'upturned', 'downturned', 'wide', 'narrow'];
const LIP_SHAPES = ['thin', 'medium', 'full', 'wide', 'small', 'cupid_bow', 'pouty', 'downturned'];
const EAR_SHAPES = ['small', 'medium', 'large', 'close_set', 'protruding', 'pointed', 'rounded', 'lobed', 'attached', 'free'];
const BUILD_FRAMES = ['petite', 'slim', 'lean', 'average', 'athletic', 'muscular', 'curvy', 'stocky', 'broad', 'heavyset', 'willowy', 'lanky'];
const SHOULDERS = ['narrow', 'average', 'broad', 'sloping', 'square'];
const CHESTS = ['flat', 'average', 'broad', 'barrel'];
const WAIST_HIPS = ['straight', 'defined', 'hourglass', 'pear', 'inverted_triangle', 'apple'];
const MUSCLES = ['low', 'toned', 'athletic', 'muscular', 'soft'];
const POSTURES = ['upright', 'slouched', 'tense', 'relaxed', 'asymmetric', 'forward_shoulders'];
const PROPORTIONS = ['balanced', 'long_legged', 'long_torso', 'short_torso', 'broad_ribcage'];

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
    skin_tone: pick(rng, SKIN_TONES),
    skin_texture: pick(rng, SKIN_TEXTURES),
    hair: {
      color: pick(rng, HAIR_COLORS),
      density: 'moderate',
      distribution: 'uniform',
      trim: 'natural',
      length: pick(rng, HAIR_LENGTHS),
      texture: pick(rng, HAIR_TEXTURES),
      style: pick(rng, HAIR_STYLES),
    },
    facial_hair: {
      color: pick(rng, HAIR_COLORS),
      density: 'moderate',
      distribution: 'uniform',
      trim: 'natural',
      style: pick(rng, ['clean_shaven', 'stubble', 'moustache', 'goatee', 'short_beard', 'full_beard']),
    },
    body_hair: {
      color: pick(rng, HAIR_COLORS),
      density: pick(rng, ['sparse', 'moderate', 'dense']),
      distribution: pick(rng, ['axillary_only', 'sparse_scattered', 'arms_and_legs', 'widespread', 'absent']),
      trim: 'natural',
    },
    eyes: {
      iris_color: pick(rng, IRIS_COLORS),
      size: pick(rng, EYE_SIZES),
      shape: pick(rng, EYE_SHAPES),
      eyelid: pick(rng, EYELIDS),
      lashes: pick(rng, LASHES),
      spacing: 'average',
      tilt: 'neutral',
      brow_shape: pick(rng, BROW_SHAPES),
    },
    face: {
      shape: pick(rng, FACE_SHAPES),
      jawline: pick(rng, JAWLINES),
      cheekbones: pick(rng, CHEEKBONES),
      nose_shape: pick(rng, NOSE_SHAPES),
      lips: pick(rng, LIP_SHAPES),
      ears: pick(rng, EAR_SHAPES),
      symmetry: 'symmetric',
    },
    build: {
      frame: pick(rng, BUILD_FRAMES),
      shoulders: pick(rng, SHOULDERS),
      chest: pick(rng, CHESTS),
      waist_hip_shape: pick(rng, WAIST_HIPS),
      muscle: pick(rng, MUSCLES),
      posture: pick(rng, POSTURES),
      proportion: pick(rng, PROPORTIONS),
    },
    marks: rng() < 0.5 ? [pick(rng, ['左眉疤', '眼角痣', '手腕刺青', '耳後小痣'])] : [],
    bust_cm: randInt(rng, 72, 100),
    waist_cm: randInt(rng, 55, 80),
    hip_cm: randInt(rng, 78, 105),
  };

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
    history: [],
  };
  return state;
}

module.exports = { generateNpc };
