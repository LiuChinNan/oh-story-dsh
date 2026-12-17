#!/usr/bin/env node
'use strict';
/**
 * story-sim.js - validate the CK3-style story simulation data model.
 *
 * The data model lives in references/data/story-sim/:
 *   traits.json, skills.json, events.json, decisions.json, desires.json,
 *   intimacy-profiles.json, calendar.json, factions.json, catalog.schema.json,
 *   character-state.schema.json
 *
 * core.schema.json is the single source of truth for the shared document
 * shapes (catalog envelope and items, person state, intimacy, volume plan,
 * settings log, timeline, candidate, reverse-settings draft, Markdown bridge,
 * and the manuscript boundary); catalog.schema.json and character-state.schema.json
 * are thin $ref documents into it. validateCatalog checks every catalog file
 * against the thin catalog document, resolving the cross-file $ref by $id or
 * relative path.
 *
 * A person state is one character's persistent tracking record, stored at
 * tracking/personal/<x-tag>.json. The model is language-neutral: ids are
 * English snake case, display names may be any language.
 *
 * validate/check-state/catalog only read. npc and plan init/regen/edit write
 * the file named by --out/--file (plan writes are atomic). A write target must
 * stay inside the current working directory; --allow-outside lifts that.
 *
 * CLI:
 *   node story-sim.js validate [--data <dir>] [--json]
 *   node story-sim.js check-state <file-or-dir> [--data <dir>] [--json]
 *   node story-sim.js catalog [--data <dir>] [--json]
 *   node story-sim.js npc [--seed N] [--name 名字] [--age N] [--faction id] [--out <file>]
 *   node story-sim.js plan init --out <file> [--volume N] [--chapters N] [--chapter-start N]
 *   node story-sim.js plan regen --file <file> [--keep 1,3,5] [--seed N] [--states <dir>] [--start-month N]
 *   node story-sim.js plan edit --file <file> --slot N [--event id] [--month N] [--chapter N]
 *   node story-sim.js plan show --file <file> [--json]
 *
 * Exit codes: 0 ok, 1 invalid, 2 usage error.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const layoutLib = require('./layout.js');
const { evaluateGrantCondition, grantConditionFields } = require('./grant-condition.js');
const { isXTagId, mintXTag, XTAG_RE } = require('./x-tag.js');
const { diffFrames, pointKey } = require('./sim-core.js');
const triggerLog = require('./trigger_log.js');

// 卷綱格子可選的觸發點座標；契約與 trigger-record schema 的 TriggerPoint 一致。
const POINT_WHERE = ['chapter-enter', 'scene-enter', 'beat', 'scene-leave', 'chapter-leave'];
const POINT_WITH_ID = new Set(['scene-enter', 'beat', 'scene-leave']);

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'references', 'data', 'story-sim');
const CATALOG_SCHEMA_FILE = 'catalog.schema.json';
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
/** The one adult floor in this file; adult.js owns the cross-skill contract. */
const ADULT_MINIMUM_AGE = 18;
/** An item party is a Ref string; only a character or a faction can hold one. */
const PARTY_REF_RE = /^(character|faction):(.*)$/;

/** Adult terms live in the trait catalog under an `adult:` group. */
function isAdultTerm(trait) {
  return typeof trait?.group === 'string' && trait.group.startsWith('adult:');
}
const MANUSCRIPT_PATH_RE = /(^|\/)(chapters\/[^/]+\.md|manuscript\.md)$/;
const EFFECT_PREFIXES = new Set(['trait', 'skill', 'relation']);
const SCALAR_EFFECTS = new Set(['stress', 'health']);
// 派系效果鍵：faction:<id>.influence。id 是追蹤條目用的派系鍵（也可與 catalog slug 相同）。
const FACTION_EFFECT_FIELD = '.influence';
// 世界觀效果鍵：world:<topic>.<field>。topic 是追蹤條目用的世界觀主題，
// field 只能是字串陣列段落；facts 有結構、由作者手改，不在效果範圍。
const WORLD_EFFECT_FIELDS = new Set(['institutions', 'places', 'costs', 'open_threads']);
const CONDITION_KEYS = new Set([
  'traits_any', 'traits_all', 'traits_none', 'skills_min', 'state_min', 'state_max', 'tracking', 'chapter_min', 'age_min', 'expr',
]);
const STATE_FIELDS = new Set(['stress', 'health']);
const PERSON_REQUIRED_FIELDS = [
  'schema_version', 'character_id', 'character_slug', 'name', 'age', 'dynamic_traits', 'static_traits',
  'health', 'stress', 'relations', 'secrets', 'history',
];
const REQUIREMENT_EXTRA_KEYS = new Set(['characters_min', 'relations_min']);
const COST_KEYS = new Set(['chapter']);

class SimError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SimError';
  }
}

function readJson(file) {
  return fsSafe.readJsonFile(file, '檔案', { ErrorClass: SimError });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return typeof value === 'number' && Number.isInteger(value);
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Minimal JSON Schema check for the story-sim schemas. It supports exactly the
// keywords those schemas use: $ref (local pointers and cross-file $id/relative
// path references), allOf, oneOf, type, const, enum, required, properties,
// additionalProperties, items, minItems, minLength, pattern, minimum and
// maximum. The schemas stay the single source of truth; this evaluator only
// knows how to read them.
// ---------------------------------------------------------------------------

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isSchemaContext(value) {
  return isObject(value) && value.schemaContext === true && value.docs instanceof Map;
}

/** A resolution context: the root schema document plus every schema file seen so far. */
function createSchemaContext(root, options = {}) {
  const context = {
    schemaContext: true,
    root,
    dir: options.dir || DEFAULT_DATA_DIR,
    docs: new Map(),
    fileByDoc: new Map(),
  };
  registerSchemaDoc(context, root, options.file);
  if (isDir(context.dir)) {
    for (const name of fs.readdirSync(context.dir)) {
      if (!name.endsWith('.schema.json')) continue;
      const file = path.join(context.dir, name);
      registerSchemaDoc(context, readSchemaFile(file), file);
    }
  }
  return context;
}

/** A schema context for one data directory, with every sibling module schema registered. */
function createDataSchemaContext(root, file, dir = DEFAULT_DATA_DIR) {
  const context = createSchemaContext(root, { dir, file });
  const parentDir = path.join(dir, '..');
  if (isDir(parentDir)) {
    for (const name of fs.readdirSync(parentDir)) {
      if (!name.endsWith('.schema.json')) continue;
      const sibling = path.join(parentDir, name);
      if (!isFile(sibling)) continue;
      registerSchemaDoc(context, readSchemaFile(sibling), sibling);
    }
  }
  return context;
}

function registerSchemaDoc(context, doc, file) {
  if (!isObject(doc)) return;
  const entry = { doc, file: typeof file === 'string' ? path.resolve(file) : null };
  if (typeof doc.$id === 'string' && doc.$id !== '') context.docs.set(doc.$id, entry);
  if (entry.file) {
    context.docs.set(entry.file, entry);
    context.fileByDoc.set(doc, entry.file);
  }
}

/** Resolve a $ref base against the current document's $id, URL or relative path. */
function schemaUri(base, ref) {
  if (!base) return ref;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) return new URL(ref, base).href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
  return path.posix.normalize(path.posix.join(path.posix.dirname(base), ref));
}

function readSchemaFile(file) {
  try {
    return readJson(file);
  } catch {
    return null;
  }
}

/**
 * Resolve one $ref to { schema, doc }. A broken reference is reported as an
 * error at `where` instead of throwing, so validation keeps its location.
 */
function resolveRefTarget(ref, context, doc, where, errors) {
  if (typeof ref !== 'string' || ref === '') {
    collect(errors, 'schema-ref', where, '不支援的 $ref：' + String(ref));
    return null;
  }
  const hash = ref.indexOf('#');
  const uriPart = hash === -1 ? ref : ref.slice(0, hash);
  const pointer = hash === -1 ? '' : ref.slice(hash + 1);
  let targetDoc = doc;
  if (uriPart !== '') {
    const base = isObject(doc) && typeof doc.$id === 'string' ? doc.$id : '';
    const uri = schemaUri(base, uriPart);
    let entry = context.docs.get(uriPart) || context.docs.get(uri);
    if (!entry) {
      const currentFile = isObject(doc) ? context.fileByDoc.get(doc) : null;
      const file = currentFile
        ? path.resolve(path.dirname(currentFile), uriPart)
        : path.resolve(context.dir, uriPart);
      if (isFile(file)) {
        const loaded = readSchemaFile(file);
        registerSchemaDoc(context, loaded, file);
        entry = context.docs.get(uri) || (loaded ? { doc: loaded, file } : undefined);
      }
    }
    if (!entry) {
      collect(errors, 'schema-ref', where, '無法解析 $ref：' + ref);
      return null;
    }
    targetDoc = entry.doc;
  }
  if (pointer === '' || pointer === '/') return { schema: targetDoc, doc: targetDoc };
  if (!pointer.startsWith('/')) {
    collect(errors, 'schema-ref', where, '不支援的 $ref：' + ref);
    return null;
  }
  let node = targetDoc;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !(key in node)) {
      collect(errors, 'schema-ref', where, '無法解析 $ref：' + ref);
      return null;
    }
    node = node[key];
  }
  return { schema: node, doc: targetDoc };
}

function hasSchemaType(value, type) {
  if (Array.isArray(type)) return type.some((item) => hasSchemaType(value, item));
  switch (type) {
    case 'object': return isObject(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'integer': return isInt(value);
    case 'number': return typeof value === 'number';
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

/** The kind a oneOf branch is for, so a wrong-shaped doc reports its own errors. */
function branchKind(schema, context, doc) {
  let node = schema;
  let current = doc;
  const seen = new Set();
  while (isObject(node) && node.$ref !== undefined) {
    if (seen.has(node.$ref)) return undefined;
    seen.add(node.$ref);
    const target = resolveRefTarget(node.$ref, context, current, '', []);
    if (!target) return undefined;
    node = target.schema;
    current = target.doc;
  }
  if (isObject(node) && isObject(node.properties) && isObject(node.properties.kind)) {
    return node.properties.kind.const;
  }
  return undefined;
}

function checkSchema(value, schema, context, where, errors) {
  const ctx = isSchemaContext(context) ? context : createSchemaContext(context);
  checkSchemaDoc(value, schema, ctx, ctx.root, where, errors);
}

function checkSchemaDoc(value, schema, context, doc, where, errors) {
  if (!isObject(schema)) return;
  if (schema.$ref !== undefined) {
    const target = resolveRefTarget(schema.$ref, context, doc, where, errors);
    if (target) checkSchemaDoc(value, target.schema, context, target.doc, where, errors);
  }
  for (const sub of schema.allOf || []) {
    checkSchemaDoc(value, sub, context, doc, where, errors);
  }
  if (Array.isArray(schema.oneOf)) {
    const branchErrors = schema.oneOf.map((sub) => {
      const scratch = [];
      checkSchemaDoc(value, sub, context, doc, where, scratch);
      return scratch;
    });
    const matches = branchErrors.filter((scratch) => scratch.length === 0).length;
    if (matches !== 1) {
      collect(errors, 'schema', where, '必須剛好符合一種資料型別，實際符合 ' + matches + ' 種');
      if (matches === 0 && isObject(value)) {
        const index = schema.oneOf.findIndex((sub) => branchKind(sub, context, doc) === value.kind);
        if (index !== -1) errors.push(...branchErrors[index]);
      }
    }
  }
  if (schema.const !== undefined && !sameJson(value, schema.const)) {
    collect(errors, 'schema', where, '必須是 ' + JSON.stringify(schema.const));
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => sameJson(item, value))) {
    collect(errors, 'schema', where, '必須是 ' + schema.enum.join('、') + ' 之一');
  }
  if (schema.type !== undefined) {
    if (!hasSchemaType(value, schema.type)) {
      collect(errors, 'schema', where, '型別必須是 ' + schema.type);
      return;
    }
  }
  if (typeof value === 'string') {
    if (isInt(schema.minLength) && value.length < schema.minLength) {
      collect(errors, 'schema', where, '長度至少 ' + schema.minLength);
    }
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) {
      collect(errors, 'schema', where, '不符合格式 ' + schema.pattern);
    }
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      collect(errors, 'schema', where, '必須 >= ' + schema.minimum);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      collect(errors, 'schema', where, '必須 <= ' + schema.maximum);
    }
  }
  if (Array.isArray(value)) {
    if (isInt(schema.minItems) && value.length < schema.minItems) {
      collect(errors, 'schema', where, '至少需要 ' + schema.minItems + ' 筆');
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) => checkSchemaDoc(item, schema.items, context, doc, where + '[' + index + ']', errors));
    }
  }
  if (isObject(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) collect(errors, 'schema', where, '缺少必填欄位：' + key);
    }
    const properties = isObject(schema.properties) ? schema.properties : {};
    for (const [key, item] of Object.entries(value)) {
      if (properties[key] !== undefined) {
        checkSchemaDoc(item, properties[key], context, doc, where + '.' + key, errors);
      } else if (schema.additionalProperties === false) {
        collect(errors, 'schema', where, '多餘欄位：' + key);
      } else if (isObject(schema.additionalProperties)) {
        checkSchemaDoc(item, schema.additionalProperties, context, doc, where + '.' + key, errors);
      }
    }
  }
}

/** Deep-merge one catalog item: the book wins per field, nested objects merge, arrays replace. */
function mergeCatalogItem(base, extra) {
  if (!isObject(base) || !isObject(extra)) return extra;
  const merged = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    merged[key] = isObject(value) && isObject(base[key]) && !Array.isArray(value)
      ? mergeCatalogItem(base[key], value)
      : value;
  }
  return merged;
}

/**
 * Merge one book catalog document over a bundled one. Arrays of objects with a
 * string id merge by id (a book item deep-merges over the default with the same
 * id, new items append); every other value from the book document wins.
 */
function mergeCatalogDocs(base, extra) {
  const removeIds = extra.remove_id_list;
  if (removeIds !== undefined && !Array.isArray(removeIds)) {
    throw new SimError('remove_id_list 必須是 id 陣列');
  }
  const merged = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (key === 'remove_id_list') continue;
    merged[key] = value;
    if (!Array.isArray(value) || !Array.isArray(base[key])) continue;
    const keyed = (list) => list.every((item) => isObject(item) && typeof item.id === 'string');
    if (!keyed(value) || !keyed(base[key])) continue;
    const list = base[key].slice();
    const index = new Map(list.map((item, position) => [item.id, position]));
    for (const item of value) {
      if (index.has(item.id)) list[index.get(item.id)] = mergeCatalogItem(list[index.get(item.id)], item);
      else {
        index.set(item.id, list.length);
        list.push(item);
      }
    }
    merged[key] = list;
  }
  const seen = new Set();
  for (const id of removeIds || []) {
    if (typeof id !== 'string' || !id.trim()) throw new SimError('remove_id_list 只能放 id 字串');
    if (seen.has(id)) throw new SimError('remove_id_list 重複：' + id);
    seen.add(id);
    const matches = Object.entries(merged)
      .filter(([, list]) => Array.isArray(list)
        && list.every((item) => isObject(item) && typeof item.id === 'string')
        && list.some((item) => item.id === id))
      .map(([field]) => field);
    if (!matches.length) throw new SimError('remove_id_list 指向不存在的 id：' + id);
    if (matches.length > 1) throw new SimError('remove_id_list 的 id 同時出現在多個清單：' + id + '（' + matches.join('、') + '）');
    const [field] = matches;
    if (Array.isArray(extra[field]) && extra[field].some((item) => isObject(item) && item.id === id)) {
      throw new SimError('remove_id_list 與同檔覆蓋衝突：' + field + '/' + id);
    }
    merged[field] = merged[field].filter((item) => item.id !== id);
  }
  return merged;
}

/** The per-book catalog folder; files there use the same names as the bundled ones. */
function bookCatalogDir(bookDir) {
  return path.join(bookDir, '.story', 'story-sim');
}

/**
 * Load the catalog, layering per-book documents over the bundled defaults.
 * `layers` are catalog directories; a missing file in a layer is skipped.
 */
function loadCatalog(dataDir = DEFAULT_DATA_DIR, layers = []) {
  if (!isDir(dataDir)) {
    throw new SimError('資料目錄不存在：' + dataDir);
  }
  const docs = {};
  for (const [key, name] of Object.entries(CATALOG_FILES)) {
    let doc = readJson(path.join(dataDir, name));
    for (const layer of layers) {
      const file = path.join(layer, name);
      if (fs.existsSync(file)) doc = mergeCatalogDocs(doc, readJson(file));
    }
    docs[key] = doc;
  }
  const catalog = {
    dataDir,
    layers,
    docs,
    schema: readJson(path.join(dataDir, CATALOG_SCHEMA_FILE)),
    traits: Array.isArray(docs.traits.traits) ? docs.traits.traits : [],
    skills: Array.isArray(docs.skills.skills) ? docs.skills.skills : [],
    events: Array.isArray(docs.events.events) ? docs.events.events : [],
    decisions: Array.isArray(docs.decisions.decisions) ? docs.decisions.decisions : [],
  };
  catalog.traitIds = new Set(catalog.traits.map((item) => item.id));
  catalog.skillIds = new Set(catalog.skills.map((item) => item.id));
  catalog.skillById = new Map(catalog.skills.map((item) => [item.id, item]));
  catalog.eventIds = new Set(catalog.events.map((item) => item.id));
  catalog.decisionIds = new Set(catalog.decisions.map((item) => item.id));
  catalog.traitById = new Map(catalog.traits.map((item) => [item.id, item]));
  catalog.eventById = new Map(catalog.events.map((item) => [item.id, item]));
  catalog.event_tags = new Set(
    catalog.events.flatMap((item) => (Array.isArray(item.tags) ? item.tags : [])),
  );
  catalog.desires = Array.isArray(docs.desires.desires) ? docs.desires.desires : [];
  catalog.intimacy = Array.isArray(docs.intimacy.profiles) ? docs.intimacy.profiles : [];
  catalog.calendar = Array.isArray(docs.calendar.events) ? docs.calendar.events : [];
  catalog.factions = Array.isArray(docs.factions.factions) ? docs.factions.factions : [];
  catalog.places = Array.isArray(docs.places.places) ? docs.places.places : [];
  catalog.items = Array.isArray(docs.items.items) ? docs.items.items : [];
  catalog.species = Array.isArray(docs.species.species) ? docs.species.species : [];
  catalog.scales = Array.isArray(docs.scales.scales) ? docs.scales.scales : [];
  catalog.scaleById = new Map(catalog.scales.map((item) => [item.id, item]));
  catalog.desireIds = new Set(catalog.desires.map((item) => item.id));
  catalog.intimacyIds = new Set(catalog.intimacy.map((item) => item.id));
  catalog.intimacyAxes = Array.isArray(docs.intimacy.axes) ? docs.intimacy.axes : [];
  catalog.intimacyAxisIds = new Set(catalog.intimacyAxes.map((item) => item.id));
  catalog.calendarIds = new Set(catalog.calendar.map((item) => item.id));
  catalog.factionIds = new Set(catalog.factions.map((item) => item.id));
  catalog.placeIds = new Set(catalog.places.map((item) => item.id));
  catalog.itemIds = new Set(catalog.items.map((item) => item.id));
  catalog.speciesById = new Map(catalog.species.map((item) => [item.id, item]));
  catalog.desireById = new Map(catalog.desires.map((item) => [item.id, item]));
  catalog.calendarById = new Map(catalog.calendar.map((item) => [item.id, item]));
  catalog.factionById = new Map(catalog.factions.map((item) => [item.id, item]));
  catalog.factionBySlug = new Map(catalog.factions.map((item) => [item.slug, item]));
  return catalog;
}

function collect(report, code, where, message) {
  report.push({ code, where, message });
}

function checkUniqueIds(items, label, errors) {
  const seen = new Map();
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string') {
      collect(errors, 'schema', label, '每一筆都必須是物件且有字串 id');
      continue;
    }
    if (!ID_RE.test(item.id)) {
      collect(errors, 'schema', label + '/' + item.id, 'id 只允許小寫英數與連字號');
    }
    if (seen.has(item.id)) {
      collect(errors, 'duplicate-id', label + '/' + item.id, 'id 重複');
    }
    seen.set(item.id, item);
  }
}

function validateTraits(catalog, errors, warnings) {
  for (const trait of catalog.traits) {
    const where = 'traits/' + (trait.id || '?');
    if (typeof trait.name !== 'string' || !trait.name.trim()) {
      collect(errors, 'schema', where, '缺少 name');
    }
    if (typeof trait.group !== 'string' || !trait.group.trim()) {
      collect(errors, 'schema', where, '缺少 group');
    }
    if (trait.opposite !== undefined) {
      if (!catalog.traitIds.has(trait.opposite)) {
        collect(errors, 'unknown-ref', where, 'opposite 指向不存在的特質：' + trait.opposite);
      } else if (trait.opposite === trait.id) {
        collect(errors, 'schema', where, 'opposite 不能是自己');
      } else {
        const other = catalog.traitById.get(trait.opposite);
        if (other && other.opposite !== trait.id) {
          collect(errors, 'asymmetry', where, 'opposite 不對稱：' + trait.opposite + ' 的 opposite 是 ' + other.opposite);
        }
      }
    }
    validateEffects(trait.effects, catalog, where + '.effects', errors);
  }
}

function validateSkills(catalog, errors) {
  const names = new Map();
  for (const skill of catalog.skills) {
    const where = 'skills/' + (skill.id || '?');
    if (typeof skill.name !== 'string' || !skill.name.trim()) {
      collect(errors, 'schema', where, '缺少 name');
    } else if (names.has(skill.name)) {
      collect(errors, 'duplicate-name', where, 'name 與 ' + names.get(skill.name) + ' 重複');
    } else {
      names.set(skill.name, skill.id);
    }
    if (!SKILL_GROUPS.has(skill.group)) {
      collect(errors, 'schema', where, 'group 必須是 social、combat、knowledge 或 survival');
    }
    if (!Array.isArray(skill.levels) || skill.levels.length === 0) {
      collect(errors, 'schema', where, 'levels 必須是非空陣列');
      continue;
    }
    const levels = new Set();
    for (const item of skill.levels) {
      if (!isObject(item)) {
        collect(errors, 'schema', where + '.levels', '每一項都必須是物件');
        continue;
      }
      if (!isInt(item.level) || item.level < 1) {
        collect(errors, 'schema', where + '.levels', 'level 必須是 >= 1 的整數');
      } else if (levels.has(item.level)) {
        collect(errors, 'duplicate', where + '.levels', 'level 重複：' + item.level);
      } else {
        levels.add(item.level);
      }
      if (typeof item.effect !== 'string' || !item.effect.trim()) {
        collect(errors, 'schema', where + '.levels', 'effect 必須是非空字串');
      }
    }
    for (let level = 1; level <= levels.size; level += 1) {
      if (!levels.has(level)) collect(errors, 'schema', where + '.levels', 'level 必須從 1 連續遞增，缺 ' + level);
    }
  }
}

function validateConditions(conditions, catalog, where, errors, allowedExtras = new Set()) {
  if (conditions === undefined) return;
  if (!isObject(conditions)) {
    collect(errors, 'schema', where, 'conditions 必須是物件');
    return;
  }
  for (const [key, value] of Object.entries(conditions)) {
    if (!CONDITION_KEYS.has(key) && !allowedExtras.has(key)) {
      collect(errors, 'unknown-condition', where, '未知條件：' + key);
      continue;
    }
    if (key === 'chapter_min') {
      if (!isInt(value) || value < 1) collect(errors, 'schema', where, 'chapter_min 必須是 >= 1 的整數');
    } else if (key === 'age_min') {
      if (!isInt(value) || value < 0 || value > 200) collect(errors, 'schema', where, 'age_min 必須是 0..200 的整數');
    } else if (key === 'traits_any' || key === 'traits_all' || key === 'traits_none') {
      if (!Array.isArray(value)) {
        collect(errors, 'schema', where, key + ' 必須是陣列');
        continue;
      }
      for (const id of value) {
        if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where, key + ' 指向不存在的特質：' + id);
      }
    } else if (key === 'skills_min') {
      if (!isObject(value)) {
        collect(errors, 'schema', where, 'skills_min 必須是物件');
        continue;
      }
      for (const [id, min] of Object.entries(value)) {
        if (!catalog.skillIds.has(id)) collect(errors, 'unknown-ref', where, 'skills_min 指向不存在的技能：' + id);
        if (!isInt(min) || min < 0) collect(errors, 'schema', where, 'skills_min.' + id + ' 必須是非負整數');
      }
    } else if (key === 'state_min' || key === 'state_max') {
      if (!isObject(value)) {
        collect(errors, 'schema', where, key + ' 必須是物件');
        continue;
      }
      for (const [field, amount] of Object.entries(value)) {
        if (!STATE_FIELDS.has(field)) collect(errors, 'unknown-ref', where, key + ' 未知狀態欄位：' + field);
        if (!isInt(amount) || amount < 0 || amount > 100) collect(errors, 'schema', where, key + '.' + field + ' 必須是 0..100 的整數');
      }
    } else if (key === 'tracking') {
      if (!isObject(value)) {
        collect(errors, 'schema', where, 'tracking 必須是物件');
        continue;
      }
      for (const [name, amount] of Object.entries(value)) {
        if (!name.trim()) collect(errors, 'schema', where, 'tracking 的鍵不能是空字串');
        if (typeof amount !== 'number') collect(errors, 'schema', where, 'tracking.' + name + ' 必須是數字');
      }
    } else if (key === 'characters_min' || key === 'relations_min') {
      if (!isInt(value) || value < 1) collect(errors, 'schema', where, key + ' 必須是 >= 1 的整數');
    } else if (key === 'expr') {
      validateConditionFacts(value, catalog, where, errors);
    }
  }
}

function splitEffectKey(key) {
  const index = key.indexOf(':');
  if (index === -1) return { kind: key, name: null };
  return { kind: key.slice(0, index), name: key.slice(index + 1) };
}

/** Read one effect value into {chance, op, amount} or {chance, op, min, max}; report bad shapes. */
function readEffectValue(raw, where, errors) {
  if (isInt(raw)) return { op: 'add', amount: raw };
  if (!isObject(raw)) {
    collect(errors, 'schema', where, '效果值必須是整數或 {amount, chance, min, max} 物件');
    return null;
  }
  if (raw.chance !== undefined && (!isInt(raw.chance) || raw.chance < 0 || raw.chance > 100)) {
    collect(errors, 'schema', where, 'chance 必須是 0..100 的整數');
  }
  if (raw.op !== undefined && !['add', 'set'].includes(raw.op)) {
    collect(errors, 'schema', where, 'op 必須是 add 或 set');
  }
  const op = raw.op || 'add';
  if (raw.min !== undefined || raw.max !== undefined) {
    if (!isInt(raw.min) || !isInt(raw.max) || raw.min > raw.max) {
      collect(errors, 'schema', where, 'min 與 max 必須是整數，且 min <= max');
      return null;
    }
    return { chance: raw.chance, op, min: raw.min, max: raw.max };
  }
  if (!isInt(raw.amount)) {
    collect(errors, 'schema', where, '物件效果需要整數 amount，或 min 與 max');
    return null;
  }
  return { chance: raw.chance, op, amount: raw.amount };
}

/**
 * world:<topic>.<field> 的鍵與值形状：值是字串（新增條目）或
 * {op: add|remove, value, chance?}；其他一律走未知效果／schema 錯誤路徑。
 */
function validateWorldEffect(raw, name, where, errors) {
  const dot = typeof name === 'string' ? name.lastIndexOf('.') : -1;
  const topic = dot > 0 ? name.slice(0, dot) : '';
  const field = dot > 0 ? name.slice(dot + 1) : '';
  if (!topic || !WORLD_EFFECT_FIELDS.has(field)) {
    collect(errors, 'unknown-effect', where,
      '世界觀效果只支援 world:<主題>.' + [...WORLD_EFFECT_FIELDS].join('|') + '：' + where.split('.').slice(-2).join('.'));
    return;
  }
  if (typeof raw === 'string') {
    if (!raw.trim()) collect(errors, 'schema', where, '世界觀效果的條目不能是空字串');
    return;
  }
  if (!isObject(raw)) {
    collect(errors, 'schema', where, '世界觀效果值必須是字串或 {op, value, chance?} 物件');
    return;
  }
  const unknown = Object.keys(raw).filter((k) => k !== 'op' && k !== 'value' && k !== 'chance');
  if (unknown.length) collect(errors, 'schema', where, '世界觀效果含不支援欄位：' + unknown.join('、'));
  if (typeof raw.value !== 'string' || !raw.value.trim()) collect(errors, 'schema', where, '世界觀效果需要非空字串 value');
  if (raw.op !== undefined && !['add', 'remove'].includes(raw.op)) collect(errors, 'schema', where, 'op 必須是 add 或 remove');
  if (raw.chance !== undefined && (!isInt(raw.chance) || raw.chance < 0 || raw.chance > 100)) {
    collect(errors, 'schema', where, 'chance 必須是 0..100 的整數');
  }
}

function validateEffects(effects, catalog, where, errors) {
  if (effects === undefined) return;
  if (!isObject(effects)) {
    collect(errors, 'schema', where, 'effects 必須是物件');
    return;
  }
  for (const [key, raw] of Object.entries(effects)) {
    const split = splitEffectKey(key);
    if (split.kind === 'world' && typeof split.name === 'string' && split.name) {
      validateWorldEffect(raw, split.name, where + '.' + key, errors);
      continue;
    }
    if (readEffectValue(raw, where + '.' + key, errors) === null) continue;
    const { kind, name } = split;
    if (kind === 'step') {
      if (!name || !catalog.scaleById.has(name)) collect(errors, 'unknown-ref', where, '未知尺度：' + name);
    } else if (kind === 'ability') {
      if (!name || !ID_RE.test(name)) collect(errors, 'schema', where, 'ability 需要小寫 id：' + name);
    } else if (kind === 'trait') {
      if (!catalog.traitIds.has(name)) collect(errors, 'unknown-ref', where, '未知特質：' + name);
    } else if (kind === 'skill') {
      if (!catalog.skillIds.has(name)) collect(errors, 'unknown-ref', where, '未知技能：' + name);
    } else if (kind === 'relation') {
      if (!name || !SLUG_RE.test(name)) collect(errors, 'schema', where, 'relation 目標必須是小寫 slug：' + name);
    } else if (kind === 'faction') {
      // 第一片只開 influence；其他派系欄位一律走未知效果錯誤路徑。
      const factionTarget = key.slice('faction:'.length);
      if (!factionTarget.endsWith(FACTION_EFFECT_FIELD) || !factionTarget.slice(0, -FACTION_EFFECT_FIELD.length)) {
        collect(errors, 'unknown-effect', where, '派系效果目前只支援 faction:<id>.influence：' + key);
      }
    } else if (kind === 'event') {
      if (!name || !ID_RE.test(name)) {
        collect(errors, 'schema', where, 'event 標籤必須是小寫 id：' + name);
      } else if (!catalog.event_tags.has(name)) {
        collect(errors, 'unknown-ref', where, 'event 標籤沒有任何事件使用：' + name);
      }
    } else if (SCALAR_EFFECTS.has(kind) && name === null) {
      // stress / health
    } else {
      collect(errors, 'unknown-effect', where, '未知效果：' + key);
    }
  }
}

function validateEvents(catalog, errors, warnings) {
  for (const event of catalog.events) {
    const where = 'events/' + (event.id || '?');
    if (typeof event.name !== 'string' || !event.name.trim()) {
      collect(errors, 'schema', where, '缺少 name');
    }
    if (!isInt(event.weight) || event.weight <= 0) {
      collect(errors, 'schema', where, 'weight 必須是正整數');
    }
    if (event.tags !== undefined) {
      if (!Array.isArray(event.tags) || event.tags.some((tag) => typeof tag !== 'string' || !ID_RE.test(tag))) {
        collect(errors, 'schema', where, 'tags 必須是小寫 id 的陣列');
      }
    }
    validateConditions(event.conditions, catalog, where + '.conditions', errors);
    if (!Array.isArray(event.options) || event.options.length === 0) {
      collect(errors, 'schema', where, '至少需要一個 option');
      continue;
    }
    const optionIds = new Set();
    for (const option of event.options) {
      const optWhere = where + '.options/' + (option && option.id ? option.id : '?');
      if (!isObject(option) || typeof option.id !== 'string' || !ID_RE.test(option.id)) {
        collect(errors, 'schema', optWhere, 'option 需要小寫 id');
        continue;
      }
      if (optionIds.has(option.id)) collect(errors, 'duplicate-id', optWhere, 'option id 重複');
      optionIds.add(option.id);
      if (typeof option.name !== 'string' || !option.name.trim()) {
        collect(errors, 'schema', optWhere, '缺少 name');
      }
      validateEffects(option.effects, catalog, optWhere + '.effects', errors);
    }
  }
}

function validateDecisions(catalog, errors) {
  for (const decision of catalog.decisions) {
    const where = 'decisions/' + (decision.id || '?');
    if (typeof decision.name !== 'string' || !decision.name.trim()) {
      collect(errors, 'schema', where, '缺少 name');
    }
    validateConditions(decision.requirements, catalog, where + '.requirements', errors, REQUIREMENT_EXTRA_KEYS);
    if (decision.cost !== undefined) {
      if (!isObject(decision.cost)) {
        collect(errors, 'schema', where, 'cost 必須是物件');
      } else {
        for (const [key, value] of Object.entries(decision.cost)) {
          const { kind, name } = splitEffectKey(key);
          if (!COST_KEYS.has(kind)) {
            collect(errors, 'unknown-cost', where, '未知成本：' + key);
          }
          if (!isInt(value) || value < 0) collect(errors, 'schema', where, 'cost.' + key + ' 必須是非負整數');
        }
      }
    }
    validateEffects(decision.effects, catalog, where + '.effects', errors);
    if (decision.cooldown !== undefined && (!isInt(decision.cooldown) || decision.cooldown < 0)) {
      collect(errors, 'schema', where, 'cooldown 必須是非負整數');
    }
  }
}

function referencedIds(catalog) {
  const traits = new Set();
  const skills = new Set();
  const addEffects = (effects) => {
    for (const key of Object.keys(effects || {})) {
      const { kind, name } = splitEffectKey(key);
      if (kind === 'trait') traits.add(name);
      if (kind === 'skill') skills.add(name);
    }
  };
  const addConditions = (conditions) => {
    if (!isObject(conditions)) return;
    for (const key of ['traits_any', 'traits_all', 'traits_none']) {
      for (const id of conditions[key] || []) traits.add(id);
    }
    for (const id of Object.keys(conditions.skills_min || {})) skills.add(id);
  };
  for (const event of catalog.events) {
    addConditions(event.conditions);
    for (const option of event.options || []) addEffects(option.effects);
  }
  for (const decision of catalog.decisions) {
    addConditions(decision.requirements);
    addEffects(decision.effects);
  }
  return { traits, skills };
}

function validateDesires(catalog, errors) {
  for (const desire of catalog.desires) {
    const where = 'desires/' + (desire.id || '?');
    if (typeof desire.name !== 'string' || !desire.name.trim()) collect(errors, 'schema', where, '缺少 name');
    if (!Array.isArray(desire.related_traits)) {
      collect(errors, 'schema', where, 'related_traits 必須是陣列');
    } else {
      for (const id of desire.related_traits) {
        if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where, '未知特質：' + id);
      }
    }
    if (!Array.isArray(desire.event_tags)) {
      collect(errors, 'schema', where, 'event_tags 必須是陣列');
    } else {
      for (const tag of desire.event_tags) {
        if (!catalog.event_tags.has(tag)) collect(errors, 'unknown-ref', where, '未知事件標籤：' + tag);
      }
    }
  }
}

function validateIntimacy(catalog, errors) {
  if (catalog.docs.intimacy.adult_only !== true) {
    collect(errors, 'schema', 'intimacy-profiles.json', 'adult_only 必須是 true');
  }
  for (const axis of catalog.intimacyAxes) {
    const where = 'intimacy/axes/' + (axis.id || '?');
    if (typeof axis.name !== 'string' || !axis.name.trim()) collect(errors, 'schema', where, '缺少 name');
    if (typeof axis.description !== 'string' || !axis.description.trim()) collect(errors, 'schema', where, '缺少 description');
  }
  for (const profile of catalog.intimacy) {
    const where = 'intimacy/' + (profile.id || '?');
    if (typeof profile.name !== 'string' || !profile.name.trim()) collect(errors, 'schema', where, '缺少 name');
    if (!Array.isArray(profile.desires)) {
      collect(errors, 'schema', where, 'desires 必須是陣列');
    } else {
      for (const id of profile.desires) {
        if (!catalog.desireIds.has(id)) collect(errors, 'unknown-ref', where, '未知欲望：' + id);
      }
    }
  }
}

function validateCalendar(catalog, errors, warnings) {
  for (const event of catalog.calendar) {
    const where = 'calendar/' + (event.id || '?');
    if (typeof event.name !== 'string' || !event.name.trim()) collect(errors, 'schema', where, '缺少 name');
    if (event.kind === 'fixed') {
      if (!isInt(event.month) || event.month < 1 || event.month > 12) {
        collect(errors, 'schema', where, 'fixed 事件需要 1..12 的 month');
      }
      if (event.day !== undefined && (!isInt(event.day) || event.day < 1 || event.day > 31)) {
        collect(errors, 'schema', where, 'day 必須是 1..31');
      }
    } else if (event.kind === 'flexible') {
      const window = event.window;
      if (!isObject(window)) {
        collect(errors, 'schema', where, 'flexible 事件需要 window');
      } else {
        for (const field of ['month_start', 'month_end']) {
          if (!isInt(window[field]) || window[field] < 1 || window[field] > 12) {
            collect(errors, 'schema', where, 'window.' + field + ' 必須是 1..12');
          }
        }
        if (isInt(window.month_start) && isInt(window.month_end) && window.month_start > window.month_end) {
          collect(errors, 'schema', where, 'window.month_start 不能大於 month_end');
        }
      }
    } else {
      collect(errors, 'schema', where, 'kind 必須是 fixed 或 flexible');
    }
    for (const tag of event.tags || []) {
      if (!catalog.event_tags.has(tag)) collect(warnings, 'unknown-tag', where, '事件標籤沒有對應事件：' + tag);
    }
    for (const id of event.desires || []) {
      if (!catalog.desireIds.has(id)) collect(errors, 'unknown-ref', where, '未知欲望：' + id);
    }
  }
}

function validateCatalog(catalog) {
  const errors = [];
  const warnings = [];

  if (!isObject(catalog.schema)) {
    collect(errors, 'schema', CATALOG_SCHEMA_FILE, '必須是 JSON 物件');
  } else {
    const context = createDataSchemaContext(
      catalog.schema,
      path.join(catalog.dataDir, CATALOG_SCHEMA_FILE),
      catalog.dataDir,
    );
    for (const [key, doc] of Object.entries(catalog.docs)) {
      checkSchema(doc, catalog.schema, context, CATALOG_FILES[key], errors);
    }
  }

  checkUniqueIds(catalog.traits, 'traits', errors);
  checkUniqueIds(catalog.skills, 'skills', errors);
  checkUniqueIds(catalog.events, 'events', errors);
  checkUniqueIds(catalog.decisions, 'decisions', errors);
  checkUniqueIds(catalog.places, 'places', errors);
  checkUniqueIds(catalog.items, 'items', errors);
  checkUniqueIds(catalog.species, 'species', errors);

  validateTraits(catalog, errors, warnings);
  validateSkills(catalog, errors);
  validateEvents(catalog, errors, warnings);
  validateDecisions(catalog, errors);
  validateDesires(catalog, errors);
  validateIntimacy(catalog, errors);
  validateCalendar(catalog, errors, warnings);
  validatePlaces(catalog, errors);
  validateItems(catalog, errors);
  validateSpecies(catalog, errors);
  validateFactions(catalog, errors);
  validateScales(catalog, errors);

  const used = referencedIds(catalog);
  for (const trait of catalog.traits) {
    if (trait.group === '美德' || trait.group === '惡行') continue;
    // Adult terms are vocabulary for chapter-card term_id, not event-driven traits.
    if (isAdultTerm(trait)) continue;
    if (!used.traits.has(trait.id)) collect(warnings, 'unused', 'traits/' + trait.id, '沒有任何事件或決策引用');
  }
  for (const skill of catalog.skills) {
    if (!used.skills.has(skill.id)) collect(warnings, 'unused', 'skills/' + skill.id, '沒有任何事件或決策引用');
  }

  return {
    errors,
    warnings,
    counts: {
      traits: catalog.traits.length,
      skills: catalog.skills.length,
      events: catalog.events.length,
      decisions: catalog.decisions.length,
    },
  };
}

const ABILITY_NAMES = ['social', 'combat', 'craft', 'insight', 'lore', 'vigor'];
const SKILL_GROUPS = new Set(['social', 'combat', 'knowledge', 'survival']);
const DYNAMIC_TRAIT_KINDS = new Set(['skill', 'condition', 'job', 'faction-role', 'student', 'region', 'place', 'claim', 'aversion', 'fetish']);
const FACTION_ROLES = new Set(['leader', 'officer', 'member']);
const VISIBILITIES = new Set(['public', 'secret']);
const AWARENESSES = new Set(['known', 'subconscious', 'denied']);
const STUDENT_STAGES = new Set(['high-school', 'university']);
const RELATION_KINDS = ['family', 'romance', 'alliance', 'rivalry', 'mentor', 'debt', 'other'];
const ALLIANCE_KINDS = ['marriage', 'defensive', 'offensive'];
const TERRAINS = new Set([
  'plains', 'sea', 'coastal-sea', 'farmlands', 'hills', 'mountains', 'desert', 'desert-mountains',
  'oasis', 'jungle', 'forest', 'taiga', 'wetlands', 'steppe', 'floodplains', 'drylands', 'terraced-hills',
]);

/** Place memory: terrain vocabulary plus bounded attributes. */
function validatePlaces(catalog, errors) {
  for (const place of catalog.places) {
    const where = 'places/' + place.id;
    if (!TERRAINS.has(place.terrain)) {
      collect(errors, 'unknown-ref', where, '未知地形：' + place.terrain);
    }
    if (place.attributes === undefined) continue;
    if (!isObject(place.attributes)) {
      collect(errors, 'schema', where + '.attributes', '必須是物件');
      continue;
    }
    for (const field of ['travel_danger', 'fertility', 'supply_limit']) {
      const value = place.attributes[field];
      if (value !== undefined && (!isInt(value) || value < 0 || value > 100)) {
        collect(errors, 'schema', where + '.attributes.' + field, '必須是 0..100 的整數');
      }
    }
  }
  for (const place of catalog.places) {
    const where = 'places/' + place.id;
    if (place.parent === undefined || place.parent === null) continue;
    if (!catalog.placeIds.has(place.parent)) {
      collect(errors, 'unknown-ref', where, '上層地點不存在：' + place.parent);
      continue;
    }
    if (place.parent === place.id) {
      collect(errors, 'cycle', where, '上層地點不能是自己');
      continue;
    }
    const seen = new Set([place.id]);
    let current = place.parent;
    while (current) {
      if (seen.has(current)) {
        collect(errors, 'cycle', where, '地點階層有循環：' + current);
        break;
      }
      seen.add(current);
      const next = catalog.places.find((item) => item.id === current);
      current = next && next.parent ? next.parent : null;
    }
  }
}

/**
 * An item party is a Ref string: character:<id>，id 是角色條目名 or faction:<x-tag>.
 * Returns { kind, id }, or null when the value is not such a string
 * (the old {kind, id} object is not accepted any more).
 */
function parsePartyRef(value) {
  if (typeof value !== 'string') return null;
  const match = PARTY_REF_RE.exec(value);
  if (match === null) return null;
  return { kind: match[1], id: match[2] };
}

function validateItemParty(item, field, catalog, errors, where) {
  const value = item[field];
  if (value === undefined) return;
  if (typeof value !== 'string') {
    collect(errors, 'schema', where + '.' + field, '必須是 character:<id> 或 faction:<id> 的 Ref 字串，不再是 {kind, id}');
    return;
  }
  if (!PARTY_REF_RE.test(value)) {
    collect(errors, 'schema', where + '.' + field, 'kind 必須是 character 或 faction：' + value);
    return;
  }
  const party = parsePartyRef(value);
  if (party.kind === 'character' && !SLUG_RE.test(party.id)) {
    collect(errors, 'schema', where + '.' + field, 'character 的 id 必須是小寫 slug');
  } else if (party.kind === 'faction') {
    if (!XTAG_RE.test(party.id)) {
      collect(errors, 'schema', where + '.' + field, 'faction 的 id 必須是 x-tag');
    } else if (!catalog.factionIds.has(party.id)) {
      collect(errors, 'unknown-ref', where + '.' + field, '派閥不存在：' + party.id);
    }
  }
}

function validateItems(catalog, errors) {
  for (const item of catalog.items) {
    const where = 'items/' + item.id;
    validateItemParty(item, 'holder_id', catalog, errors, where);
    validateItemParty(item, 'owner_id', catalog, errors, where);
    if (item.integrity !== undefined && (!isInt(item.integrity) || item.integrity < 0 || item.integrity > 100)) {
      collect(errors, 'schema', where + '.integrity', '必須是 0..100 的整數');
    }
    if (item.since_chapter !== undefined && (!isInt(item.since_chapter) || item.since_chapter < 0)) {
      collect(errors, 'schema', where + '.since_chapter', '必須是 >= 0 的整數');
    }
  }
}
const GRANT_FACT_HEADS = new Set(['age', 'health', 'stress', 'species', 'skill', 'trait', 'faction-role']);

/** Check every fact a condition reads against the catalog-backed vocabulary. */
function validateConditionFacts(condition, catalog, where, errors) {
  for (const field of grantConditionFields(condition)) {
    const index = field.indexOf(':');
    const head = index === -1 ? field : field.slice(0, index);
    const name = index === -1 ? null : field.slice(index + 1);
    if (!GRANT_FACT_HEADS.has(head)) {
      collect(errors, 'unknown-ref', where, '未知 fact：' + field);
    } else if (head === 'trait' && !catalog.traitIds.has(name)) {
      collect(errors, 'unknown-ref', where, '條件指向不存在的特質：' + name);
    } else if (head === 'skill' && !catalog.skillIds.has(name)) {
      collect(errors, 'unknown-ref', where, '條件指向不存在的技能：' + name);
    } else if (head === 'faction-role' && !catalog.factionIds.has(name)) {
      collect(errors, 'unknown-ref', where, '條件指向不存在的派閥：' + name);
    }
  }
}

/** Validate grant conditions on a species or faction: keys must be granted, facts must resolve. */
function validateGrantConditions(holder, catalog, where, errors) {
  const grants = new Set(holder.grants_traits || []);
  for (const [id, condition] of Object.entries(holder.grant_conditions || {})) {
    if (!grants.has(id)) collect(errors, 'schema', where, 'grant_conditions 的鍵必須在 grants_traits：' + id);
    validateConditionFacts(condition, catalog, where, errors);
  }
}

function validateSpecies(catalog, errors) {
  for (const species of catalog.species) {
    const where = 'species/' + species.id;
    if (typeof species.name !== 'string' || !species.name.trim()) collect(errors, 'schema', where, '缺少 name');
    const seen = new Set();
    for (const id of species.grants_traits || []) {
      if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where, '未知特質：' + id);
      if (seen.has(id)) collect(errors, 'duplicate', where, '特質重複：' + id);
      seen.add(id);
    }
    validateGrantConditions(species, catalog, where, errors);
  }
}

function validateScales(catalog, errors) {
  for (const scale of catalog.scales) {
    const where = 'scales/' + scale.id;
    if (typeof scale.id !== 'string' || !ID_RE.test(scale.id)) collect(errors, 'schema', where, 'id 必須是小寫 id');
    if (typeof scale.target !== 'string' || !/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/u.test(scale.target)) {
      collect(errors, 'schema', where + '.target', '必須是點分隔的小寫路徑');
    }
    if (!Array.isArray(scale.values) || scale.values.length < 2) {
      collect(errors, 'schema', where + '.values', '至少需要兩個值');
    } else if (new Set(scale.values).size !== scale.values.length) {
      collect(errors, 'duplicate', where + '.values', '值重複');
    }
  }
}

function validateFactions(catalog, errors) {
  for (const faction of catalog.factions) {
    const where = 'factions/' + faction.id;
    const seen = new Set();
    for (const id of faction.grants_traits || []) {
      if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where, '未知特質：' + id);
      if (seen.has(id)) collect(errors, 'duplicate', where, '特質重複：' + id);
      seen.add(id);
    }
    validateGrantConditions(faction, catalog, where, errors);
    const titleIds = new Set();
    for (const title of Array.isArray(faction.titles) ? faction.titles : []) {
      const titleWhere = where + '.titles/' + (title && title.id ? title.id : '?');
      if (!isObject(title)) { collect(errors, 'schema', titleWhere, '職位必須是物件'); continue; }
      if (typeof title.id !== 'string' || !ID_RE.test(title.id)) collect(errors, 'schema', titleWhere, 'id 必須是小寫 id');
      if (titleIds.has(title.id)) collect(errors, 'duplicate', titleWhere, '職位 id 重複');
      titleIds.add(title.id);
      if (!isInt(title.level) || title.level < 1) collect(errors, 'schema', titleWhere, 'level 必須是 >= 1 的整數');
      if (!['global', 'faction'].includes(title.scope)) collect(errors, 'schema', titleWhere, 'scope 必須是 global 或 faction');
      for (const id of title.grants_traits || []) {
        if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', titleWhere, '未知特質：' + id);
      }
    }
    const seenTitle = new Set();
    for (const id of faction.hierarchy || []) {
      if (!titleIds.has(id)) collect(errors, 'unknown-ref', where + '.hierarchy', '職位不存在：' + id);
      if (seenTitle.has(id)) collect(errors, 'duplicate', where + '.hierarchy', '職位重複：' + id);
      seenTitle.add(id);
    }
  }
}

function validateBody(body, age, where, errors) {
  if (body === undefined) return;
  if (!isObject(body)) {
    collect(errors, 'schema', where, '必須是物件');
    return;
  }
  if (body.height_cm !== undefined && (!isInt(body.height_cm) || body.height_cm < 100 || body.height_cm > 250)) {
    collect(errors, 'schema', where + '.height_cm', '必須是 100..250 的整數');
  }
  if (body.weight_kg !== undefined && (!isInt(body.weight_kg) || body.weight_kg < 20 || body.weight_kg > 300)) {
    collect(errors, 'schema', where + '.weight_kg', '必須是 20..300 的整數');
  }
  for (const field of ['skin_tone', 'hair', 'eyes', 'face', 'build', 'voice']) {
    if (body[field] !== undefined && (typeof body[field] !== 'string' || !body[field].trim())) {
      collect(errors, 'schema', where + '.' + field, '必須是非空字串');
    }
  }
  if (body.marks !== undefined) {
    if (!Array.isArray(body.marks)) {
      collect(errors, 'schema', where + '.marks', '必須是陣列');
    } else {
      for (const mark of body.marks) {
        if (typeof mark !== 'string' || !mark.trim()) collect(errors, 'schema', where + '.marks', '每一項都必須是非空字串');
      }
    }
  }
  for (const field of ['bust_cm', 'waist_cm', 'hip_cm', 'bust_cup']) {
    if (body[field] === undefined) continue;
    if (!isInt(age) || age < ADULT_MINIMUM_AGE) collect(errors, 'adult-only', where + '.' + field, '三圍與罩杯只適用於年滿 18 歲的角色');
    if (field !== 'bust_cup' && (!isInt(body[field]) || body[field] < 30 || body[field] > 200)) {
      collect(errors, 'schema', where + '.' + field, '必須是 30..200 的整數');
    }
  }
}

/** The kind-specific identity of a dynamic trait entry. */
function entryTarget(entry) {
  if (!isObject(entry)) return undefined;
  if (entry.kind === 'faction-role') return entry.target_id;
  if (entry.kind === 'place') return entry.target_id;
  if (entry.kind === 'aversion') return entry.target_id ?? entry.target_slug;
  return entry.target_slug;
}

function validatePersonState(state, catalog) {
  const errors = [];
  const warnings = [];
  const where = state && typeof state.character_slug === 'string' ? 'person/' + state.character_slug : 'person/?';

  if (!isObject(state)) {
    collect(errors, 'schema', where, '狀態必須是 JSON 物件');
    return { errors, warnings };
  }
  for (const field of PERSON_REQUIRED_FIELDS) {
    if (state[field] === undefined) collect(errors, 'schema', where, '缺少必填欄位：' + field);
  }
  if (state.schema_version !== 1) collect(errors, 'schema', where, 'schema_version 必須是 1');
  if (typeof state.character_id !== 'string' || !isXTagId(state.character_id)) {
    collect(errors, 'schema', where, 'character_id 必須是角色 x-tag');
  }
  if (typeof state.character_slug !== 'string' || !SLUG_RE.test(state.character_slug)) {
    collect(errors, 'schema', where, 'character 必須是小寫 slug');
  }
  if (typeof state.name !== 'string' || !state.name.trim()) {
    collect(errors, 'schema', where, 'name 不能是空字串');
  }
  if (!isInt(state.age) || state.age < 0 || state.age > 200) {
    collect(errors, 'schema', where + '.age', '必須是 0..200 的整數');
  }
  if (state.profile_revision !== undefined
    && (typeof state.profile_revision !== 'string' || !/^[0-9a-f]{32}$/.test(state.profile_revision))) {
    collect(errors, 'schema', where + '.profile_revision', 'profile_revision 必須是 32 位小寫十六進位');
  }
  if (state.through_chapter !== undefined && (!isInt(state.through_chapter) || state.through_chapter < 0)) {
    collect(errors, 'schema', where + '.through_chapter', 'through_chapter 必須是 >= 0 的整數');
  }
  if (state.sexual !== undefined) {
    if (!isObject(state.sexual)) {
      collect(errors, 'schema', where + '.sexual', 'sexual 必須是物件');
    } else if (!isInt(state.age) || state.age < ADULT_MINIMUM_AGE) {
      collect(errors, 'adult-only', where + '.sexual', '成人向資料只適用於年滿 18 歲的角色');
    }
  }
  if (state.desires !== undefined) {
    if (!isObject(state.desires)) {
      collect(errors, 'schema', where + '.desires', '必須是物件');
    } else {
      for (const [id, level] of Object.entries(state.desires)) {
        if (!catalog.desireIds.has(id)) collect(errors, 'unknown-ref', where + '.desires', '未知欲望：' + id);
        if (!isInt(level) || level < 0 || level > 100) collect(errors, 'schema', where + '.desires.' + id, '必須是 0..100 的整數');
      }
    }
  }
  if (state.species_slug !== undefined && !catalog.speciesById.has(state.species_slug)) {
    collect(errors, 'unknown-ref', where + '.species_slug', '未知種族：' + state.species_slug);
  }

  if (state.wishes !== undefined) {
    if (!Array.isArray(state.wishes)) {
      collect(errors, 'schema', where + '.wishes', '必須是陣列');
    } else {
      const seenWishes = new Set();
      for (const wish of state.wishes) {
        if (!isObject(wish)) {
          collect(errors, 'schema', where + '.wishes', '每一項都必須是物件');
          continue;
        }
        const key = wish.target_kind + ':' + wish.target_slug;
        if (seenWishes.has(key)) collect(errors, 'duplicate', where + '.wishes', '渴望重複：' + key);
        seenWishes.add(key);
        if (wish.target_kind === 'trait') {
          if (!catalog.traitIds.has(wish.target_slug)) collect(errors, 'unknown-ref', where + '.wishes', '未知特質：' + wish.target_slug);
          if (wish.level !== undefined) collect(errors, 'schema', where + '.wishes', '特質渴望不得有 level');
        } else if (wish.target_kind === 'skill') {
          const skill = catalog.skillById.get(wish.target_slug);
          if (!skill) {
            collect(errors, 'unknown-ref', where + '.wishes', '未知技能：' + wish.target_slug);
          } else {
            const levels = new Set((skill.levels || []).map((item) => item.level));
            if (!isInt(wish.level) || !levels.has(wish.level)) {
              collect(errors, 'unknown-ref', where + '.wishes', '技能 ' + wish.target_slug + ' 沒有等級 ' + wish.level);
            }
          }
        } else {
          collect(errors, 'schema', where + '.wishes', 'target_kind 必須是 trait 或 skill');
        }
        if (wish.priority !== undefined && (!isInt(wish.priority) || wish.priority < 0 || wish.priority > 100)) {
          collect(errors, 'schema', where + '.wishes', 'priority 必須是 0..100 的整數');
        }
        if (wish.why !== undefined && (typeof wish.why !== 'string' || !wish.why.trim())) {
          collect(errors, 'schema', where + '.wishes', 'why 必須是非空字串');
        }
        if (wish.awareness !== undefined && !AWARENESSES.has(wish.awareness)) {
          collect(errors, 'schema', where + '.wishes', 'awareness 必須是 known、subconscious 或 denied');
        }
        if (wish.visibility !== undefined && !VISIBILITIES.has(wish.visibility)) {
          collect(errors, 'schema', where + '.wishes', 'visibility 必須是 public 或 secret');
        }
      }
    }
  }

  validateBody(state.body, state.age, where + '.body', errors);

  if (state.abilities !== undefined) {
    if (!isObject(state.abilities)) {
      collect(errors, 'schema', where + '.abilities', '必須是物件');
    } else {
      for (const [name, value] of Object.entries(state.abilities)) {
        if (!ID_RE.test(name)) collect(errors, 'schema', where + '.abilities', '屬性名必須是小寫 id：' + name);
        if (!isInt(value) || value < 0) collect(errors, 'schema', where + '.abilities.' + name, '必須是 >= 0 的整數');
      }
    }
  }

  if (Array.isArray(state.dynamic_traits)) {
    const seenDynamic = new Set();
    const factionRoles = new Set();
    const activeKinds = new Map();
    for (const entry of state.dynamic_traits) {
      const entryWhere = where + '.dynamic_traits';
      if (!isObject(entry)) {
        collect(errors, 'schema', entryWhere, '每一項都必須是物件');
        continue;
      }
      if (!DYNAMIC_TRAIT_KINDS.has(entry.kind)) {
        collect(errors, 'schema', entryWhere, '未知 kind：' + entry.kind);
        continue;
      }
      const target = entry.kind === 'faction-role' ? entry.target_id
        : entry.kind === 'place' ? entry.target_id
        : entry.kind === 'aversion' ? (entry.target_id ?? entry.target_slug)
        : entry.target_slug;
      if (typeof target !== 'string' || !ID_RE.test(target)) {
        collect(errors, 'schema', entryWhere, 'id 必須是小寫 id');
      }
      const key = entry.kind === 'aversion'
        ? 'aversion:' + entry.target_kind + ':' + target
        : entry.kind + ':' + target;
      if (seenDynamic.has(key)) collect(errors, 'duplicate', entryWhere, '重複：' + key);
      seenDynamic.add(key);
      if (entry.since_chapter !== undefined && (!isInt(entry.since_chapter) || entry.since_chapter < 0)) {
        collect(errors, 'schema', entryWhere, 'since_chapter 必須是 >= 0 的整數');
      }
      if (entry.until_chapter !== undefined) {
        if (!isInt(entry.until_chapter) || entry.until_chapter < 0) {
          collect(errors, 'schema', entryWhere, 'until_chapter 必須是 >= 0 的整數');
        } else if (isInt(entry.since_chapter) && entry.until_chapter < entry.since_chapter) {
          collect(errors, 'schema', entryWhere, 'until_chapter 不得早於 since_chapter');
        }
      }
      if (entry.note !== undefined && (typeof entry.note !== 'string' || !entry.note.trim())) {
        collect(errors, 'schema', entryWhere, 'note 必須是非空字串');
      }
      if (entry.awareness !== undefined && !AWARENESSES.has(entry.awareness)) {
        collect(errors, 'schema', entryWhere, 'awareness 必須是 known、subconscious 或 denied');
      }
      if (entry.visibility !== undefined && !VISIBILITIES.has(entry.visibility)) {
        collect(errors, 'schema', entryWhere, 'visibility 必須是 public 或 secret');
      }
      if (entry.until_chapter === undefined && (entry.kind === 'region' || entry.kind === 'place')) {
        activeKinds.set(entry.kind, (activeKinds.get(entry.kind) || 0) + 1);
        if (activeKinds.get(entry.kind) > 1) {
          collect(errors, 'duplicate', entryWhere, entry.kind + ' 同一時間只能有一個生效中的條目');
        }
      }
      if (entry.kind === 'skill') {
        const skill = catalog.skillById.get(target);
        if (!skill) {
          collect(errors, 'unknown-ref', entryWhere, '未知技能：' + target);
        } else {
          const levels = new Set((skill.levels || []).map((item) => item.level));
          if (!isInt(entry.level) || !levels.has(entry.level)) {
            collect(errors, 'unknown-ref', entryWhere, '技能 ' + target + ' 沒有等級 ' + entry.level);
          }
        }
      } else if (entry.kind === 'condition') {
        if (!isInt(entry.severity) || entry.severity < 1 || entry.severity > 5) {
          collect(errors, 'schema', entryWhere, 'severity 必須是 1..5 的整數');
        }
      } else if (entry.kind === 'job') {
        if (typeof entry.employer_id !== 'string' || !XTAG_RE.test(entry.employer_id)) {
          collect(errors, 'schema', entryWhere, 'job 需要 employer_id（x-tag）');
        }
        if (!isInt(entry.income)) collect(errors, 'schema', entryWhere, 'income 必須是整數');
      } else if (entry.kind === 'faction-role') {
        if (!catalog.factionIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知派閥：' + target);
        }
        if (!FACTION_ROLES.has(entry.role)) {
          collect(errors, 'schema', entryWhere, 'role 必須是 leader、officer 或 member');
        }
        if (factionRoles.has(target)) {
          collect(errors, 'duplicate', entryWhere, '同一個派閥只能有一個角色：' + target);
        }
        factionRoles.add(target);
      } else if (entry.kind === 'aversion') {
        const targetKind = entry.target_kind;
        if (!['character', 'trait', 'skill', 'faction', 'place', 'concept'].includes(targetKind)) {
          collect(errors, 'schema', entryWhere, 'target_kind 必須是 character、trait、skill、faction、place 或 concept');
        } else if (targetKind === 'trait' && !catalog.traitIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知特質：' + target);
        } else if (targetKind === 'skill' && !catalog.skillIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知技能：' + target);
        } else if (targetKind === 'faction' && !catalog.factionIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知派閥：' + target);
        } else if (targetKind === 'place' && !catalog.placeIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知場景：' + target);
        }
        if (!isInt(entry.severity) || entry.severity < 1 || entry.severity > 5) {
          collect(errors, 'schema', entryWhere, 'aversion 的 severity 必須是 1..5 的整數');
        }
        if (entry.reason !== undefined && (typeof entry.reason !== 'string' || !entry.reason.trim())) {
          collect(errors, 'schema', entryWhere, 'aversion 的 reason 必須是非空字串');
        }
      } else if (entry.kind === 'claim') {
        if (typeof entry.basis !== 'string' || !entry.basis.trim()) {
          collect(errors, 'schema', entryWhere, 'claim 需要 basis');
        }
        if (!isInt(entry.strength) || entry.strength < 0 || entry.strength > 100) {
          collect(errors, 'schema', entryWhere, 'claim 的 strength 必須是 0..100 的整數');
        }
        if (entry.contested_by_slugs !== undefined) {
          if (!Array.isArray(entry.contested_by_slugs)) {
            collect(errors, 'schema', entryWhere, 'contested_by_slugs 必須是陣列');
          } else {
            const contested = new Set();
            for (const slug of entry.contested_by_slugs) {
              if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
                collect(errors, 'schema', entryWhere, 'contested_by_slugs 必須是小寫 slug：' + slug);
              } else if (slug === state.character_slug) {
                collect(errors, 'schema', entryWhere, 'contested_by_slugs 不能是自己');
              } else if (contested.has(slug)) {
                collect(errors, 'duplicate', entryWhere, 'contested_by_slugs 重複：' + slug);
              } else {
                contested.add(slug);
              }
            }
          }
        }
      } else if (entry.kind === 'place') {
        if (!catalog.placeIds.has(target)) {
          collect(errors, 'unknown-ref', entryWhere, '未知場景：' + target);
        }
      } else if (entry.kind === 'fetish') {
        const term = catalog.traitById.get(target);
        if (term === undefined || !isAdultTerm(term)) {
          collect(errors, 'unknown-ref', entryWhere, '未知成人術語：' + target);
        }
        if (!isInt(entry.intensity) || entry.intensity < 0 || entry.intensity > 100) {
          collect(errors, 'schema', entryWhere, 'fetish 的 intensity 必須是 0..100 的整數');
        }
      } else if (entry.kind === 'student') {
        if (!STUDENT_STAGES.has(entry.stage)) {
          collect(errors, 'schema', entryWhere, 'stage 必須是 high-school 或 university');
        } else {
          const top = entry.stage === 'high-school' ? 3 : 4;
          if (!isInt(entry.year) || entry.year < 1 || entry.year > top) {
            collect(errors, 'schema', entryWhere, entry.stage + ' 的 year 必須是 1..' + top);
          }
        }
      }
    }
  } else {
    collect(errors, 'schema', where, 'dynamic_traits 必須是陣列');
  }

  if (Array.isArray(state.static_traits)) {
    const seen = new Set();
    for (const entry of state.static_traits) {
      if (!isObject(entry)) {
        collect(errors, 'schema', where + '.static_traits', '每一項都必須是物件');
        continue;
      }
      const id = entry.trait_slug;
      if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where + '.static_traits', '未知特質：' + id);
      else if (isAdultTerm(catalog.traitById.get(id))) collect(errors, 'schema', where + '.static_traits', '成人術語不能當人格特質：' + id);
      if (seen.has(id)) collect(errors, 'duplicate', where + '.static_traits', '特質重複：' + id);
      seen.add(id);
      if (entry.awareness !== undefined && !AWARENESSES.has(entry.awareness)) {
        collect(errors, 'schema', where + '.static_traits', 'awareness 必須是 known、subconscious 或 denied');
      }
      if (entry.visibility !== undefined && !VISIBILITIES.has(entry.visibility)) {
        collect(errors, 'schema', where + '.static_traits', 'visibility 必須是 public 或 secret');
      }
    }
    for (const id of seen) {
      const trait = catalog.traitById.get(id);
      if (trait && trait.opposite && seen.has(trait.opposite)) {
        collect(errors, 'opposite-pair', where + '.static_traits', '同時擁有相反特質：' + id + ' / ' + trait.opposite);
      }
    }
  } else {
    collect(errors, 'schema', where, 'static_traits 必須是陣列');
  }

  for (const field of ['health', 'stress']) {
    const value = state[field];
    if (!isInt(value) || value < 0 || value > 100) collect(errors, 'schema', where + '.' + field, '必須是 0..100 的整數');
  }

  if (Array.isArray(state.relations)) {
    const targets = new Set();
    for (const relation of state.relations) {
      if (!isObject(relation)) {
        collect(errors, 'schema', where + '.relations', '每一筆關係都必須是物件');
        continue;
      }
      const target = relation.target_character_id;
      if (typeof target !== 'string' || !isXTagId(target)) {
        collect(errors, 'schema', where + '.relations', 'target 必須是角色 x-tag：' + target);
      } else if (targets.has(target)) {
        collect(errors, 'duplicate', where + '.relations', 'target 重複：' + target);
      } else {
        targets.add(target);
      }
      if (!isInt(relation.attitude) || relation.attitude < -100 || relation.attitude > 100) {
        collect(errors, 'schema', where + '.relations', 'attitude 必須是 -100..100 的整數');
      }
      if (relation.intimacy !== undefined) {
        const intimacy = relation.intimacy;
        if (!isObject(intimacy)) {
          collect(errors, 'schema', where + '.relations.intimacy', '必須是物件');
        } else {
          if (intimacy.intimacy_profile_slug !== undefined && !catalog.intimacyIds.has(intimacy.intimacy_profile_slug)) {
            collect(errors, 'unknown-ref', where + '.relations.intimacy', '未知性欲類型：' + intimacy.intimacy_profile_slug);
          }
          if (intimacy.level !== undefined && (!isInt(intimacy.level) || intimacy.level < 0 || intimacy.level > 100)) {
            collect(errors, 'schema', where + '.relations.intimacy', 'level 必須是 0..100 的整數');
          }
          if (intimacy.axes !== undefined) {
            if (!isObject(intimacy.axes)) {
              collect(errors, 'schema', where + '.relations.intimacy', 'axes 必須是物件');
            } else {
              for (const [axis, value] of Object.entries(intimacy.axes)) {
                if (!catalog.intimacyAxisIds.has(axis)) collect(errors, 'unknown-ref', where + '.relations.intimacy', '未知軸向：' + axis);
                if (!isInt(value) || value < 0 || value > 10) collect(errors, 'schema', where + '.relations.intimacy', '軸向必須是 0..10 的整數');
              }
            }
          }
          if (intimacy.layers !== undefined) {
            if (!isObject(intimacy.layers)) {
              collect(errors, 'schema', where + '.relations.intimacy', 'layers 必須是物件');
            } else {
              for (const [layer, axis] of Object.entries(intimacy.layers)) {
                if (!['core', 'contrast', 'hidden'].includes(layer)) collect(errors, 'schema', where + '.relations.intimacy', '未知層級：' + layer);
                if (!catalog.intimacyAxisIds.has(axis)) collect(errors, 'unknown-ref', where + '.relations.intimacy', '未知軸向：' + axis);
              }
            }
          }
          if (!isInt(state.age) || state.age < ADULT_MINIMUM_AGE) {
            collect(errors, 'adult-only', where + '.relations.intimacy', '親密關係只適用於年滿 18 歲的角色');
          }
        }
      }
      if (relation.kind !== undefined && !RELATION_KINDS.includes(relation.kind)) {
        collect(errors, 'schema', where + '.relations', '未知關係種類：' + relation.kind);
      }
      if (relation.alliance !== undefined) {
        if (relation.kind !== 'alliance') collect(errors, 'schema', where + '.relations', 'alliance 只在 kind=alliance 時可用');
        if (!isObject(relation.alliance)) {
          collect(errors, 'schema', where + '.relations.alliance', '必須是物件');
        } else {
          const alliance = relation.alliance;
          if (alliance.kind !== undefined && !ALLIANCE_KINDS.includes(alliance.kind)) {
            collect(errors, 'schema', where + '.relations.alliance', '未知結盟種類：' + alliance.kind);
          }
          if (alliance.acceptance !== undefined && (!isInt(alliance.acceptance) || alliance.acceptance < 0 || alliance.acceptance > 100)) {
            collect(errors, 'schema', where + '.relations.alliance.acceptance', '必須是 0..100 的整數');
          }
          if (alliance.obligations !== undefined && !Array.isArray(alliance.obligations)) {
            collect(errors, 'schema', where + '.relations.alliance.obligations', '必須是陣列');
          }
        }
      }
    }
  } else {
    collect(errors, 'schema', where, 'relations 必須是陣列');
  }

  if (!Array.isArray(state.secrets)) collect(errors, 'schema', where, 'secrets 必須是陣列');

  if (Array.isArray(state.history)) {
    for (const entry of state.history) {
      if (!isObject(entry)) {
        collect(errors, 'schema', where + '.history', '每一筆紀錄都必須是物件');
        continue;
      }
      if (!isInt(entry.chapter) || entry.chapter < 1) collect(errors, 'schema', where + '.history', 'chapter 必須是 >= 1 的整數');
      const event = catalog.eventById.get(entry.event_slug);
      if (!event) {
        collect(errors, 'unknown-ref', where + '.history', '未知事件：' + entry.event_slug);
        continue;
      }
      const min_age = event.conditions && event.conditions.age_min;
      if (isInt(min_age) && isInt(state.age) && state.age < min_age) {
        collect(errors, 'age-min', where + '.history', '事件 ' + entry.event_slug + ' 需要年滿 ' + min_age + ' 歲');
      }
      const expr = event.conditions && event.conditions.expr;
      if (expr !== undefined) {
        try {
          if (!evaluateGrantCondition(expr, personGrantFacts(state))) {
            collect(errors, 'condition', where + '.history', '事件 ' + entry.event_slug + ' 的條件不成立');
          }
        } catch (error) {
          collect(errors, 'schema', where + '.history', error.message);
        }
      }
      if (entry.option_slug !== undefined) {
        const ids = new Set((event.options || []).map((option) => option.id));
        if (!ids.has(entry.option_slug)) {
          collect(errors, 'unknown-ref', where + '.history', '事件 ' + entry.event_slug + ' 沒有選項：' + entry.option_slug);
        }
      } else if ((event.options || []).length > 0) {
        collect(warnings, 'missing', where + '.history', '事件 ' + entry.event_slug + ' 沒有記錄選項');
      }
    }
  } else {
    collect(errors, 'schema', where, 'history 必須是陣列');
  }

  return { errors, warnings };
}

/**
 * Read the character roster of the book ledger next to a personal-state
 * directory. The personal layer only reads the ledger; it never writes back.
 * Returns null when there is no ledger to compare against.
 */
function readRoster(dir) {
  const base = path.dirname(dir);
  const file = path.join(base, '_tracking-state.json');
  let ledgerNames = null;
  if (isFile(file)) {
    let state;
    try {
      state = readJson(file);
    } catch {
      state = null;
    }
    if (isObject(state)) {
      ledgerNames = new Set();
      if (isObject(state.character_snapshots)) {
        for (const key of Object.keys(state.character_snapshots)) ledgerNames.add(key);
      }
      if (isObject(state.context) && Array.isArray(state.context.active_character_names)) {
        for (const name of state.context.active_character_names) {
          if (typeof name === 'string') ledgerNames.add(name);
        }
      }
      if (Array.isArray(state.characters)) {
        for (const item of state.characters) {
          if (typeof item === 'string') ledgerNames.add(item);
          else if (isObject(item) && typeof item.name === 'string') ledgerNames.add(item.name);
        }
      }
    }
  }
  let entryNames = null;
  const characters = path.join(base, 'characters');
  if (isDir(characters)) {
    entryNames = new Set(fs.readdirSync(characters)
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.basename(name, '.json')));
  }
  if (ledgerNames === null && entryNames === null) return null;
  return new Set([...(ledgerNames ?? []), ...(entryNames ?? [])]);
}

function validatePersonDir(dir, catalog) {
  const errors = [];
  const warnings = [];
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  const roster = readRoster(dir);
  const documents = [];
  for (const name of files) {
    const file = path.join(dir, name);
    const stem = name.replace(/\.json$/, '');
    let state;
    try {
      state = readJson(file);
    } catch (error) {
      collect(errors, 'parse', name, error.message);
      continue;
    }
    if (!isXTagId(stem)) collect(errors, 'schema', name, '檔名必須是角色的 x-tag');
    if (isObject(state) && state.character_id !== stem) {
      collect(errors, 'schema', name, 'character_id（' + state.character_id + '）與檔名不一致');
    }
    const result = validatePersonState(state, catalog);
    errors.push(...result.errors.map((item) => ({ ...item, where: name + ':' + item.where })));
    warnings.push(...result.warnings.map((item) => ({ ...item, where: name + ':' + item.where })));
    if (isObject(state)) documents.push({ name, state });
  }
  const slugs = new Set();
  const ids = new Set();
  for (const { name, state } of documents) {
    if (typeof state.character_id === 'string') ids.add(state.character_id);
    if (typeof state.character_slug !== 'string') continue;
    if (slugs.has(state.character_slug)) collect(errors, 'schema', name, '角色 slug 重複：' + state.character_slug);
    slugs.add(state.character_slug);
  }
  for (const { name, state } of documents) {
    if (roster) {
      const known = roster.has(state.name) || roster.has(state.character_slug);
      if (!known) {
        collect(warnings, 'roster-missing', name, '名冊沒有這個角色：' + (state.name || state.character_slug));
      }
    }
    for (const relation of Array.isArray(state.relations) ? state.relations : []) {
      if (relation && typeof relation.target_character_id === 'string' && !ids.has(relation.target_character_id)) {
        collect(warnings, 'dangling-relation', name, '關係目標沒有對應的狀態檔：' + relation.target_character_id);
      }
    }
  }
  return { errors, warnings, files: files.length };
}

function formatReport(title, result) {
  const lines = [title];
  for (const item of result.errors) lines.push('  ERROR ' + item.where + ': ' + item.message);
  for (const item of result.warnings) lines.push('  WARN  ' + item.where + ': ' + item.message);
  lines.push('  result: ' + result.errors.length + ' error(s), ' + result.warnings.length + ' warning(s)');
  return lines.join('\n');
}

/**
 * Classify one document path against the JSON/Markdown boundary:
 * 正文（chapters/*.md、manuscript.md）分類為 ManuscriptDocument，維持
 * Markdown；其餘 .json 是 JSON 文件；其他副檔名未知。
 */
function classifyDocumentPath(file) {
  const normalized = String(file).split(path.sep).join('/');
  if (MANUSCRIPT_PATH_RE.test(normalized)) return 'ManuscriptDocument';
  if (normalized.endsWith('.json')) return 'JsonDocument';
  return null;
}

// ---------------------------------------------------------------------------
// Seeded random helpers: deterministic NPC generation and volume planning.
// ---------------------------------------------------------------------------

function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return function rng() {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

function shuffle(rng, items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

const NPC_SURNAMES = ['林', '沈', '顧', '蘇', '江', '陸', '白', '陳', '許', '周'];
const NPC_GIVEN = ['妍', '舟', '澈', '寧', '曦', '遙', '嵐', '祈', '書', '棠', '衡', '雪'];
const SKIN_TONES = ['白皙', '自然', '小麥', '深色'];
const HAIR_STYLES = ['黑色長髮', '黑色短髮', '亞麻色中長髮', '棕色捲髮', '銀灰短髮'];
const EYE_COLORS = ['深褐', '琥珀', '灰藍', '墨黑', '淺栗'];
const FACE_SHAPES = ['鵝蛋臉', '圓臉', '瓜子臉', '方臉', '長臉'];

/** Build one complete person state. Everything is seeded, so the same seed gives the same NPC. */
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

// ---------------------------------------------------------------------------
// Volume planning: 12 event slots per volume, partial regeneration.
// ---------------------------------------------------------------------------

const SLOTS_PER_VOLUME = 12;

function newVolumePlan(options = {}) {
  const volume = isInt(options.volume) ? options.volume : 1;
  const chapter_start = isInt(options.chapter_start) ? options.chapter_start : 1;
  const chapters = isInt(options.chapters) ? options.chapters : SLOTS_PER_VOLUME;
  return {
    schema_version: 1,
    volume,
    chapter_start,
    chapter_end: chapter_start + chapters - 1,
    seed: isInt(options.seed) ? options.seed : 1,
    start_month: isInt(options.start_month) ? options.start_month : 9,
    rejected_events: [],
    slots: Array.from({ length: SLOTS_PER_VOLUME }, (_, index) => ({
      index: index + 1,
      event_slug: null,
      source: null,
      name: null,
      month: null,
      chapter: chapter_start + Math.min(index, chapters - 1),
      status: 'empty',
      score: 0,
      reason: '',
      cast: [],
      option: null,
      goal: null,
      emotion: null,
      place: null,
      note: null,
    })),
  };
}

function candidatePool(catalog) {
  const pool = [];
  for (const event of catalog.events) {
    pool.push({
      event_slug: event.id, source: 'event', name: event.name, tags: event.tags || [], desires: [],
      base: event.weight || 10, fixedMonth: null, window: null,
    });
  }
  for (const event of catalog.calendar) {
    pool.push({
      event_slug: event.id, source: 'calendar', name: event.name, tags: event.tags || [], desires: event.desires || [],
      base: 10, fixedMonth: event.kind === 'fixed' ? event.month : null,
      window: event.kind === 'flexible' ? event.window : null,
    });
  }
  return pool;
}

/** Score one event against the cast. Higher means it fits current desires better. */
function scoreCandidate(candidate, people, catalog) {
  let score = candidate.base;
  const reasons = [];
  for (const person of people) {
    for (const [desireId, level] of Object.entries(person.desires || {})) {
      const desire = catalog.desireById.get(desireId);
      if (!desire) continue;
      const tagHits = candidate.tags.filter((tag) => desire.event_tags.includes(tag)).length;
      const direct = candidate.desires.includes(desireId) ? 1 : 0;
      if (!tagHits && !direct) continue;
      const gain = Math.round(level / 20) + tagHits * 3 + direct * 5;
      score += gain;
      reasons.push(desire.name + '+' + gain);
    }
    for (const entry of person.static_traits || []) {
      const traitId = isObject(entry) ? entry.trait_slug : entry;
      const trait = catalog.traitById.get(traitId);
      if (!trait || !trait.effects) continue;
      for (const tag of candidate.tags) {
        const bonus = trait.effects['event:' + tag];
        if (isInt(bonus)) {
          score += bonus;
          reasons.push(trait.name + '/' + tag + (bonus > 0 ? '+' : '') + bonus);
        }
      }
    }
  }
  return { score, reason: reasons.slice(0, 6).join('、') };
}

function monthForSlot(candidate, slot, startMonth) {
  if (candidate.fixedMonth !== null) return candidate.fixedMonth;
  const raw = ((startMonth - 1 + slot.index - 1) % 12) + 1;
  if (!candidate.window) return raw;
  const { month_start, month_end } = candidate.window;
  if (raw < month_start) return month_start;
  if (raw > month_end) return month_end;
  return raw;
}

function monthOrder(month, startMonth) {
  return (month - startMonth + 12) % 12;
}

function neighbourOrders(plan, index, startMonth) {
  let before = null;
  let after = null;
  for (const slot of plan.slots) {
    if (!isInt(slot.month)) continue;
    const order = monthOrder(slot.month, startMonth);
    if (slot.index < index) before = before === null ? order : Math.max(before, order);
    if (slot.index > index) after = after === null ? order : Math.min(after, order);
  }
  return { before, after };
}

/** Fill every slot not in keepSet; kept slots stay exactly as they are. */
function regenPlan(plan, catalog, people, keepSet, seed, startMonth) {
  const rng = createRng(seed);
  const pool = shuffle(rng, candidatePool(catalog));
  const fixed = new Set(keepSet);
  for (const slot of plan.slots) {
    if (slot.slot_status === 'accepted') fixed.add(slot.index);
  }
  const used = new Set(
    plan.slots.filter((slot) => fixed.has(slot.index) && slot.event_slug).map((slot) => slot.event_slug),
  );
  for (const item of plan.rejected_events || []) {
    if (item.event_slug) used.add(item.event_slug);
  }
  for (const slot of plan.slots) {
    if (!fixed.has(slot.index)) slot.month = null;
  }
  for (const slot of plan.slots) {
    if (fixed.has(slot.index)) continue;
    const { before, after } = neighbourOrders(plan, slot.index, startMonth);
    let best = null;
    for (const candidate of pool) {
      if (used.has(candidate.event_slug)) continue;
      const month = monthForSlot(candidate, slot, startMonth);
      const order = monthOrder(month, startMonth);
      if (before !== null && order < before) continue;
      if (after !== null && order > after) continue;
      const scored = scoreCandidate(candidate, people, catalog);
      if (!best || scored.score > best.score) best = { ...candidate, month, ...scored };
    }
    if (!best) {
      Object.assign(slot, { event_slug: null, source: null, name: null, status: 'empty', score: 0, reason: '沒有可用事件' });
      continue;
    }
    used.add(best.event_slug);
    Object.assign(slot, {
      event_slug: best.event_slug, source: best.source, name: best.name, month: best.month,
      status: 'generated', score: best.score, reason: best.reason,
    });
  }
  plan.seed = seed;
  plan.start_month = startMonth;
  return plan;
}

/** Put explicit events into the first slots, in order, and give them chapters and months. */
function seedPlanEvents(plan, catalog, eventIds, startMonth) {
  if (eventIds.length > plan.slots.length) {
    throw new SimError('--events 最多 ' + plan.slots.length + ' 個');
  }
  const used = new Set();
  const entries = eventIds.map((id) => {
    const event = catalog.eventById.get(id);
    const calendar = catalog.calendarById.get(id);
    if (!event && !calendar) throw new SimError('未知事件：' + id);
    if (used.has(id)) throw new SimError('事件重複：' + id);
    used.add(id);
    return { id, event, calendar };
  });
  plan.slots.forEach((slot, index) => {
    const entry = entries[index];
    if (!entry) return;
    const candidate = {
      fixedMonth: entry.calendar && entry.calendar.kind === 'fixed' ? entry.calendar.month : null,
      window: entry.calendar && entry.calendar.kind === 'flexible' ? entry.calendar.window : null,
    };
    slot.event_slug = entry.id;
    slot.event_source = entry.calendar ? 'calendar' : 'event';
    slot.name = (entry.calendar || entry.event).name;
    slot.month = monthForSlot(candidate, slot, startMonth);
    slot.slot_status = 'edited';
  });
  return plan;
}

/** 格子可選的觸發點：where 必須是五種之一，scene/beat 要 id，chapter 兩端不許 id。 */
function validateSlotPoint(point, where, errors) {
  if (point === undefined || point === null) return;
  if (!isObject(point)) {
    collect(errors, 'schema', where, 'point 必須是 { where, id? } 物件');
    return;
  }
  const unknown = Object.keys(point).filter((key) => key !== 'where' && key !== 'id');
  if (unknown.length) collect(errors, 'schema', where, 'point 含不支援欄位：' + unknown.join('、'));
  if (!POINT_WHERE.includes(point.where)) {
    collect(errors, 'schema', where, 'point.where 只能是 ' + POINT_WHERE.join('|'));
    return;
  }
  if (POINT_WITH_ID.has(point.where)) {
    if (typeof point.id !== 'string' || !point.id.trim()) {
      collect(errors, 'schema', where, 'point.where=' + point.where + ' 需要非空 point.id');
    }
  } else if (point.id !== undefined && point.id !== null) {
    collect(errors, 'schema', where, 'point.where=' + point.where + ' 不接受 point.id（章節兩端沒有容器）');
  }
}

function validatePlan(plan, catalog) {
  const errors = [];
  const warnings = [];
  if (!isObject(plan)) {
    collect(errors, 'schema', 'plan', '必須是物件');
    return { errors, warnings };
  }
  if (plan.schema_version !== 1) collect(errors, 'schema', 'plan', 'schema_version 必須是 1');
  const startMonth = isInt(plan.start_month) ? plan.start_month : 9;
  if (plan.start_month !== undefined && (!isInt(plan.start_month) || plan.start_month < 1 || plan.start_month > 12)) {
    collect(errors, 'schema', 'plan', 'start_month 必須是 1..12');
  }
  if (!Array.isArray(plan.slots) || plan.slots.length !== SLOTS_PER_VOLUME) {
    collect(errors, 'schema', 'plan', 'slots 必須剛好 12 個');
    return { errors, warnings };
  }
  const indexes = new Set();
  const eventIds = new Set();
  let lastChapter = 0;
  let lastMonthOrder = -1;
  for (const slot of plan.slots) {
    const where = 'slot ' + slot.index;
    if (!isInt(slot.index) || slot.index < 1 || slot.index > SLOTS_PER_VOLUME) {
      collect(errors, 'schema', where, 'index 必須是 1..12');
    } else if (indexes.has(slot.index)) {
      collect(errors, 'duplicate', where, 'index 重複');
    } else {
      indexes.add(slot.index);
    }
    if (!isInt(slot.chapter)) {
      collect(errors, 'schema', where, 'chapter 必須是整數');
    } else if (slot.chapter < lastChapter) {
      collect(errors, 'order', where, 'chapter 必須遞增');
    } else {
      lastChapter = slot.chapter;
    }
    validateSlotPoint(slot.point, where, errors);
    if (slot.event_slug === null || slot.event_slug === undefined) continue;
    if (eventIds.has(slot.event_slug)) collect(errors, 'duplicate', where, '事件重複：' + slot.event_slug);
    eventIds.add(slot.event_slug);
    const calendar = catalog.calendarById.get(slot.event_slug);
    const event = catalog.eventById.get(slot.event_slug);
    if (!calendar && !event) {
      collect(errors, 'unknown-ref', where, '未知事件：' + slot.event_slug);
      continue;
    }
    if (slot.cast_slugs !== undefined) {
      if (!Array.isArray(slot.cast_slugs)) {
        collect(errors, 'schema', where, 'cast 必須是陣列');
      } else {
        const seenCast = new Set();
        for (const slug of slot.cast_slugs) {
          if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
            collect(errors, 'schema', where, 'cast 必須是小寫 slug：' + slug);
          } else if (seenCast.has(slug)) {
            collect(errors, 'duplicate', where, 'cast 重複：' + slug);
          } else {
            seenCast.add(slug);
          }
        }
      }
    }
    for (const field of ['goal', 'emotion', 'note']) {
      const value = slot[field];
      if (value !== undefined && value !== null && (typeof value !== 'string' || !value.trim())) {
        collect(errors, 'schema', where, field + ' 必須是非空字串或 null');
      }
    }
    if (slot.place !== undefined && slot.place !== null && !catalog.placeIds.has(slot.place)) {
      collect(errors, 'unknown-ref', where, '未知場景：' + slot.place);
    }
    if (slot.slot_status === 'accepted' && !slot.event_slug) {
      collect(errors, 'schema', where, slot.slot_status + ' 的格子必須有事件');
    }
    if (event) {
      const optionIds = new Set((event.options || []).map((option) => option.id));
      if (optionIds.size === 1 && slot.option_slug === undefined) {
        // a single option needs no explicit choice
      } else if (slot.option_slug !== undefined && slot.option_slug !== null && !optionIds.has(slot.option_slug)) {
        collect(errors, 'unknown-ref', where, event.name + ' 沒有選項：' + slot.option_slug);
      } else if (optionIds.size > 1 && (slot.option_slug === undefined || slot.option_slug === null)
        && Array.isArray(slot.cast_slugs) && slot.cast_slugs.length) {
        collect(warnings, 'missing', where, event.name + ' 有多個選項，--option 未指定，套用時會擋下');
      }
    } else if (slot.option_slug !== undefined && slot.option_slug !== null) {
      collect(errors, 'schema', where, '行事曆事件沒有選項');
    }
    if (!isInt(slot.month) || slot.month < 1 || slot.month > 12) {
      collect(errors, 'schema', where, 'month 必須是 1..12');
    } else if (calendar && calendar.kind === 'fixed' && slot.month !== calendar.month) {
      collect(errors, 'time', where, calendar.name + ' 必須排在 ' + calendar.month + ' 月');
    } else if (calendar && calendar.kind === 'flexible' && isObject(calendar.window)
      && (slot.month < calendar.window.month_start || slot.month > calendar.window.month_end)) {
      collect(errors, 'time', where, calendar.name + ' 必須排在 ' + calendar.window.month_start + '..' + calendar.window.month_end + ' 月');
    }
    if (isInt(slot.month) && slot.month >= 1 && slot.month <= 12) {
      const order = monthOrder(slot.month, startMonth);
      if (order < lastMonthOrder) {
        collect(errors, 'month-order', where, '月份必須依序遞增（起始月 ' + startMonth + '）');
      } else {
        lastMonthOrder = order;
      }
    }
  }
  if (plan.rejected_events !== undefined) {
    if (!Array.isArray(plan.rejected_events)) {
      collect(errors, 'schema', 'plan', 'rejected_events 必須是陣列');
    } else {
      const seenRejected = new Set();
      for (const item of plan.rejected_events) {
        if (!isObject(item) || typeof item.reason !== 'string' || !item.reason.trim()) {
          collect(errors, 'schema', 'plan', 'rejected_events 每筆都需要 reason');
          continue;
        }
        if (item.event_slug !== undefined) {
          if (!catalog.eventById.has(item.event_slug) && !catalog.calendarById.has(item.event_slug)) {
            collect(errors, 'unknown-ref', 'plan', '未知事件：' + item.event_slug);
          }
          if (seenRejected.has(item.event_slug)) {
            collect(errors, 'duplicate', 'plan', '否決事件重複：' + item.event_slug);
          }
          seenRejected.add(item.event_slug);
        }
      }
    }
  }
  for (let index = 1; index <= SLOTS_PER_VOLUME; index += 1) {
    if (!indexes.has(index)) collect(errors, 'schema', 'plan', '缺少 slot ' + index);
  }
  return { errors, warnings };
}

function readPlan(file) {
  if (!isFile(file)) throw new SimError('找不到卷綱檔：' + file);
  return readJson(file);
}

/** 解析 --point 的 where[:id] 寫法；非法座標直接擋下，不猜。 */
function parsePointSpec(value) {
  const text = String(value).trim();
  const colon = text.indexOf(':');
  const where = colon < 0 ? text : text.slice(0, colon);
  if (!POINT_WHERE.includes(where)) {
    throw new SimError('--point 只收 ' + POINT_WHERE.join('|') + '（scene/beat 用 where:id）');
  }
  if (POINT_WITH_ID.has(where)) {
    const id = colon < 0 ? '' : text.slice(colon + 1).trim();
    if (!id) throw new SimError('--point ' + where + ' 需要寫成 ' + where + ':<id>');
    return { where, id };
  }
  if (colon >= 0) throw new SimError('--point ' + where + ' 不接受 id（章節兩端沒有容器）');
  return { where };
}

/**
 * Change one slot of a volume plan.
 * A fixed calendar event sets its month; changing the event clears stale scoring.
 */
function editSlot(plan, catalog, options = {}) {
  const slotIndex = options.slot;
  if (!isInt(slotIndex) || slotIndex < 1 || slotIndex > SLOTS_PER_VOLUME) {
    throw new SimError('--slot 需要 1..12');
  }
  const slot = plan.slots.find((item) => item.index === slotIndex);
  if (!slot) throw new SimError('找不到 slot ' + slotIndex);
  if (options.event) {
    const calendar = catalog.calendarById.get(options.event);
    const event = catalog.eventById.get(options.event);
    if (!calendar && !event) throw new SimError('未知事件：' + options.event);
    slot.event_slug = options.event;
    slot.event_source = calendar ? 'calendar' : 'event';
    slot.name = (calendar || event).name;
    slot.score = 0;
    slot.reason = '';
    if (isInt(options.month)) {
      slot.month = options.month;
    } else if (calendar && calendar.kind === 'fixed') {
      slot.month = calendar.month;
    }
  } else if (isInt(options.month)) {
    slot.month = options.month;
  }
  if (isInt(options.chapter)) slot.chapter = options.chapter;
  if (options.cast !== undefined) {
    slot.cast_slugs = String(options.cast).split(',').map((part) => part.trim()).filter(Boolean);
  }
  if (options.option !== undefined) slot.option_slug = options.option;
  if (options.event) slot.option_slug = options.option === undefined ? null : options.option;
  if (options.point !== undefined) slot.point = parsePointSpec(options.point);
  for (const field of ['goal', 'emotion', 'place', 'note']) {
    if (options[field] !== undefined) slot[field] = options[field];
  }
  slot.slot_status = 'edited';
  return slot;
}

function writePlan(file, plan) {
  fsSafe.writeAtomic(path.resolve(file), JSON.stringify(plan, null, 2) + '\n');
}

/**
 * Resolve a --out/--file write target and refuse it when it leaves the
 * working directory, unless --allow-outside was given.
 */
function writeTarget(file, allowOutside, label) {
  const target = path.resolve(file);
  if (allowOutside) return target;
  const relative = path.relative(process.cwd(), target);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new SimError(label + ' 必須在目前工作目錄內：' + target + '（確定要寫到外面時加 --allow-outside）');
  }
  return target;
}

/** Validate first, then write. An invalid plan never reaches the disk. */
function savePlanChecked(file, plan, catalog) {
  const report = validatePlan(plan, catalog);
  if (report.errors.length) {
    throw new SimError('卷綱驗證失敗，未寫入 ' + path.resolve(file) + '：\n' + formatReport('plan', report));
  }
  writePlan(file, plan);
  return report;
}

function loadPeople(dir, catalog) {
  if (!dir) return [];
  if (!isDir(dir)) throw new SimError('角色狀態目錄不存在：' + dir);
  const people = [];
  for (const name of fs.readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    const state = readJson(path.join(dir, name));
    const result = validatePersonState(state, catalog);
    if (result.errors.length) {
      throw new SimError(name + ' 有 ' + result.errors.length + ' 個錯誤，先修好再排卷綱');
    }
    people.push(state);
  }
  return people;
}

function clampValue(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function settingsSlug(settings, file) {
  const identity = (settings.sections || {}).identity || {};
  const slug = identity.slug;
  if (typeof slug === 'string' && SLUG_RE.test(slug)) return slug;
  const stem = path.basename(file, '.json');
  if (SLUG_RE.test(stem)) return stem;
  throw new SimError(path.basename(file) + ' 沒有可用的 slug：請在 identity.slug 指定小寫 slug');
}

/** A character document's canonical identity: the x-tag its personal state file is named by. */
function settingsId(settings, file) {
  if (typeof settings.id !== 'string' || !isXTagId(settings.id)) {
    throw new SimError(path.basename(file) + ' 的 id 必須是角色 x-tag');
  }
  return settings.id;
}

/** Build a fresh PersonState from one settings/characters document. */
function personFromSettings(settings, slug) {
  const sections = settings.sections || {};
  const identity = sections.identity || {};
  const psyche = sections.psyche || {};
  const body = sections.body || {};
  const state = {
    schema_version: 1,
    character_id: settings.id,
    character_slug: slug,
    name: identity.name,
    age: isInt(identity.age) ? identity.age : 0,
    dynamic_traits: Array.isArray(psyche.dynamic_traits) ? structuredClone(psyche.dynamic_traits) : [],
    static_traits: Array.isArray(psyche.static_traits) ? structuredClone(psyche.static_traits) : [],
    wishes: Array.isArray(psyche.wishes) ? structuredClone(psyche.wishes) : [],
    health: 100,
    stress: 0,
    relations: [],
    secrets: [],
    history: [],
  };
  if (Array.isArray(body.marks) && body.marks.length) {
    state.body = { marks: [...body.marks] };
  }
  // The ledger is external; the state only carries the link so the Snapshot can embed it.
  if (typeof sections.review_id === 'string' && sections.review_id) {
    state.review_id = sections.review_id;
  }
  return state;
}

/**
 * Merge a settings document into an existing PersonState without ever
 * removing or lowering what the story already established.
 */
function mergeSettingsIntoPerson(person, settings) {
  const changes = [];
  const reviewId = (settings.sections || {}).review_id;
  if (typeof reviewId === 'string' && reviewId && person.review_id !== reviewId) {
    person.review_id = reviewId;
    changes.push('review ' + reviewId);
  }
  const psyche = (settings.sections || {}).psyche || {};
  for (const entry of psyche.static_traits || []) {
    if (!person.static_traits.some((item) => item.trait_slug === entry.trait_slug)) {
      person.static_traits.push(structuredClone(entry));
      changes.push('static +' + entry.trait_slug);
    }
  }
  for (const entry of psyche.dynamic_traits || []) {
    const key = entry.kind + ':' + entryTarget(entry);
    const current = person.dynamic_traits.find((item) => item.kind === entry.kind && entryTarget(item) === entryTarget(entry));
    if (!current) {
      person.dynamic_traits.push(structuredClone(entry));
      changes.push('dynamic +' + key);
    } else if (entry.kind === 'skill' && isInt(entry.level) && isInt(current.level) && entry.level > current.level) {
      changes.push('dynamic ' + key + ' ' + current.level + ' → ' + entry.level);
      current.level = entry.level;
    }
  }
  for (const wish of psyche.wishes || []) {
    const key = wish.target_kind + ':' + wish.target_slug;
    if (!person.wishes.some((item) => item.target_kind === wish.target_kind && item.target_slug === wish.target_slug)) {
      person.wishes.push(structuredClone(wish));
      changes.push('wish +' + key);
    }
  }
  return changes;
}

/**
 * Project settings/characters/*.json into tracking/personal/<x-tag>.json.
 * Existing files are merged upward only; nothing is written here.
 */
/** Stable MD5 of a Profile document: keys sorted, UTF-8. */
function profileRevision(settings) {
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
    }
    return value;
  };
  return crypto.createHash('md5').update(JSON.stringify(stable(settings)), 'utf8').digest('hex');
}

function deriveSettings(settingsDir, statesDir, catalog) {
  if (!isDir(settingsDir)) throw new SimError('角色設定目錄不存在：' + settingsDir);
  const results = [];
  for (const name of fs.readdirSync(settingsDir).filter((entry) => entry.endsWith('.json')).sort()) {
    const file = path.join(settingsDir, name);
    const settings = readJson(file);
    const id = settingsId(settings, file);
    const slug = settingsSlug(settings, file);
    const target = path.join(statesDir, id + '.json');
    const exists = isFile(target);
    const person = exists ? readJson(target) : personFromSettings(settings, slug);
    const changes = exists ? mergeSettingsIntoPerson(person, settings) : ['建立新檔案'];
    person.profile_revision = profileRevision(settings);
    if (!isInt(person.through_chapter)) person.through_chapter = 0;
    const report = validatePersonState(person, catalog);
    if (report.errors.length) {
      throw new SimError(slug + ' 投影後不合法，未寫入：\n' + formatReport(slug, report));
    }
    results.push({ id, slug, target, exists, changes, person });
  }
  return results;
}

/** Roll one effect value: null when its chance misses, else {op, amount}. */
function rollEffect(raw, rng) {
  if (isInt(raw)) return { op: 'add', amount: raw };
  const chance = isInt(raw.chance) ? raw.chance : 100;
  if (chance < 100 && rng() * 100 >= chance) return null;
  const amount = isInt(raw.min) && isInt(raw.max) ? randInt(rng, raw.min, raw.max) : raw.amount;
  return { op: raw.op || 'add', amount };
}

/**
 * Apply the effects of locked volume events to personal state drafts.
 * Only explicit, author-chosen effects: skills, traits, abilities, scaled
 * values, stress, health and faction influence. Relations stay author-edited.
 * Nothing is written here.
 * `tracking`（選用的第四參數或 options 物件）是巨集狀態的唯讀快照
 * `{ factions, world }`（tracking_commit.loadState 的輸出形状）：派系與世界觀效果
 * 只在 id／主題已存在時作用，改的是草稿副本， callers 的物件不動。回傳的
 * `trackingPatch` 只含被碰到的段落（`{ faction_snapshots, world_snapshots }`；
 * 世界觀只含被碰到的欄位），由呼叫者（卷末交接）決定要不要寫盤；
 * story-sim 自己永不寫 tracking 檔。
 * Besides the drafts, each applied slot that carries a `point` also yields one
 * trigger record: the resolved effects that were really applied, diffed per cast
 * member against that member's state before the slot（派系效果則以
 * `factions.<id>.influence` 路徑併入同一個 resolved 陣列）。Slots without a point
 * are skipped, never guessed.
 */
function applyPlan(plan, catalog, people, trackingInput = null) {
  // 第四參數收两种形状：直接的 { factions, world }，或 { tracking } options 物件。
  let tracking = null;
  if (isObject(trackingInput)) {
    if (trackingInput.tracking !== undefined) tracking = trackingInput.tracking;
    else if (trackingInput.factions !== undefined || trackingInput.world !== undefined) tracking = trackingInput;
  }
  if (tracking !== null && !isObject(tracking)) tracking = null;
  const bySlug = new Map(people.map((person) => [person.character_slug, person]));
  const drafts = new Map();
  const changes = [];
  const warnings = [];
  const applied = new Set();
  const records = [];
  // 派系／世界觀草稿：只在被碰到的 id／主題上複製段落，永不改呼叫者的 tracking 物件。
  const factionDrafts = new Map();
  const worldDrafts = new Map();
  const hasTrackedSubjectEffect = (effects) => Object.keys(effects).some((key) => {
    const kind = splitEffectKey(key).kind;
    return kind === 'faction' || kind === 'world';
  });
  for (const slot of plan.slots) {
    if (!slot.event_slug || slot.slot_status === 'empty' || slot.slot_status === 'applied') continue;
    const event = catalog.eventById.get(slot.event_slug);
    if (!event) continue;
    const cast = Array.isArray(slot.cast_slugs) ? slot.cast_slugs : [];
    const optionList = event.options || [];
    const optionId = slot.option_slug ?? (optionList.length === 1 ? optionList[0].id : null);
    const option = optionList.find((item) => item.id === optionId);
    if (optionList.length && !option) {
      throw new SimError('slot ' + slot.index + ' 的 ' + event.name + ' 需要 --option');
    }
    const effects = option ? option.effects || {} : {};
    if (Object.keys(effects).length) applied.add(slot.index);
    if (!cast.length && !hasTrackedSubjectEffect(effects)) continue;
    const slotRows = [];
    const factionRows = [];
    const worldRows = new Map(); // topic.field -> { path, before, field }，before 是本格起始前的陣列
    // 派系效果一次一格（與演員無關）：只改草稿副本，缺狀態就警告跳過，不憑空生派系。
    for (const [key, raw] of Object.entries(effects)) {
      if (splitEffectKey(key).kind !== 'faction') continue;
      const factionId = key.slice('faction:'.length, key.length - FACTION_EFFECT_FIELD.length);
      const where = 'slot ' + slot.index + ' faction ' + factionId;
      const known = isObject(tracking) && isObject(tracking.factions) ? tracking.factions[factionId] : undefined;
      if (!isObject(known)) {
        warnings.push(where + '：沒有可套用的派閥狀態：' + factionId);
        continue;
      }
      const rng = createRng((isInt(plan.seed) ? plan.seed : 1) + slot.index * 1009 + factionId.length * 31);
      const roll = rollEffect(raw, rng);
      if (!roll) { changes.push(where + '：' + key + ' 機率未命中'); continue; }
      if (!factionDrafts.has(factionId)) factionDrafts.set(factionId, structuredClone(known));
      const section = factionDrafts.get(factionId);
      const before = isInt(section.influence) ? section.influence : 0;
      const next = clampValue(roll.op === 'set' ? roll.amount : before + roll.amount, 0, 100);
      section.influence = next;
      changes.push(where + '：influence ' + before + ' → ' + next);
      factionRows.push({ path: 'factions.' + factionId + FACTION_EFFECT_FIELD, before, after: next });
    }
    // 世界觀效果一次一格：對字串陣列段落做 add（去重）或 remove；缺主題就警告跳過。
    for (const [key, raw] of Object.entries(effects)) {
      if (splitEffectKey(key).kind !== 'world') continue;
      const target = key.slice('world:'.length);
      const dot = target.lastIndexOf('.');
      const topic = target.slice(0, dot);
      const field = target.slice(dot + 1);
      const where = 'slot ' + slot.index + ' world ' + topic;
      const known = isObject(tracking) && isObject(tracking.world) ? tracking.world[topic] : undefined;
      if (!isObject(known)) {
        warnings.push(where + '：沒有可套用的世界觀狀態：' + topic);
        continue;
      }
      const spec = typeof raw === 'string' ? { op: 'add', value: raw } : raw;
      const chance = isInt(spec.chance) ? spec.chance : 100;
      const rng = createRng((isInt(plan.seed) ? plan.seed : 1) + slot.index * 1009 + topic.length * 31 + field.length * 7);
      if (chance < 100 && rng() * 100 >= chance) { changes.push(where + '：' + key + ' 機率未命中'); continue; }
      const rowKey = topic + '.' + field;
      if (!worldRows.has(rowKey)) {
        const carried = worldDrafts.has(topic) && Array.isArray(worldDrafts.get(topic)[field])
          ? worldDrafts.get(topic)[field]
          : (Array.isArray(known[field]) ? known[field].filter((x) => typeof x === 'string') : []);
        worldRows.set(rowKey, { path: 'world.' + rowKey, field, topic, before: [...carried] });
      }
      const row = worldRows.get(rowKey);
      const current = worldDrafts.has(topic) && Array.isArray(worldDrafts.get(topic)[field])
        ? worldDrafts.get(topic)[field]
        : row.before;
      if (spec.op === 'remove') {
        const index = current.indexOf(spec.value);
        if (index === -1) { warnings.push(where + '：要移除的條目不存在：' + spec.value); continue; }
        const next = [...current.slice(0, index), ...current.slice(index + 1)];
        if (!worldDrafts.has(topic)) worldDrafts.set(topic, {});
        worldDrafts.get(topic)[field] = next;
        row.changed = true;
        changes.push(where + '：' + field + ' - ' + spec.value);
      } else {
        if (current.includes(spec.value)) { changes.push(where + '：' + field + ' 已有該條目，跳過'); continue; }
        if (!worldDrafts.has(topic)) worldDrafts.set(topic, {});
        worldDrafts.get(topic)[field] = [...current, spec.value];
        row.changed = true;
        changes.push(where + '：' + field + ' + ' + spec.value);
      }
    }
    for (const slug of cast) {
      if (!bySlug.has(slug)) throw new SimError('slot ' + slot.index + ' 的角色不存在：' + slug);
      if (!drafts.has(slug)) drafts.set(slug, structuredClone(bySlug.get(slug)));
      const person = drafts.get(slug);
      const stateBefore = structuredClone(person);
      person.through_chapter = Math.max(isInt(person.through_chapter) ? person.through_chapter : 0, isInt(slot.chapter) ? slot.chapter : 0);
      const rng = createRng((isInt(plan.seed) ? plan.seed : 1) + slot.index * 1009 + cast.indexOf(slug) * 7);
      for (const [key, raw] of Object.entries(effects)) {
        const { kind, name } = splitEffectKey(key);
        if (kind === 'faction' || kind === 'world') continue; // 派系／世界觀效果一次一格，已在演員迴圈外處理。
        const where = 'slot ' + slot.index + ' ' + slug;
        const roll = rollEffect(raw, rng);
        if (!roll) { changes.push(where + '：' + key + ' 機率未命中'); continue; }
        const value = roll.amount;
        if (kind === 'step') {
          const scale = catalog.scaleById.get(name);
          if (!scale) { warnings.push(where + '：忽略未知尺度 ' + name); continue; }
          const path = scale.target.split('.');
          const leaf = path.pop();
          let holder = person;
          for (const part of path) holder = holder && holder[part];
          if (!isObject(holder)) throw new SimError(where + '：找不到 ' + scale.target);
          const before = holder[leaf];
          const index = scale.values.indexOf(before);
          if (index === -1) throw new SimError(where + '：' + scale.target + ' 的值 ' + before + ' 不在尺度 ' + name);
          const next = Math.max(0, Math.min(scale.values.length - 1, index + value));
          holder[leaf] = scale.values[next];
          changes.push(where + '：' + name + ' ' + before + ' → ' + holder[leaf]);
        } else if (kind === 'ability') {
          if (!isObject(person.abilities)) person.abilities = {};
          const before = isInt(person.abilities[name]) ? person.abilities[name] : 0;
          const next = roll.op === 'set' ? value : before + value;
          if (next < 0) throw new SimError(where + '：' + name + ' 不能為負');
          person.abilities[name] = next;
          changes.push(where + '：' + name + ' ' + before + ' → ' + next);
        } else if (kind === 'skill') {
          const skill = catalog.skillById.get(name);
          if (!skill) { warnings.push(where + '：忽略未知技能 ' + name); continue; }
          const entry = person.dynamic_traits.find((item) => item.kind === 'skill' && entryTarget(item) === name);
          const levels = new Set((skill.levels || []).map((item) => item.level));
          const delta = roll.op === 'set' ? value - (entry ? entry.level : 0) : value;
          if (!entry) {
            if (delta <= 0) { warnings.push(where + '：沒有技能可降 ' + name); continue; }
            person.dynamic_traits.push({ kind: 'skill', target_slug: name, level: 1, since_chapter: slot.chapter });
            changes.push(where + '：' + name + ' 0 → 1');
          } else {
            const next = entry.level + delta;
            if (!levels.has(next)) throw new SimError(where + '：' + name + ' 沒有等級 ' + next);
            changes.push(where + '：' + name + ' ' + entry.level + ' → ' + next);
            entry.level = next;
            entry.since_chapter = slot.chapter;
          }
        } else if (kind === 'trait') {
          const has = person.static_traits.some((entry) => entry.trait_slug === name);
          if (value > 0 && !has) {
            person.static_traits.push({ trait_slug: name, awareness: 'known', visibility: 'public' });
            changes.push(where + '：+ trait ' + name);
          } else if (value < 0 && has) {
            person.static_traits = person.static_traits.filter((entry) => entry.trait_slug !== name);
            changes.push(where + '：- trait ' + name);
          }
        } else if (kind === 'stress' || kind === 'health') {
          const before = person[kind];
          const next = roll.op === 'set' ? value : before + value;
          person[kind] = clampValue(next, 0, 100);
          changes.push(where + '：' + kind + ' ' + before + ' → ' + person[kind]);
        } else {
          warnings.push(where + '：忽略 ' + key + '（由作者手改）');
        }
      }
      const rows = diffFrames({ values: stateBefore }, { values: person });
      for (const row of rows) {
        slotRows.push({ path: 'characters.' + slug + '.' + row.path, before: row.before ?? null, after: row.after ?? null });
      }
    }
    for (const row of factionRows) slotRows.push(row);
    for (const row of worldRows.values()) {
      if (!row.changed) continue;
      const after = worldDrafts.has(row.topic) && Array.isArray(worldDrafts.get(row.topic)[row.field])
        ? worldDrafts.get(row.topic)[row.field]
        : row.before;
      if (JSON.stringify(after) !== JSON.stringify(row.before)) {
        slotRows.push({ path: row.path, before: row.before, after });
      }
    }
    if (isObject(slot.point) && POINT_WHERE.includes(slot.point.where) && slotRows.length) {
      const point = POINT_WITH_ID.has(slot.point.where)
        ? { where: slot.point.where, id: slot.point.id }
        : { where: slot.point.where };
      const record = { chapter: slot.chapter, point, event_slug: slot.event_slug };
      if (typeof slot.option_slug === 'string' && slot.option_slug) record.option_slug = slot.option_slug;
      if (Array.isArray(slot.cast_slugs) && slot.cast_slugs.length) record.cast_slugs = [...slot.cast_slugs];
      if (isInt(plan.seed)) record.seed = plan.seed;
      record.resolved = slotRows;
      records.push(record);
    }
  }
  for (const [slug, draft] of drafts) {
    const report = validatePersonState(draft, catalog);
    if (report.errors.length) {
      throw new SimError(slug + ' 套用後不合法，未寫入：\n' + formatReport(slug, report));
    }
  }
  // 交接用的 patch：只含被碰到的段落；世界觀只交被碰到的欄位。
  const factionSnapshots = {};
  for (const [factionId, section] of factionDrafts) factionSnapshots[factionId] = section;
  const worldSnapshots = {};
  for (const [topic, fields] of worldDrafts) worldSnapshots[topic] = fields;
  const trackingPatch = { faction_snapshots: factionSnapshots, world_snapshots: worldSnapshots };
  return { drafts, changes, warnings, applied, records, trackingPatch };
}

function findSlot(plan, index) {
  if (!isInt(index) || index < 1 || index > SLOTS_PER_VOLUME) throw new SimError('--slot 需要 1..12');
  const slot = plan.slots.find((item) => item.index === index);
  if (!slot) throw new SimError('找不到 slot ' + index);
  return slot;
}

/** Mark one planned beat as accepted; regen keeps it. */
function acceptSlot(plan, index) {
  const slot = findSlot(plan, index);
  if (!slot.event_slug) throw new SimError('slot ' + index + ' 還沒有事件');
  slot.slot_status = 'accepted';
  return slot;
}

/** Reject one beat with a reason and remember the event for later regens. */
function rejectSlot(plan, index, reason) {
  if (typeof reason !== 'string' || !reason.trim()) throw new SimError('plan reject 需要 --reason');
  const slot = findSlot(plan, index);
  slot.slot_status = 'rejected';
  if (slot.event_slug && !(plan.rejected_events || []).some((item) => item.event_slug === slot.event_slug)) {
    if (!Array.isArray(plan.rejected_events)) plan.rejected_events = [];
    plan.rejected_events.push({ event_slug: slot.event_slug, reason: reason.trim() });
  }
  return slot;
}

function resolveTrait(catalog, id) {
  const trait = catalog.traitById.get(id);
  return trait ? trait.name + '（' + trait.group + '）' : id;
}

function resolveSkill(catalog, id, level) {
  const skill = catalog.skillById.get(id);
  if (!skill) return id + ' L' + level;
  const step = (skill.levels || []).find((item) => item.level === level);
  return skill.name + ' L' + level + (step ? '：' + step.effect : '');
}

/**
 * Traits a character effectively has: their own static traits plus what they
 * inherit from species and current faction roles. Inheritance is derived, so
 * leaving a faction loses its traits without deleting anything.
 */
function personGrantFacts(person) {
  const facts = { age: person.age, health: person.health, stress: person.stress };
  if (typeof person.species_slug === 'string') facts.species = person.species_slug;
  for (const entry of person.static_traits || []) {
    const id = isObject(entry) ? entry.trait_slug : entry;
    if (typeof id === 'string') facts['trait:' + id] = true;
  }
  for (const entry of person.dynamic_traits || []) {
    const id = entryTarget(entry);
    if (typeof id !== 'string') continue;
    if (entry.kind === 'skill') facts['skill:' + id] = entry.level;
    else if (entry.kind === 'faction-role') facts['faction-role:' + id] = entry.role;
  }
  return facts;
}

const ROLE_WEIGHT = { leader: 3, officer: 2, member: 1 };

/** The faction title an entry refers to, if any. */
function factionTitleOf(faction, entry) {
  if (!faction || !entry || typeof entry.title_slug !== 'string') return null;
  return (Array.isArray(faction.titles) ? faction.titles : []).find((title) => title.id === entry.title_slug) || null;
}

/**
 * Rank inside and outside factions. A global-scope title counts toward social
 * standing; a faction-scope title only orders people inside that faction.
 * `inversions` marks where the two orders disagree by two or more levels.
 */
function personRank(person, catalog) {
  const rows = [];
  let global = 0;
  for (const entry of person.dynamic_traits || []) {
    if (!isObject(entry) || entry.kind !== 'faction-role') continue;
    const faction = catalog.factionById.get(entryTarget(entry));
    const title = factionTitleOf(faction, entry);
    const order = faction && Array.isArray(faction.hierarchy) && faction.hierarchy.length ? faction.hierarchy : null;
    const titleLevel = title ? title.level : (ROLE_WEIGHT[entry.role] || 0);
    const level = title && order && order.includes(title.id) ? order.indexOf(title.id) + 1 : titleLevel;
    const scope = title ? title.scope : (entry.role === 'leader' ? 'global' : 'faction');
    if (scope === 'global') global = Math.max(global, titleLevel);
    rows.push({
      faction: entry.id,
      name: faction ? faction.name : entry.id,
      role: entry.role,
      title: title ? title.id : null,
      title_name: title ? title.name : null,
      title_level: titleLevel,
      level,
      scope,
    });
  }
  const factions = rows.map((row) => {
    const gap = row.level - global;
    const direction = gap >= 2 ? 'inside-high' : gap <= -2 ? 'outside-high' : 'aligned';
    return { ...row, gap, direction };
  });
  return { global, factions, inversions: factions.filter((row) => row.direction !== 'aligned') };
}

function effectiveTraits(person, catalog) {
  const facts = personGrantFacts(person);
  const granted = (holder, id) => {
    const condition = holder && holder.grant_conditions && holder.grant_conditions[id];
    return condition === undefined || evaluateGrantCondition(condition, facts);
  };
  const sources = new Map();
  const add = (id, source) => {
    if (typeof id !== 'string') return;
    if (!sources.has(id)) sources.set(id, []);
    if (!sources.get(id).includes(source)) sources.get(id).push(source);
  };
  for (const entry of person.static_traits || []) add(isObject(entry) ? entry.trait_slug : entry, 'static');
  if (typeof person.species_slug === 'string') {
    const species = catalog.speciesById.get(person.species_slug);
    for (const id of (species && species.grants_traits) || []) {
      if (granted(species, id)) add(id, 'species:' + person.species_slug);
    }
  }
  for (const entry of person.dynamic_traits || []) {
    if (entry.kind !== 'faction-role') continue;
    const faction = catalog.factionById.get(entryTarget(entry));
    for (const id of (faction && faction.grants_traits) || []) {
      if (granted(faction, id)) add(id, 'faction:' + entryTarget(entry));
    }
    const title = factionTitleOf(faction, entry);
    for (const id of (title && title.grants_traits) || []) {
      if (granted(faction, id)) add(id, 'faction:' + entryTarget(entry) + '/' + title.id);
    }
  }
  return [...sources.entries()].map(([id, from]) => ({
    id, from, name: catalog.traitById.get(id)?.name || id,
  }));
}

/** A compact, resolved brief of current cast state and the planned beats. */
function buildBrief(plan, catalog, people) {
  const lines = [
    '卷 ' + plan.volume + '：第 ' + plan.chapter_start + '–' + plan.chapter_end + ' 章，起始月 ' + (plan.start_month || 9),
  ];
  for (const person of people) {
    lines.push('', person.name + '（' + person.character_slug + '，' + person.age + ' 歲）');
    const statics = (person.static_traits || []).map((entry) => {
      const id = isObject(entry) ? entry.trait_slug : entry;
      const marks = isObject(entry) ? '[' + (entry.awareness || 'known') + '/' + (entry.visibility || 'public') + ']' : '';
      return resolveTrait(catalog, id) + marks;
    });
    lines.push('  特質：' + (statics.join('、') || '無'));
    const inherited = effectiveTraits(person, catalog)
      .filter((item) => item.from.some((source) => source !== 'static'));
    if (inherited.length) {
      lines.push('  繼承：' + inherited.map((item) => item.name + '（' + item.from.join('、') + '）').join('、'));
    }
    const current = (person.dynamic_traits || []).map((entry) => {
      if (entry.kind === 'skill') {
        return resolveSkill(catalog, entryTarget(entry), entry.level) + (entry.visibility === 'secret' ? '（秘密）' : '');
      }
      if (entry.kind === 'faction-role') {
        const faction = catalog.factionById.get(entryTarget(entry));
        return '派閥：' + (faction ? faction.name : entryTarget(entry)) + '/' + entry.role + '（' + (entry.visibility || 'public') + '）';
      }
      if (entry.kind === 'place') return '場景：' + entryTarget(entry);
      if (entry.kind === 'region') return '地點：' + entryTarget(entry);
      if (entry.kind === 'student') return '學生：' + entry.stage + ' ' + entry.year + ' 年';
      if (entry.kind === 'job') return '工作：' + entryTarget(entry);
      if (entry.kind === 'condition') return '狀態：' + entryTarget(entry) + ' ' + entry.severity;
      if (entry.kind === 'claim') return '主張：' + entryTarget(entry) + ' 強度 ' + entry.strength + '（' + entry.basis + '）';
      if (entry.kind === 'aversion') return '厭惡：' + entry.target_kind + ':' + entryTarget(entry) + ' ' + entry.severity + (entry.reason ? '（' + entry.reason + '）' : '');
      return entry.kind + ':' + entryTarget(entry);
    });
    lines.push('  現況：' + (current.join('、') || '無'));
    for (const outfit of (Array.isArray(person.outfit) ? person.outfit : [])) {
      if (!isObject(outfit) || !outfit.name) continue;
      const garments = (Array.isArray(outfit.garments) ? outfit.garments : [])
        .map((garment) => (isObject(garment) ? garment.name : '')).filter(Boolean);
      lines.push('  穿著：' + outfit.name
        + (outfit.occasion ? '（' + outfit.occasion + '）' : '')
        + (garments.length ? '／' + garments.join('、') : ''));
    }
    const init = isObject(person.init) ? person.init : {};
    const countHeld = (base, state) => (Array.isArray(state) ? state : Array.isArray(base) ? base : []).length;
    const holdings = [
      ['資源', init.holding_resource, person.holding_resource],
      ['知識', init.holding_knowledge, person.holding_knowledge],
      ['秘密', init.holding_secret, person.holding_secret],
      ['道具', init.holding_items, person.holding_items],
    ].map(([label, base, state]) => [label, countHeld(base, state)])
      .filter((pair) => pair[1] > 0);
    if (holdings.length) {
      lines.push('  持有：' + holdings.map((pair) => pair[0] + ' ' + pair[1]).join('、'));
    }
    const rank = personRank(person, catalog);
    if (rank.factions.length) {
      lines.push('  格差：全域 ' + rank.global + '；' + rank.factions.map((row) => row.name + ' 內 ' + row.level
        + (row.title_name ? '（' + row.title_name + '）' : '')
        + (row.direction === 'aligned' ? '' : '，' + (row.direction === 'inside-high' ? '內高外低' : '外高內低'))).join('、'));
    }
    const wishes = (person.wishes || []).map((wish) => {
      const text = wish.target_kind === 'skill' ? resolveSkill(catalog, wish.target_slug, wish.level) : resolveTrait(catalog, wish.target_slug);
      return text + (wish.why ? '（' + wish.why + '）' : '');
    });
    lines.push('  渴望：' + (wishes.join('、') || '無'));
  }
  lines.push('', '已排：');
  for (const slot of plan.slots) {
    if (!slot.event_slug && !slot.goal) continue;
    lines.push('  ' + slot.index + '  第' + slot.chapter + '章  ' + (isInt(slot.month) ? slot.month + '月' : '--月')
      + '  [' + slot.slot_status + ']  ' + (slot.name || '')
      + (slot.goal ? ' → ' + slot.goal : '') + (slot.emotion ? '／' + slot.emotion : '')
      + (slot.place ? ' @' + slot.place : ''));
  }
  const factionIds = new Set(people.flatMap((person) => (person.dynamic_traits || [])
    .filter((entry) => entry.kind === 'faction-role').map((entry) => entryTarget(entry))));
  for (const id of [...factionIds].sort()) {
    const faction = catalog.factionById.get(id);
    if (!faction) continue;
    const parts = [faction.name + '（' + faction.slug + '）'];
    if (faction.kind) parts.push('種類 ' + faction.kind);
    if (isInt(faction.power)) parts.push('影響力 ' + faction.power);
    if (faction.stance) parts.push('立場 ' + faction.stance);
    if (Array.isArray(faction.demands) && faction.demands.length) parts.push('訴求 ' + faction.demands.join('、'));
    lines.push('派閥：' + parts.join('／'));
  }
  const placeIds = new Set(people.flatMap((person) => (person.dynamic_traits || [])
    .filter((entry) => entry.kind === 'place').map((entry) => entryTarget(entry))));
  for (const id of [...placeIds].sort()) {
    const place = catalog.places.find((item) => item.id === id);
    if (!place) continue;
    const attributes = place.attributes || {};
    const parts = [place.name + '（' + place.slug + '）', '地形 ' + place.terrain];
    for (const field of ['travel_danger', 'fertility', 'supply_limit']) {
      if (isInt(attributes[field])) parts.push(field + ' ' + attributes[field]);
    }
    if (attributes.atmosphere) parts.push('氣氛 ' + attributes.atmosphere);
    if (isObject(place.senses)) {
      for (const [sense, text] of Object.entries(place.senses)) parts.push(sense + '：' + text);
    }
    lines.push('場景：' + parts.join('／'));
  }
  const castSlugs = new Set(people.map((person) => person.character_slug));
  for (const item of catalog.items) {
    const holder = parsePartyRef(item.holder_id);
    if (holder === null) continue;
    const held = holder.kind === 'character'
      ? castSlugs.has(holder.id)
      : factionIds.has(holder.id);
    if (!held) continue;
    const party = (ref) => ref.kind === 'faction' ? (catalog.factionById.get(ref.id)?.slug ?? ref.id) : ref.id;
    const parts = [item.name + '（' + item.slug + '）', item.category, '持有 ' + holder.kind + ':' + party(holder)];
    const owner = parsePartyRef(item.owner_id);
    if (owner !== null) parts.push('所有 ' + owner.kind + ':' + party(owner));
    if (isInt(item.integrity)) parts.push('完好 ' + item.integrity);
    if (item.description) parts.push(item.description);
    lines.push('道具：' + parts.join('／'));
  }
  if ((plan.rejected_events || []).length) {
    lines.push('', '避開：');
    for (const item of plan.rejected_events) lines.push('  ' + item.event_slug + '：' + item.reason);
  }
  return lines.join('\n');
}

/**
 * One registry row per catalog object: type, readable id, display name and an
 * MD5 fingerprint of type:id. The fingerprint is stable under a rename and is
 * used for lookup and collision checks, not as the primary id.
 */
function registryEntries(catalog) {
  const groups = [
    ['trait', catalog.traits],
    ['skill', catalog.skills],
    ['faction', catalog.factions],
    ['place', catalog.places],
    ['event', catalog.events],
    ['calendar-event', catalog.calendar],
    ['decision', catalog.decisions],
    ['desire', catalog.desires],
    ['intimacy-profile', catalog.intimacy],
  ];
  const entries = [];
  const byMd5 = new Map();
  for (const [type, items] of groups) {
    const names = new Set();
    for (const item of items) {
      const md5 = crypto.createHash('md5').update(type + ':' + item.id).digest('hex');
      if (byMd5.has(md5)) throw new SimError('MD5 衝突：' + byMd5.get(md5) + ' 與 ' + type + ':' + item.id);
      byMd5.set(md5, type + ':' + item.id);
      if (names.has(item.name)) throw new SimError(type + ' 名稱重複：' + item.name);
      names.add(item.name);
      entries.push({ type, id: item.id, name: item.name, md5 });
    }
  }
  return entries.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
}

const CHANGE_ACTIONS = new Set(['add', 'set', 'remove']);

function traitMap(person) {
  return new Map((person.dynamic_traits || []).map((entry) => [entry.kind + ':' + entryTarget(entry), entry]));
}

/** Field-level drift between the on-disk state and a replayed state. */
function diffPerson(disk, replayed) {
  const drift = [];
  const before = traitMap(disk);
  const after = traitMap(replayed);
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (JSON.stringify(before.get(key)) !== JSON.stringify(after.get(key))) {
      drift.push({ field: 'dynamic_traits.' + key, disk: before.get(key) ?? null, replayed: after.get(key) ?? null });
    }
  }
  for (const field of ['static_traits', 'wishes', 'health', 'stress']) {
    if (JSON.stringify(disk[field]) !== JSON.stringify(replayed[field])) {
      drift.push({ field, disk: disk[field] ?? null, replayed: replayed[field] ?? null });
    }
  }
  return drift;
}

/**
 * Replay a chapter-ordered state-change document onto personal state drafts.
 * Nothing is written here; the caller decides between check and write.
 */
function replayChanges(people, changeDoc, catalog) {
  if (!isObject(changeDoc) || !Array.isArray(changeDoc.changes)) {
    throw new SimError('變更文件必須是物件且有 changes 陣列');
  }
  const byId = new Map(people.map((person) => [person.character_id, person]));
  const drafts = new Map();
  const lines = [];
  const warnings = [];
  const ordered = changeDoc.changes
    .map((change, index) => ({ change, index }))
    .sort((left, right) => (left.change.chapter - right.change.chapter) || (left.index - right.index));
  for (const { change } of ordered) {
    if (!isObject(change)) throw new SimError('每一筆變更都必須是物件');
    if (!isInt(change.chapter) || change.chapter < 1) throw new SimError('chapter 必須是 >= 1 的整數');
    if (typeof change.character_id !== 'string' || !byId.has(change.character_id)) {
      throw new SimError('未知角色：' + change.character_id);
    }
    if (!CHANGE_ACTIONS.has(change.state_action)) throw new SimError('action 必須是 add、set 或 remove');
    const origin = byId.get(change.character_id);
    if (!drafts.has(change.character_id)) drafts.set(change.character_id, structuredClone(origin));
    const person = drafts.get(change.character_id);
    const where = origin.character_slug + ' 第' + change.chapter + '章';
    if (change.state_action === 'remove') {
      // 條目的身分是 target（skill 是 target_slug、trait 是 trait_slug），不是不存在的 entry.id。
      const target = change.entry_slug ?? change.id;
      const before = person.dynamic_traits.length;
      person.dynamic_traits = person.dynamic_traits.filter(
        (entry) => !(entry.kind === change.kind && entryTarget(entry) === target),
      );
      if (person.dynamic_traits.length === before) warnings.push(where + '：要移除的 ' + change.kind + ':' + target + ' 不存在');
      else lines.push(where + '：- ' + change.kind + ':' + target);
    } else {
      const entry = change.entry;
      if (!isObject(entry) || typeof entry.kind !== 'string' || entryTarget(entry) === undefined) {
        throw new SimError('add／set 需要 entry {kind, target_id 或 target_slug, ...}');
      }
      const index = person.dynamic_traits.findIndex((item) => item.kind === entry.kind && entryTarget(item) === entryTarget(entry));
      if (index === -1) {
        person.dynamic_traits.push(structuredClone(entry));
        lines.push(where + '：+ ' + entry.kind + ':' + entry.id);
      } else {
        person.dynamic_traits[index] = structuredClone(entry);
        lines.push(where + '：= ' + entry.kind + ':' + entry.id);
      }
    }
    const report = validatePersonState(person, catalog);
    if (report.errors.length) {
      throw new SimError(where + ' 重播後不合法，未寫入：\n' + formatReport(origin.character_slug, report));
    }
  }
  return { drafts, lines, warnings };
}

/**
 * Project one character to a chapter: replay the ordered deltas up to that
 * chapter and return the full value. The base person is never mutated.
 * Derived fields are recomputed here, never stored.
 */
function snapshotPerson(person, changeDoc, chapter, catalog) {
  if (!isInt(chapter) || chapter < 1) throw new SimError('chapter 必須是 >= 1 的整數');
  const changes = Array.isArray(changeDoc?.changes) ? changeDoc.changes : [];
  const upTo = changes.filter((change) => isInt(change?.chapter) && change.chapter <= chapter);
  const replay = replayChanges([structuredClone(person)], { changes: upTo }, catalog);
  const value = replay.drafts.get(person.character_id) ?? structuredClone(person);
  const age = isInt(value.age) ? value.age : person.age;
  return {
    ...value,
    chapter,
    age_at_chapter: age,
    is_adult: isInt(age) ? age >= ADULT_MINIMUM_AGE : false,
    rank: personRank(value, catalog),
  };
}

/** Field-level highlight of a replayed change set, including rank movement. */
function previewChanges(people, changeDoc, catalog) {
  const replay = replayChanges(people, changeDoc, catalog);
  const byId = new Map(people.map((person) => [person.character_id, person]));
  const rows = [];
  for (const [id, draft] of replay.drafts) {
    const disk = byId.get(id);
    const changes = diffPerson(disk, draft).map((item) => {
      const pick = (entry) => (isObject(entry) ? (entry.level ?? entry.amount ?? entry.id ?? null) : entry);
      const before = pick(item.disk);
      const after = pick(item.replayed);
      const direction = isInt(before) && isInt(after) ? (after > before ? 'up' : after < before ? 'down' : 'same') : 'changed';
      return { field: item.field, before: before ?? null, after: after ?? null, direction };
    });
    const beforeRank = personRank(disk, catalog);
    const afterRank = personRank(draft, catalog);
    rows.push({
      character: disk.character_slug,
      changes,
      rank: { before: beforeRank.global, after: afterRank.global, inversions: afterRank.inversions },
    });
  }
  return { rows, warnings: replay.warnings };
}

/** Chapter number from a record file name (`ch-003.md`, `第3章.md`) or its heading. */
function recordChapter(name, text) {
  const fromName = /^(?:ch-|第)(\d+)/.exec(name);
  if (fromName) return Number(fromName[1]);
  const heading = /^#\s*第(\d+)章/m.exec(text);
  return heading ? Number(heading[1]) : null;
}

/** Contents of every ```changes fenced block, in file order. */
function changeBlocks(text) {
  const blocks = [];
  let open = null;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const fence = /^```(.*)$/.exec(line);
    if (!fence) {
      if (open !== null) open.push(line);
      continue;
    }
    if (open === null) {
      if (fence[1].trim() === 'changes') open = [];
    } else {
      blocks.push(open.join('\n'));
      open = null;
    }
  }
  if (open !== null) blocks.push(open.join('\n'));
  return blocks;
}

/**
 * Read chapter records, replay their machine-readable changes onto personal
 * states, and report drift. Read-only: it never writes a file.
 */
function reconcileBook(book, catalog) {
  const layout = layoutLib.resolveBookLayout(book);
  const tracking = layout.dirs.tracking;
  const personalDir = path.join(tracking, 'personal');
  if (!isDir(personalDir)) throw new SimError('角色狀態目錄不存在：' + personalDir);
  const people = loadPeople(personalDir, catalog);
  const recordsDir = layout.dir('tracking.records');
  const skipped = [];
  const changes = [];
  let records = 0;
  if (isDir(recordsDir)) {
    for (const name of fs.readdirSync(recordsDir).filter((entry) => entry.endsWith('.md')).sort()) {
      records += 1;
      const text = fs.readFileSync(path.join(recordsDir, name), 'utf8');
      const chapter = recordChapter(name, text);
      const blocks = changeBlocks(text);
      if (!blocks.length) {
        skipped.push({ record: name, reason: '沒有 changes 區塊' });
        continue;
      }
      for (const raw of blocks) {
        let document;
        try {
          document = JSON.parse(raw);
        } catch {
          skipped.push({ record: name, reason: 'changes 區塊不是合法 JSON' });
          continue;
        }
        if (!isObject(document) || !Array.isArray(document.changes)) {
          skipped.push({ record: name, reason: 'changes 區塊缺少 changes 陣列' });
          continue;
        }
        const blockChapter = isInt(document.chapter) ? document.chapter : chapter;
        for (const change of document.changes) {
          if (!isObject(change)) throw new SimError(name + '：changes 內每一筆都必須是物件');
          const withChapter = isInt(change.chapter) ? change : { ...change, chapter: blockChapter };
          if (!isInt(withChapter.chapter)) {
            skipped.push({ record: name, reason: '無法判斷章節' });
            continue;
          }
          changes.push(withChapter);
        }
      }
    }
  }
  const replayed = replayChanges(people, { changes }, catalog);
  const drift = [];
  for (const [id, draft] of replayed.drafts) {
    const disk = people.find((person) => person.character_id === id);
    const items = diffPerson(disk, draft);
    if (items.length) drift.push({ character: disk.character_slug, drift: items });
  }
  return {
    schema: 'story-sim/v1',
    ok: drift.length === 0,
    records,
    changes: changes.length,
    people: drift,
    warnings: replayed.warnings,
    skipped,
  };
}

function formatPlan(plan) {
  const lines = ['卷 ' + plan.volume + '（第 ' + plan.chapter_start + '–' + plan.chapter_end + ' 章）'];
  for (const slot of plan.slots) {
    const time = isInt(slot.month) ? String(slot.month).padStart(2, '0') + '月' : '--月';
    lines.push(
      ' ' + String(slot.index).padStart(2, '0')
      + '  第' + String(slot.chapter).padStart(3, '0') + '章  ' + time
      + '  ' + String(slot.slot_status).padEnd(9)
      + '  ' + (slot.name || '（空）')
      + (slot.score ? '  score ' + slot.score : '')
      + (slot.reason ? '  ' + slot.reason : ''),
    );
  }
  return lines.join('\n');
}

function intOption(options, name, fallback) {
  const raw = options.values[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new SimError('--' + name + ' 需要整數');
  return value;
}

function requiredOption(options, name) {
  const raw = options.values[name];
  if (raw === undefined) throw new SimError('缺少 --' + name);
  return raw;
}

function parseIndexSet(raw) {
  const set = new Set();
  if (!raw) return set;
  for (const part of String(raw).split(',')) {
    const value = Number(part.trim());
    if (!Number.isInteger(value) || value < 1 || value > SLOTS_PER_VOLUME) {
      throw new SimError('--keep 只接受 1..12，收到：' + part);
    }
    set.add(value);
  }
  return set;
}

function parseArgs(argv) {
  const options = { json: false, data: DEFAULT_DATA_DIR, positional: [], values: {}, flags: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === 'json') {
      options.json = true;
      continue;
    }
    if (name === 'help') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      options.values[name] = next;
      index += 1;
    } else {
      options.flags[name] = true;
    }
  }
  if (options.values.data) options.data = path.resolve(options.values.data);
  return options;
}

function allowOutside(options) {
  return options.flags['allow-outside'] === true;
}

// ---------------------------------------------------------------------------
// Legacy key migration (camelCase -> snake_case).
// ---------------------------------------------------------------------------

/** The pre-contract JSON names; canonical documents never use them. */
const LEGACY_FIELD_NAMES = Object.freeze({
  adultOnly: 'adult_only',
  ageMin: 'age_min',
  chapterEnd: 'chapter_end',
  chapterMin: 'chapter_min',
  chapterStart: 'chapter_start',
  charactersMin: 'characters_min',
  club: 'faction',
  createdAt: 'created_at',
  eventId: 'event_slug',
  eventTags: 'event_tags',
  heightCm: 'height_cm',
  minAge: 'min_age',
  monthEnd: 'month_end',
  monthStart: 'month_start',
  relatedTraits: 'related_traits',
  relationsMin: 'relations_min',
  schemaVersion: 'schema_version',
  skillsMin: 'skills_min',
  skinTone: 'skin',
  stateMax: 'state_max',
  stateMin: 'state_min',
  traitsAll: 'traits_all',
  traitsAny: 'traits_any',
  traitsNone: 'traits_none',
  weightKg: 'weight_kg',
  content: 'text',
  value: 'setting_value',
});

/**
 * Convert the two legacy person-state containers whose shape changed, not just
 * their names: traits (string ids) and skills (old numeric map or array).
 * Only documents that look like a person state are touched. A legacy numeric
 * skill map is refused instead of guessed, because a 0..100 value cannot be
 * mapped back to a catalog level.
 */
function migratePersonStateShapes(document, changes = [], where = '$') {
  if (!isObject(document) || !isInt(document.age)) return changes;
  if (typeof document.character !== 'string' && typeof document.character_slug !== 'string') return changes;
  renameShapeField(document, 'character', 'character_slug', changes, where);
  renameShapeField(document, 'appearance', 'body', changes, where);
  if (Object.prototype.hasOwnProperty.call(document, 'traits')) {
    const legacy = document.traits;
    if (!Array.isArray(legacy)) throw new SimError(where + '.traits 不是陣列，無法自動遷移成 static_traits');
    const converted = legacy.map((entry) => {
      if (typeof entry === 'string') return { trait_slug: entry };
      if (isObject(entry) && typeof entry.trait_slug === 'string') return entry;
      if (isObject(entry) && typeof entry.id === 'string') {
        const { id, ...rest } = entry;
        return { trait_slug: id, ...rest };
      }
      throw new SimError(where + '.traits 有無法辨識的項目，請先手動整理成 {trait_slug}');
    });
    if (document.static_traits === undefined) {
      document.static_traits = converted;
    } else {
      const seen = new Set(document.static_traits.map((entry) => entry && entry.trait_slug));
      for (const entry of converted) {
        if (seen.has(entry.trait_slug)) continue;
        document.static_traits.push(entry);
        seen.add(entry.trait_slug);
      }
    }
    delete document.traits;
    changes.push(where + '.traits -> static_traits');
  }
  if (Object.prototype.hasOwnProperty.call(document, 'skills')) {
    const legacy = document.skills;
    const entries = [];
    if (Array.isArray(legacy)) {
      for (const entry of legacy) {
        if (!isObject(entry) || typeof entry.id !== 'string') {
          throw new SimError(where + '.skills 有無法辨識的項目，請先手動整理成 {id, level}');
        }
        const normalized = typeof entry.kind === 'string' ? { ...entry } : { kind: 'skill', ...entry };
        if (normalized.id !== undefined && normalized.target_slug === undefined) {
          normalized.target_slug = normalized.id;
          delete normalized.id;
        }
        entries.push(normalized);
      }
    } else if (isObject(legacy)) {
      const filled = Object.entries(legacy).filter(([, value]) => value !== 0 && value !== null && value !== undefined);
      if (filled.length) {
        throw new SimError(where + '.skills 是舊的數值表，無法自動決定等級；請手動改成 dynamic_traits 的 skill 條目');
      }
    } else {
      throw new SimError(where + '.skills 既不是陣列也不是物件，無法自動遷移');
    }
    const list = Array.isArray(document.dynamic_traits) ? document.dynamic_traits : [];
    const seen = new Set(list.map((entry) => entry && entry.kind + ':' + entry.id));
    for (const entry of entries) {
      const key = entry.kind + ':' + entryTarget(entry);
      if (seen.has(key)) continue;
      list.push(entry);
      seen.add(key);
    }
    document.dynamic_traits = list;
    delete document.skills;
    changes.push(where + '.skills -> dynamic_traits');
  }
  for (const [index, entry] of (Array.isArray(document.history) ? document.history : []).entries()) {
    // 一筆親歷選的是「要經歷哪個事件」，那個 id 是事件目錄的 slug，不是事件實例的 x-tag；
    // `event` 與中間那版 `event_id` 都是同一個值，都收到 event_slug。
    renameShapeField(entry, 'event', 'event_slug', changes, where + '.history[' + index + ']');
    renameShapeField(entry, 'event_id', 'event_slug', changes, where + '.history[' + index + ']');
    renameShapeField(entry, 'option', 'option_slug', changes, where + '.history[' + index + ']');
  }
  for (const [index, relation] of (Array.isArray(document.relations) ? document.relations : []).entries()) {
    renameShapeField(relation, 'target', 'target_character_id', changes, where + '.relations[' + index + ']');
    renameShapeField(relation, 'target_character_slug', 'target_character_id', changes, where + '.relations[' + index + ']');
    renameShapeField(relation && relation.intimacy, 'intimacy_profile', 'intimacy_profile_slug', changes,
      where + '.relations[' + index + '].intimacy');
  }
  return changes;
}

/** Rename one persisted key, refusing to guess when both names hold different values. */
function renameShapeField(object, oldKey, newKey, changes, where) {
  if (!isObject(object) || !Object.prototype.hasOwnProperty.call(object, oldKey)) return;
  if (object[newKey] !== undefined && JSON.stringify(object[newKey]) !== JSON.stringify(object[oldKey])) {
    throw new SimError('鍵名衝突：' + where + ' 同時有 ' + oldKey + ' 與 ' + newKey);
  }
  object[newKey] = object[oldKey];
  delete object[oldKey];
  changes.push(where + '.' + oldKey + ' -> ' + newKey);
}

/**
 * Rename a sequence document's event reference. The key is required by
 * oh-story/sequence/v1, so an old document is invalid until it is renamed.
 * Only documents of that kind are touched; nothing else is renamed by name.
 */
function migrateSequenceShapes(document, changes = [], where = '$') {
  if (!isObject(document) || document.kind !== 'sequence') return changes;
  renameShapeField(document, 'event_id', 'plot_event_ref', changes, where);
  return changes;
}

/** Rename the volume-plan option key; the CLI flag stays --option. */
function migrateVolumePlanShapes(document, changes = [], where = '$') {
  if (!isObject(document) || !Array.isArray(document.slots)) return changes;
  document.slots.forEach((slot, index) => {
    renameShapeField(slot, 'option', 'option_slug', changes, where + '.slots[' + index + ']');
  });
  return changes;
}

/** Rename legacy keys in place; returns one "where: old -> new" line per change. */
function migrateLegacyKeys(value, changes = [], where = '$') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => migrateLegacyKeys(item, changes, where + '[' + index + ']'));
    return changes;
  }
  if (value === null || typeof value !== 'object') return changes;
  for (const key of Object.keys(value)) {
    const next = LEGACY_FIELD_NAMES[key];
    if (next === undefined) {
      migrateLegacyKeys(value[key], changes, where + '.' + key);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(value, next)
      && JSON.stringify(value[next]) !== JSON.stringify(value[key])) {
      throw new SimError('鍵名衝突：' + where + ' 同時有 ' + key + ' 與 ' + next);
    }
    value[next] = value[key];
    delete value[key];
    changes.push(where + '.' + key + ' -> ' + next);
    migrateLegacyKeys(value[next], changes, where + '.' + next);
  }
  return changes;
}

function jsonFiles(target) {
  const full = path.resolve(target);
  if (!fs.existsSync(full)) return [];
  if (!isDir(full)) return [full];
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.json')) out.push(child);
    }
  };
  walk(full);
  return out.sort();
}

/** Plan or apply the legacy-key migration over files and directories. */
function migrateKeys(paths, options = {}) {
  const rows = [];
  for (const target of paths) {
    for (const file of jsonFiles(target)) {
      const before = fs.readFileSync(file, 'utf8');
      let document;
      try {
        document = JSON.parse(before);
      } catch (error) {
        throw new SimError('不是合法 JSON：' + file + '（' + error.message + '）');
      }
      const changes = migratePersonStateShapes(document);
      migrateVolumePlanShapes(document, changes);
      migrateSequenceShapes(document, changes);
      migrateLegacyKeys(document, changes);
      const after = changes.length ? JSON.stringify(document, null, 2) + '\n' : before;
      const changed = after !== before;
      if (options.apply === true && changed) fs.writeFileSync(file, after);
      rows.push({ path: file, changes: changes.length, action: !changed ? 'unchanged' : options.apply === true ? 'updated' : 'pending' });
    }
  }
  return { rows, changed: rows.filter((row) => row.action !== 'unchanged').length };
}

const USAGE = [
  '用法：',
  '  node story-sim.js validate [--data <dir>] [--json]',
  '  node story-sim.js check-state <file-or-dir> [--data <dir>] [--json]',
  '  node story-sim.js catalog [--data <dir>] [--json]',
  '  node story-sim.js registry [--data <dir>] [--json]',
  '  node story-sim.js effective --states <dir> [--json]',
  '  node story-sim.js derive --settings <dir> --states <dir> [--dry-run] [--allow-outside]',
  '  node story-sim.js replay --states <dir> --changes <file> [--write] [--json] [--allow-outside]',
  '  node story-sim.js preview --states <dir> --changes <file> [--json]',
  '  node story-sim.js snapshot --states <dir> --changes <file> --chapter N [--json]',
  '  node story-sim.js reconcile --book <dir> [--strict] [--json]',
  '  node story-sim.js npc [--seed N] [--name 名字] [--age N] [--faction id] [--out <file>] [--allow-outside]',
  '  node story-sim.js plan init --out <file> [--volume N] [--chapters N] [--chapter-start N] [--start-month N] [--events a,b] [--allow-outside]',
  '  node story-sim.js plan regen --file <file> [--keep 1,3,5] [--seed N] [--states <dir>] [--start-month N] [--allow-outside]',
  '  node story-sim.js plan edit --file <file> --slot N [--event id] [--month N] [--chapter N] [--cast a,b] [--option id] [--point where[:id]] [--allow-outside]',
  '  node story-sim.js plan apply --file <file> --states <dir> [--dry-run] [--json] [--allow-outside]  # 附 point 的格子會追加觸發記錄到 tracking/records/；派系／世界觀只交 patch，不寫 tracking 檔',
  '  node story-sim.js plan accept --file <file> --slot N [--allow-outside]',
  '  node story-sim.js plan reject --file <file> --slot N --reason <text> [--allow-outside]',
  '  node story-sim.js plan brief --file <file> --states <dir>',
  '  node story-sim.js plan show --file <file> [--json]',
  '  node story-sim.js migrate-keys [--book <dir>] [--path <file-or-dir>] [--apply] [--json]',
  '',
  '每一道命令都會從 --book、--states、--file、--out、--settings、--changes 或 --path 找到最近的書，',
  '把該書 .story/story-sim/ 的同名 catalog 檔疊在內建預設上；--data 則整份取代，不做疊加。',
].join('\n');

/**
 * Per-book catalog layers. An explicit --data replaces the defaults entirely;
 * otherwise the nearest book's .story/story-sim is layered over them.
 */
function resolveCatalogLayers(options) {
  if (options.values.data) return [];
  const start = options.values.book || options.values.states || options.values.file
    || options.values.out || options.values.settings || options.values.changes || options.values.path;
  if (!start) return [];
  const book = layoutLib.findBookRoot(start);
  if (!book) return [];
  const dir = bookCatalogDir(book);
  return isDir(dir) ? [dir] : [];
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(error.message + '\n' + USAGE + '\n');
    return 2;
  }
  if (options.help || options.positional.length === 0) {
    process.stdout.write(USAGE + '\n');
    return options.help ? 0 : 2;
  }
  const command = options.positional[0];
  try {
    const catalog = loadCatalog(options.data, resolveCatalogLayers(options));
    if (command === 'migrate-keys') {
      const targets = [];
      if (typeof options.values.book === 'string') {
        targets.push(path.join(options.values.book, 'tracking', 'personal'));
        targets.push(path.join(options.values.book, '.story', 'settings-log'));
        targets.push(path.join(options.values.book, '.story', 'candidates'));
      }
      if (typeof options.values.path === 'string') targets.push(options.values.path);
      if (targets.length === 0) {
        process.stderr.write('migrate-keys 需要 --book 或 --path\n' + USAGE + '\n');
        return 2;
      }
      const result = migrateKeys(targets, { apply: options.values.apply === true });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: 'story-sim-key-migration/v1', ...result }, null, 2) + '\n');
      } else {
        for (const row of result.rows) process.stdout.write(row.action + '  ' + row.path + '  ' + row.changes + '\n');
      }
      return 0;
    }
    if (command === 'validate') {
      const result = validateCatalog(catalog);
      if (options.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      } else {
        const counts = result.counts;
        process.stdout.write(formatReport(
          'story-sim validate (' + catalog.dataDir + ')\n  traits ' + counts.traits + ', skills ' + counts.skills
          + ', events ' + counts.events + ', decisions ' + counts.decisions,
          result,
        ) + '\n');
      }
      return result.errors.length ? 1 : 0;
    }
    if (command === 'check-state') {
      const target = options.positional[1];
      if (!target) {
        process.stderr.write('check-state 需要檔案或目錄\n' + USAGE + '\n');
        return 2;
      }
      const resolved = path.resolve(target);
      let result;
      let title;
      if (isDir(resolved)) {
        result = validatePersonDir(resolved, catalog);
        title = 'story-sim check-state ' + resolved + ' (' + result.files + ' file(s))';
      } else if (isFile(resolved)) {
        const state = readJson(resolved);
        result = validatePersonState(state, catalog);
        title = 'story-sim check-state ' + resolved;
      } else {
        process.stderr.write('找不到：' + resolved + '\n');
        return 2;
      }
      if (options.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      } else {
        process.stdout.write(formatReport(title, result) + '\n');
      }
      return result.errors.length ? 1 : 0;
    }
    if (command === 'catalog') {
      const payload = {
        traits: catalog.traits.map((item) => ({ id: item.id, name: item.name, group: item.group })),
        skills: catalog.skills.map((item) => ({ id: item.id, name: item.name, levels: (item.levels || []).length })),
        events: catalog.events.map((item) => ({ id: item.id, name: item.name, tags: item.tags || [] })),
        decisions: catalog.decisions.map((item) => ({ id: item.id, name: item.name })),
        places: catalog.places.map((item) => ({ id: item.id, name: item.name, terrain: item.terrain, parent: item.parent ?? null })),
        items: catalog.items.map((item) => ({ id: item.id, name: item.name, category: item.category })),
      };
      if (options.json) {
        process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
      } else {
        for (const [kind, items] of Object.entries(payload)) {
          process.stdout.write(kind + ':\n');
          for (const item of items) {
            process.stdout.write('  ' + item.id + '  ' + item.name + (item.group ? ' (' + item.group + ')' : '') + '\n');
          }
        }
      }
      return 0;
    }
    if (command === 'npc') {
      const state = generateNpc(catalog, {
        seed: intOption(options, 'seed', 1),
        name: options.values.name,
        age: intOption(options, 'age', undefined),
        faction: options.values.faction,
        slug: options.values.slug,
      });
      const result = validatePersonState(state, catalog);
      if (result.errors.length) {
        process.stderr.write(formatReport('npc 產生失敗', result) + '\n');
        return 1;
      }
      const text = JSON.stringify(state, null, 2) + '\n';
      if (options.values.out) {
        fs.writeFileSync(writeTarget(options.values.out, allowOutside(options), '--out'), text, 'utf8');
      } else {
        process.stdout.write(text);
      }
      return 0;
    }
    if (command === 'registry') {
      const entries = registryEntries(catalog);
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema_version: 1, kind: 'registry', entries }, null, 2) + '\n');
      } else {
        for (const entry of entries) {
          process.stdout.write(entry.type.padEnd(17) + entry.id.padEnd(20) + entry.name + '  ' + entry.md5 + '\n');
        }
      }
      return 0;
    }
    if (command === 'effective') {
      const statesDir = requiredOption(options, 'states');
      const payload = loadPeople(statesDir, catalog).map((person) => ({
        character: person.character_slug,
        name: person.name,
        species: person.species_slug ?? null,
        traits: effectiveTraits(person, catalog),
        rank: personRank(person, catalog),
      }));
      if (options.json) {
        process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
      } else {
        for (const person of payload) {
          process.stdout.write(person.name + '（' + person.character + '）' + (person.species_slug ? ' 種族 ' + person.species_slug : '') + '\n');
          for (const item of person.traits) {
            process.stdout.write('  ' + item.name + '（' + item.id + '）← ' + item.from.join('、') + '\n');
          }
          if (person.rank.factions.length) {
            process.stdout.write('  格差：全域 ' + person.rank.global + '\n');
            for (const row of person.rank.factions) {
              process.stdout.write('    ' + row.name + ' 內 ' + row.level + (row.title_name ? '（' + row.title_name + '）' : '')
                + (row.direction === 'aligned' ? '' : '，' + (row.direction === 'inside-high' ? '內高外低' : '外高內低')) + '\n');
            }
          }
        }
      }
      return 0;
    }
    if (command === 'replay') {
      const statesDir = writeTarget(requiredOption(options, 'states'), allowOutside(options), '--states');
      const changesFile = requiredOption(options, 'changes');
      const changeDoc = readJson(changesFile);
      const people = loadPeople(statesDir, catalog);
      const result = replayChanges(people, changeDoc, catalog);
      for (const line of result.lines) process.stdout.write('  ' + line + '\n');
      for (const line of result.warnings) process.stdout.write('  WARN ' + line + '\n');
      const drift = [];
      for (const [slug, draft] of result.drafts) {
        const disk = people.find((person) => person.character_slug === slug);
        for (const item of diffPerson(disk, draft)) drift.push({ character: slug, ...item });
      }
      if (options.json) {
        process.stdout.write(JSON.stringify({ changes: result.lines, warnings: result.warnings, drift }, null, 2) + '\n');
      } else if (drift.length) {
        for (const item of drift) {
          process.stdout.write('  DRIFT ' + item.character + ' ' + item.field + '\n');
        }
        process.stdout.write('  ' + drift.length + ' 處漂移：先修章節或改變更清單，再重播\n');
      } else {
        process.stdout.write('  沒有漂移\n');
      }
      if (!options.flags.write) return drift.length ? 1 : 0;
      for (const [slug, draft] of result.drafts) {
        if (typeof draft.character_id !== 'string' || !isXTagId(draft.character_id)) {
          throw new SimError('找不到角色狀態檔：' + slug);
        }
        fsSafe.writeAtomic(path.join(statesDir, draft.character_id + '.json'), JSON.stringify(draft, null, 2) + '\n');
      }
      process.stdout.write('  已寫回 ' + result.drafts.size + ' 個角色\n');
      return 0;
    }
    if (command === 'snapshot') {
      const statesDir = requiredOption(options, 'states');
      const changesFile = requiredOption(options, 'changes');
      const chapter = intOption(options, 'chapter');
      const changeDoc = readJson(changesFile);
      const payload = loadPeople(statesDir, catalog)
        .map((person) => snapshotPerson(person, changeDoc, chapter, catalog));
      if (options.json) {
        process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
      } else {
        for (const snap of payload) {
          process.stdout.write(snap.name + '（' + snap.character_slug + '）第 ' + snap.chapter + ' 章：'
            + snap.age_at_chapter + ' 歲' + (snap.is_adult ? '（成年）' : '（未成年）') + '，格差 ' + snap.rank.global + '\n');
        }
      }
      return 0;
    }
    if (command === 'preview') {
      const statesDir = requiredOption(options, 'states');
      const changesFile = requiredOption(options, 'changes');
      const people = loadPeople(statesDir, catalog);
      const result = previewChanges(people, readJson(changesFile), catalog);
      if (options.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      } else {
        for (const row of result.rows) {
          process.stdout.write(row.character + '\n');
          for (const item of row.changes) {
            const mark = item.direction === 'up' ? '↑' : item.direction === 'down' ? '↓' : '±';
            process.stdout.write('  ' + mark + ' ' + item.field + ' ' + item.before + ' → ' + item.after + '\n');
          }
          if (row.rank.before !== row.rank.after) {
            process.stdout.write('  格差 全域 ' + row.rank.before + ' → ' + row.rank.after + '\n');
          }
          for (const item of row.rank.inversions) {
            process.stdout.write('  ' + item.name + '：內 ' + item.level + ' / 外 ' + row.rank.after
              + (item.direction === 'inside-high' ? '（內高外低）' : '（外高內低）') + '\n');
          }
        }
        for (const line of result.warnings) process.stdout.write('  WARN ' + line + '\n');
      }
      return 0;
    }
    if (command === 'reconcile') {
      const book = path.resolve(requiredOption(options, 'book'));
      const result = reconcileBook(book, catalog);
      if (options.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      } else {
        process.stdout.write('story-sim reconcile ' + book + '\n');
        process.stdout.write('  records ' + result.records + ', changes ' + result.changes + '\n');
        for (const item of result.people) {
          for (const drift of item.drift) process.stdout.write('  DRIFT ' + item.character + ' ' + drift.field + '\n');
        }
        for (const line of result.warnings) process.stdout.write('  WARN ' + line + '\n');
        for (const item of result.skipped) process.stdout.write('  SKIP ' + item.record + ' ' + item.reason + '\n');
        const total = result.people.reduce((sum, item) => sum + item.drift.length, 0);
        process.stdout.write('  ' + (total ? total + ' 處漂移：只報告，未改檔' : '沒有漂移') + '\n');
      }
      return options.flags.strict && !result.ok ? 1 : 0;
    }
    if (command === 'derive') {
      const settingsDir = writeTarget(requiredOption(options, 'settings'), allowOutside(options), '--settings');
      const statesDir = writeTarget(requiredOption(options, 'states'), allowOutside(options), '--states');
      const results = deriveSettings(settingsDir, statesDir, catalog);
      let written = 0;
      for (const item of results) {
        process.stdout.write('  ' + item.slug + '（' + item.id + '）：' + (item.changes.length ? item.changes.join('、') : '無變更') + '\n');
        if (options.flags['dry-run'] || !item.changes.length) continue;
        if (!isDir(statesDir)) throw new SimError('角色狀態目錄不存在：' + statesDir);
        fsSafe.writeAtomic(item.target, JSON.stringify(item.person, null, 2) + '\n');
        written += 1;
      }
      process.stdout.write('  ' + (options.flags['dry-run'] ? 'dry-run：' : '已更新 ') + written + ' 個角色\n');
      return 0;
    }
    if (command === 'plan') {
      const sub = options.positional[1];
      if (sub === 'init') {
        const plan = newVolumePlan({
          volume: intOption(options, 'volume', 1),
          chapters: intOption(options, 'chapters', SLOTS_PER_VOLUME),
          chapter_start: intOption(options, 'chapter-start', 1),
          seed: intOption(options, 'seed', 1),
          start_month: intOption(options, 'start-month', 9),
        });
        const file = writeTarget(requiredOption(options, 'out'), allowOutside(options), '--out');
        const eventIds = options.values.events
          ? String(options.values.events).split(',').map((part) => part.trim()).filter(Boolean)
          : [];
        seedPlanEvents(plan, catalog, eventIds, plan.start_month);
        try {
          savePlanChecked(file, plan, catalog);
        } catch (error) {
          process.stderr.write(error.message + '\n');
          return 1;
        }
        process.stdout.write('已建立卷綱：' + path.resolve(file) + '\n' + formatPlan(plan) + '\n');
        return 0;
      }
      if (sub === 'regen') {
        const file = writeTarget(requiredOption(options, 'file'), allowOutside(options), '--file');
        const plan = readPlan(file);
        const people = loadPeople(options.values.states, catalog);
        const report = validatePlan(plan, catalog);
        if (report.errors.length) {
          process.stderr.write(formatReport('卷綱原有錯誤，先修好再重排', report) + '\n');
          return 1;
        }
        regenPlan(
          plan, catalog, people, parseIndexSet(options.values.keep),
          intOption(options, 'seed', plan.seed || 1), intOption(options, 'start-month', plan.start_month || 9),
        );
        let after;
        try {
          after = savePlanChecked(file, plan, catalog);
        } catch (error) {
          process.stderr.write(error.message + '\n');
          return 1;
        }
        process.stdout.write(formatPlan(plan) + '\n');
        process.stdout.write('  result: ' + after.errors.length + ' error(s), ' + after.warnings.length + ' warning(s)\n');
        return after.errors.length ? 1 : 0;
      }
      if (sub === 'edit') {
        const file = writeTarget(requiredOption(options, 'file'), allowOutside(options), '--file');
        const plan = readPlan(file);
        editSlot(plan, catalog, {
          slot: intOption(options, 'slot', undefined),
          event: options.values.event,
          month: options.values.month === undefined ? undefined : intOption(options, 'month'),
          chapter: options.values.chapter === undefined ? undefined : intOption(options, 'chapter'),
          cast: options.values.cast,
          option: options.values.option,
          point: options.values.point,
          goal: options.values.goal,
          emotion: options.values.emotion,
          stage: options.values.stage,
          note: options.values.note,
        });
        let report;
        try {
          report = savePlanChecked(file, plan, catalog);
        } catch (error) {
          process.stderr.write(error.message + '\n');
          return 1;
        }
        process.stdout.write(formatPlan(plan) + '\n');
        process.stdout.write('  result: ' + report.errors.length + ' error(s), ' + report.warnings.length + ' warning(s)\n');
        return 0;
      }
      if (sub === 'apply') {
        const file = writeTarget(requiredOption(options, 'file'), allowOutside(options), '--file');
        const statesDir = writeTarget(requiredOption(options, 'states'), allowOutside(options), '--states');
        const plan = readPlan(file);
        const report = validatePlan(plan, catalog);
        if (report.errors.length) {
          process.stderr.write(formatReport('卷綱有錯誤，先修好再套用', report) + '\n');
          return 1;
        }
        // 唯讀載入巨集狀態供派系效果使用；載不到就傳 null，走警告路徑。
        // story-sim 在這條路徑永不寫 tracking 檔：tracking_commit 是唯一寫者。
        const applyBookRoot = layoutLib.findBookRoot(statesDir) || statesDir;
        let trackingState = null;
        try {
          trackingState = require('./tracking_commit.js').loadState(applyBookRoot);
        } catch {
          trackingState = null;
        }
        const result = applyPlan(plan, catalog, loadPeople(statesDir, catalog), trackingState);
        const jsonDry = options.json && options.flags['dry-run'];
        if (!jsonDry) {
          for (const line of result.changes) process.stdout.write('  ' + line + '\n');
          for (const line of result.warnings) process.stdout.write('  WARN ' + line + '\n');
        }
        const patchTouched = Object.keys(result.trackingPatch.faction_snapshots).length
          + Object.keys(result.trackingPatch.world_snapshots).length;
        if (jsonDry) {
          const draftsObject = {};
          for (const [slug, draft] of result.drafts) draftsObject[slug] = draft;
          process.stdout.write(JSON.stringify({
            dryRun: true,
            updated: result.drafts.size,
            appliedSlots: [...result.applied].sort((a, b) => a - b),
            changes: result.changes,
            warnings: result.warnings,
            records: result.records,
            tracking_patch: result.trackingPatch,
            drafts: draftsObject,
          }, null, 2) + '\n');
          return 0;
        }
        if (options.flags['dry-run']) {
          process.stdout.write('  dry-run：' + result.drafts.size + ' 個角色、' + result.applied.size + ' 格，未寫入\n');
          if (patchTouched) process.stdout.write('  派系／世界觀變更（patch，不寫盤）：' + patchTouched + ' 段\n');
          return 0;
        }
        for (const [slug, draft] of result.drafts) {
          fsSafe.writeAtomic(path.join(statesDir, slug + '.json'), JSON.stringify(draft, null, 2) + '\n');
        }
        for (const slot of plan.slots) {
          if (result.applied.has(slot.index)) slot.slot_status = 'applied';
        }
        const after = savePlanChecked(file, plan, catalog);
        process.stdout.write('  已更新 ' + result.drafts.size + ' 個角色、' + result.applied.size
          + ' 格（' + after.errors.length + ' error(s), ' + after.warnings.length + ' warning(s)）\n');
        if (patchTouched) {
          // 只交 patch：寫 tracking 的權限在 tracking_commit，本指令不碰 tracking 檔。
          process.stdout.write('  派系／世界觀變更（patch，不寫盤）：' + patchTouched + ' 段\n');
        }
        if (result.records && result.records.length) {
          const bookRoot = layoutLib.findBookRoot(statesDir) || statesDir;
          const byChapter = new Map();
          for (const record of result.records) {
            if (!isInt(record.chapter) || record.chapter < 1) {
              process.stderr.write('  WARN 觸發記錄缺 chapter，略過：' + record.event_slug + '\n');
              continue;
            }
            if (!byChapter.has(record.chapter)) byChapter.set(record.chapter, []);
            byChapter.get(record.chapter).push(record);
          }
          for (const [chapter, rows] of [...byChapter.entries()].sort((a, b) => a[0] - b[0])) {
            // 只追加、永不重排：序號接在既有日誌最大序號之後。
            const existing = triggerLog.readTriggerLog(bookRoot, chapter);
            let maxOrdinal = 0;
            for (const row of existing) if (isInt(row.ordinal)) maxOrdinal = Math.max(maxOrdinal, row.ordinal);
            const next = [...existing];
            for (const row of rows) {
              maxOrdinal += 1;
              next.push({
                schema_version: 1,
                kind: 'trigger-record',
                id: pointKey(row.point) + ':' + row.event_slug,
                chapter,
                ordinal: maxOrdinal,
                ...row,
              });
            }
            const triggerFile = triggerLog.writeTriggerLog(bookRoot, chapter, next);
            process.stdout.write('  觸發記錄：第' + chapter + '章 追加 ' + rows.length + ' 筆（' + triggerFile + '）\n');
          }
        }
        return 0;
      }
      if (sub === 'accept' || sub === 'reject') {
        const file = writeTarget(requiredOption(options, 'file'), allowOutside(options), '--file');
        const plan = readPlan(file);
        if (sub === 'accept') acceptSlot(plan, intOption(options, 'slot', undefined));
        else rejectSlot(plan, intOption(options, 'slot', undefined), options.values.reason);
        try {
          savePlanChecked(file, plan, catalog);
        } catch (error) {
          process.stderr.write(error.message + '\n');
          return 1;
        }
        process.stdout.write(formatPlan(plan) + '\n');
        return 0;
      }
      if (sub === 'brief') {
        const file = requiredOption(options, 'file');
        const plan = readPlan(file);
        const people = loadPeople(requiredOption(options, 'states'), catalog);
        const text = buildBrief(plan, catalog, people);
        process.stdout.write(options.json ? JSON.stringify({ plan, people }, null, 2) + '\n' : text + '\n');
        return 0;
      }
      if (sub === 'show') {
        const plan = readPlan(requiredOption(options, 'file'));
        process.stdout.write(options.json ? JSON.stringify(plan, null, 2) + '\n' : formatPlan(plan) + '\n');
        return 0;
      }
      throw new SimError('plan 子指令必須是 init、regen、edit、apply、accept、reject、brief 或 show');
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write(error.message + '\n');
    return error instanceof SimError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  ADULT_MINIMUM_AGE,
  DEFAULT_DATA_DIR,
  CATALOG_FILES,
  LEGACY_FIELD_NAMES,
  PERSON_REQUIRED_FIELDS,
  DYNAMIC_TRAIT_KINDS,
  FACTION_ROLES,
  AWARENESSES,
  VISIBILITIES,
  STUDENT_STAGES,
  ABILITY_NAMES,
  GRANT_FACT_HEADS,
  personGrantFacts,
  SimError,
  checkSchema,
  createSchemaContext,
  createDataSchemaContext,
  classifyDocumentPath,
  loadCatalog,
  mergeCatalogItem,
  mergeCatalogDocs,
  bookCatalogDir,
  resolveCatalogLayers,
  validateCatalog,
  validatePersonState,
  validatePersonDir,
  validateConditions,
  validateEffects,
  generateNpc,
  migrateKeys,
  migrateLegacyKeys,
  migratePersonStateShapes,
  migrateVolumePlanShapes,
  migrateSequenceShapes,
  newVolumePlan,
  seedPlanEvents,
  regenPlan,
  editSlot,
  acceptSlot,
  rejectSlot,
  buildBrief,
  registryEntries,
  deriveSettings,
  profileRevision,
  replayChanges,
  previewChanges,
  snapshotPerson,
  reconcileBook,
  diffPerson,
  effectiveTraits,
  personRank,
  personFromSettings,
  mergeSettingsIntoPerson,
  applyPlan,
  savePlanChecked,
  validatePlan,
  scoreCandidate,
  monthOrder,
};
