'use strict';

/**
 * Catalog loading and validation. The catalog is the CK3-like vocabulary a
 * book supplies (traits, skills, events, factions, places, items, species,
 * scales, intimacy profiles); the document schemas stay the authority and this
 * module only checks the data against them and the cross-entry rules.
 */

const fs = require('node:fs');
const path = require('node:path');

const { grantConditionFields } = require('./grant-condition.js');
const { XTAG_RE } = require('./x-tag.js');
const { collect, isAdultTerm, isDir, isInt, isObject, readJson, SimError } = require('./story-sim-utils.js');
const { CATALOG_FILES, DEFAULT_DATA_DIR, FACTION_EFFECT_FIELD, GRANT_FACT_HEADS, ID_RE, SLUG_RE } = require('./story-sim-constants.js');
const { checkSchema, createDataSchemaContext } = require('./schema-context.js');

const CATALOG_SCHEMA_FILE = 'catalog.schema.json';

const PARTY_REF_RE = /^(character|faction):(.*)$/;

const SCALAR_EFFECTS = new Set(['stress', 'health']);

const WORLD_EFFECT_FIELDS = new Set(['institutions', 'places', 'costs', 'open_threads']);

const CONDITION_KEYS = new Set([
  'traits_any', 'traits_all', 'traits_none', 'skills_min', 'state_min', 'state_max', 'tracking', 'chapter_min', 'age_min', 'expr',
]);

const STATE_FIELDS = new Set(['stress', 'health']);

const REQUIREMENT_EXTRA_KEYS = new Set(['characters_min', 'relations_min']);

const COST_KEYS = new Set(['chapter']);

const SKILL_GROUPS = new Set(['social', 'combat', 'knowledge', 'survival']);

const FAITH_STANCES = new Set(['unaware', 'astray', 'hostile', 'evil']);

const RELIGION_DICTION_SLOTS = [
  'high_god', 'house_of_worship', 'religious_text', 'religious_head', 'priest_male',
  'priest_female', 'devotee', 'divine_realm', 'afterlife_positive', 'afterlife_negative',
];

const TERRAINS = new Set([
  'plains', 'sea', 'coastal-sea', 'farmlands', 'hills', 'mountains', 'desert', 'desert-mountains',
  'oasis', 'jungle', 'forest', 'taiga', 'wetlands', 'steppe', 'floodplains', 'drylands', 'terraced-hills',
]);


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
function loadTitles(titleDir) {
  if (!titleDir || !isDir(titleDir)) return [];
  return fs.readdirSync(titleDir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const doc = readJson(path.join(titleDir, name));
      const body = isObject(doc?.sections?.title) ? doc.sections.title : {};
      return { ...body, id: doc?.id ?? body.id, slug: doc?.slug ?? body.slug, file: name };
    });
}

function loadCatalog(dataDir = DEFAULT_DATA_DIR, layers = [], titleDir = null) {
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
  catalog.religions = Array.isArray(docs.religions.religions) ? docs.religions.religions : [];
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
  catalog.titles = loadTitles(titleDir);
  catalog.titleById = new Map(catalog.titles.map((item) => [item.id, item]));
  catalog.titleBySlug = new Map(catalog.titles.map((item) => [item.slug, item]));
  catalog.placeIds = new Set(catalog.places.map((item) => item.id));
  catalog.itemIds = new Set(catalog.items.map((item) => item.id));
  catalog.speciesById = new Map(catalog.species.map((item) => [item.id, item]));
  catalog.desireById = new Map(catalog.desires.map((item) => [item.id, item]));
  catalog.calendarById = new Map(catalog.calendar.map((item) => [item.id, item]));
  catalog.factionById = new Map(catalog.factions.map((item) => [item.id, item]));
  catalog.factionBySlug = new Map(catalog.factions.map((item) => [item.slug, item]));
  catalog.religionIds = new Set(catalog.religions.map((item) => item.id));
  catalog.religionBySlug = new Map(catalog.religions.map((item) => [item.slug, item]));
  return catalog;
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
  checkUniqueIds(catalog.religions, 'religions', errors);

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
  validateTitles(catalog, errors);
  validateReligions(catalog, errors);
  validateScales(catalog, errors);

  const used = referencedIds(catalog);
  for (const trait of catalog.traits) {
    if (trait.group === '美德' || trait.group === '惡行') continue;
    // Adult terms are vocabulary for Beat.intimacy.term_id, not event-driven traits.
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


function validateReligions(catalog, errors) {
  for (const religion of catalog.religions) {
    const where = 'religions/' + religion.id;
    if (typeof religion.id !== 'string' || !XTAG_RE.test(religion.id)) {
      collect(errors, 'schema', where, 'id 必須是 16 碼 x-tag');
    }
    if (typeof religion.slug !== 'string' || !SLUG_RE.test(religion.slug)) {
      collect(errors, 'schema', where, 'slug 必須是小寫 slug');
    }
    if (religion.stance !== undefined) {
      if (!isObject(religion.stance)) {
        collect(errors, 'schema', where + '.stance', '必須是物件');
      } else {
        for (const [faithId, stance] of Object.entries(religion.stance)) {
          if (!catalog.religionIds.has(faithId) || faithId === religion.id) {
            collect(errors, 'unknown-ref', where + '.stance', 'stance 鍵必須指向本 catalog 內其他信仰：' + faithId);
          }
          if (!FAITH_STANCES.has(stance)) {
            collect(errors, 'schema', where + '.stance', '未知 stance：' + stance);
          }
        }
      }
    }
    if (religion.diction !== undefined) {
      if (!isObject(religion.diction)) {
        collect(errors, 'schema', where + '.diction', '必須是物件');
      } else {
        for (const slot of RELIGION_DICTION_SLOTS) {
          if (religion.diction[slot] !== undefined && typeof religion.diction[slot] !== 'string') {
            collect(errors, 'schema', where + '.diction.' + slot, '必須是字串');
          }
        }
      }
    }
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


function validateTitles(catalog, errors) {
  const seen = new Set();
  for (const title of catalog.titles) {
    const where = 'titles/' + (title.id || title.file || '?');
    if (!XTAG_RE.test(String(title.id || ''))) collect(errors, 'schema', where, 'id 必須是 x-tag');
    if (seen.has(title.id)) collect(errors, 'duplicate', where, '頭銜 id 重複');
    seen.add(title.id);
    if (!isInt(title.tier) || title.tier < 1) collect(errors, 'schema', where, 'tier 必須是 >= 1 的整數');
    if (!['keigo', 'plain'].includes(title.default_register)) {
      collect(errors, 'schema', where, 'default_register 必須是 keigo 或 plain');
    }
    for (const id of title.grants_traits || []) {
      if (!catalog.traitIds.has(id)) collect(errors, 'unknown-ref', where, '未知特質：' + id);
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
  }
}

module.exports = {
  mergeCatalogItem,
  mergeCatalogDocs,
  bookCatalogDir,
  loadCatalog,
  checkUniqueIds,
  validateTraits,
  validateSkills,
  validateConditions,
  splitEffectKey,
  readEffectValue,
  validateWorldEffect,
  validateEffects,
  validateEvents,
  validateDecisions,
  referencedIds,
  validateDesires,
  validateIntimacy,
  validateCalendar,
  validateCatalog,
  validatePlaces,
  parsePartyRef,
  validateItemParty,
  validateItems,
  validateConditionFacts,
  validateGrantConditions,
  validateSpecies,
  validateScales,
  validateFactions,
  validateReligions,
};
