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
  places: 'places.json',
  items: 'items.json',
  species: 'species.json',
  scales: 'scales.json',
};
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const FACTION_EFFECT_FIELD = '.influence';
const GRANT_FACT_HEADS = new Set(['age', 'health', 'stress', 'species', 'skill', 'trait', 'faction-role']);

module.exports = { CATALOG_FILES, DEFAULT_DATA_DIR, FACTION_EFFECT_FIELD, GRANT_FACT_HEADS, ID_RE, SLUG_RE };
