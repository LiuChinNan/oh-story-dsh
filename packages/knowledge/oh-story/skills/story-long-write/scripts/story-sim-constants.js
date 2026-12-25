'use strict';

/** Constants shared by more than one story-sim module. */

const path = require('node:path');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'references', 'data', 'story-sim');
const CATALOG_FILES = {
  traits: 'traits.json',
  skills: 'skills.json',
  events: 'events.json',
  decisions: 'decisions.json',
  desires: 'desires.json',
  intimacy: 'intimacy-profiles.json',
  calendar: 'calendar.json',
  factions: 'factions.json',
  religions: 'religions.json',
  places: 'places.json',
  items: 'items.json',
  species: 'species.json',
  scales: 'scales.json',
};
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const FACTION_EFFECT_FIELD = '.influence';
const GRANT_FACT_HEADS = new Set(['age', 'health', 'stress', 'species', 'skill', 'trait', 'faction-role']);

const PERSON_REQUIRED_FIELDS = [
  'schema_version', 'character_id', 'character_slug', 'name', 'age', 'dynamic_traits', 'static_traits',
  'health', 'stress', 'relations', 'history',
];

const DYNAMIC_TRAIT_KINDS = new Set(['skill', 'condition', 'job', 'faction-role', 'student', 'region', 'place', 'claim', 'aversion', 'fetish']);

const FACTION_ROLES = new Set(['leader', 'officer', 'member']);

const VISIBILITIES = new Set(['public', 'secret']);

const AWARENESSES = new Set(['known', 'subconscious', 'denied']);

const STUDENT_STAGES = new Set(['high-school', 'university']);

const RELATION_KINDS = ['family', 'romance', 'alliance', 'rivalry', 'mentor', 'debt', 'other'];

const ALLIANCE_KINDS = ['marriage', 'defensive', 'offensive'];

const ROLE_WEIGHT = { leader: 3, officer: 2, member: 1 };

const CHANGE_ACTIONS = new Set(['add', 'set', 'remove']);

module.exports = { ALLIANCE_KINDS, AWARENESSES, CATALOG_FILES, CHANGE_ACTIONS, DEFAULT_DATA_DIR, DYNAMIC_TRAIT_KINDS, FACTION_EFFECT_FIELD, FACTION_ROLES, GRANT_FACT_HEADS, ID_RE, PERSON_REQUIRED_FIELDS, RELATION_KINDS, ROLE_WEIGHT, SLUG_RE, STUDENT_STAGES, VISIBILITIES };
