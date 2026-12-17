'use strict';

/**
 * Person state: validate a person against the catalog, derive settings into a
 * person, replay chapter changes and project snapshots. It reads the catalog
 * by its projections and never requires story-sim.js itself.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const layoutLib = require('./layout.js');
const { evaluateGrantCondition } = require('./grant-condition.js');
const { XTAG_RE, isXTagId } = require('./x-tag.js');
const { ALLIANCE_KINDS, AWARENESSES, CHANGE_ACTIONS, DYNAMIC_TRAIT_KINDS, FACTION_ROLES, ID_RE, PERSON_REQUIRED_FIELDS, RELATION_KINDS, ROLE_WEIGHT, SLUG_RE, STUDENT_STAGES, VISIBILITIES } = require('./story-sim-constants.js');
const { ADULT_MINIMUM_AGE, SimError, collect, entryTarget, formatReport, isAdultTerm, isDir, isFile, isInt, isObject, readJson } = require('./story-sim-utils.js');
const { pick } = require('./story-sim-random.js');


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

module.exports = {
  changeBlocks,
  clampValue,
  deriveSettings,
  diffPerson,
  effectiveTraits,
  factionTitleOf,
  loadPeople,
  mergeSettingsIntoPerson,
  personFromSettings,
  personGrantFacts,
  personRank,
  previewChanges,
  profileRevision,
  readRoster,
  reconcileBook,
  recordChapter,
  replayChanges,
  resolveSkill,
  resolveTrait,
  settingsId,
  settingsSlug,
  snapshotPerson,
  traitMap,
  validateBody,
  validatePersonDir,
  validatePersonState,
};
