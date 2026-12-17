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
const jsonSchema = require('./json-schema.js');
const { ABILITY_NAMES, ADULT_MINIMUM_AGE, SimError, collect, entryTarget, formatReport, isAdultTerm, isDir, isFile, isInt, isObject, readJson } = require('./story-sim-utils.js');
const { ALLIANCE_KINDS, AWARENESSES, CATALOG_FILES, CHANGE_ACTIONS, DEFAULT_DATA_DIR, DYNAMIC_TRAIT_KINDS, FACTION_EFFECT_FIELD, FACTION_ROLES, GRANT_FACT_HEADS, ID_RE, PERSON_REQUIRED_FIELDS, RELATION_KINDS, ROLE_WEIGHT, SLUG_RE, STUDENT_STAGES, VISIBILITIES } = require('./story-sim-constants.js');
const { checkSchema, createDataSchemaContext, createSchemaContext } = require('./schema-context.js');
const { bookCatalogDir, loadCatalog, mergeCatalogDocs, mergeCatalogItem, parsePartyRef, splitEffectKey, validateCatalog, validateConditions, validateEffects } = require('./catalog-validation.js');
const { clampValue, deriveSettings, diffPerson, effectiveTraits, loadPeople, mergeSettingsIntoPerson, personFromSettings, personGrantFacts, personRank, previewChanges, profileRevision, reconcileBook, replayChanges, resolveSkill, resolveTrait, snapshotPerson, validatePersonDir, validatePersonState } = require('./person-state.js');
const { SLOTS_PER_VOLUME, acceptSlot, applyPlan, buildBrief, editSlot, formatPlan, monthOrder, newVolumePlan, readPlan, regenPlan, rejectSlot, savePlanChecked, scoreCandidate, seedPlanEvents, validatePlan, writeTarget } = require('./volume-plan.js');
const { createRng, pick, randInt, shuffle } = require('./story-sim-random.js');
const { generateNpc } = require('./npc-generator.js');
const triggerLog = require('./trigger_log.js');

// 卷綱格子可選的觸發點座標；契約與 trigger-record schema 的 TriggerPoint 一致。


/** An item party is a Ref string; only a character or a faction can hold one. */

const MANUSCRIPT_PATH_RE = /(^|\/)(chapters\/[^/]+\.md|manuscript\.md)$/;
const EFFECT_PREFIXES = new Set(['trait', 'skill', 'relation']);
// 派系效果鍵：faction:<id>.influence。id 是追蹤條目用的派系鍵（也可與 catalog slug 相同）。
// 世界觀效果鍵：world:<topic>.<field>。topic 是追蹤條目用的世界觀主題，
// field 只能是字串陣列段落；facts 有結構、由作者手改，不在效果範圍。

// ---------------------------------------------------------------------------
// Minimal JSON Schema check for the story-sim schemas. It supports exactly the
// keywords those schemas use: $ref (local pointers and cross-file $id/relative
// path references), allOf, oneOf, type, const, enum, required, properties,
// additionalProperties, items, minItems, minLength, pattern, minimum and
// maximum. The schemas stay the single source of truth; this evaluator only
// knows how to read them.
// ---------------------------------------------------------------------------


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


/** Build one complete person state. Everything is seeded, so the same seed gives the same NPC. */

// ---------------------------------------------------------------------------
// Volume planning: 12 event slots per volume, partial regeneration.
// ---------------------------------------------------------------------------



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
