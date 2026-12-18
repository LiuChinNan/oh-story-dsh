'use strict';

/** The schema documents and the shared $ref table the bible modules validate against. */

const fs = require('node:fs');
const path = require('node:path');

const jsonSchema = require('./json-schema.js');

const BIBLE_SCHEMA = 'story-bible/v1';
const OUTPUT_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible-output.schema.json'), 'utf8'));
const CORE_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8'));
const INTIMACY_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'intimacy.module.schema.json'), 'utf8'));
const BIBLE_DEFS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible.schema.json'), 'utf8'));
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')), 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA, 'oh-story/bible/v1': BIBLE_DEFS };
const INDEX_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'setting-index.schema.json'), 'utf8'));

module.exports = { BIBLE_DEFS, BIBLE_SCHEMA, CORE_SCHEMA, INDEX_SCHEMA, INTIMACY_SCHEMA, OUTPUT_SCHEMA, SCHEMA_REFS };
