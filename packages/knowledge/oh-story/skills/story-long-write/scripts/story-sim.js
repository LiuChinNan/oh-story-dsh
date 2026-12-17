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
const { createRng, pick, randInt, shuffle } = require('./story-sim-random.js');
const { generateNpc } = require('./npc-generator.js');
const triggerLog = require('./trigger_log.js');

// 卷綱格子可選的觸發點座標；契約與 trigger-record schema 的 TriggerPoint 一致。
const POINT_WHERE = ['chapter-enter', 'scene-enter', 'beat', 'scene-leave', 'chapter-leave'];
const POINT_WITH_ID = new Set(['scene-enter', 'beat', 'scene-leave']);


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
