'use strict';

/**
 * One-off migration of legacy Markdown-era JSON shapes into the current keys.
 * It is not part of the simulation model: it only rewrites documents the CLI
 * was asked to migrate.
 */

const fs = require('node:fs');
const path = require('node:path');

const { SimError, entryTarget, isDir, isInt, isObject } = require('./story-sim-utils.js');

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

module.exports = {
  LEGACY_FIELD_NAMES,
  jsonFiles,
  migrateKeys,
  migrateLegacyKeys,
  migratePersonStateShapes,
  migrateSequenceShapes,
  migrateVolumePlanShapes,
  renameShapeField,
};
