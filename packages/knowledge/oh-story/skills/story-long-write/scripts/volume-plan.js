'use strict';

/**
 * Volume planning: the 12-slot event schedule, slot editing and applying a
 * plan to people. It reads person and catalog projections but never requires
 * story-sim.js.
 */

const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const { diffFrames } = require('./sim-core.js');
const { FACTION_EFFECT_FIELD, SLUG_RE } = require('./story-sim-constants.js');
const { SimError, collect, entryTarget, formatReport, isFile, isInt, isObject, readJson } = require('./story-sim-utils.js');
const { parsePartyRef, splitEffectKey } = require('./catalog-validation.js');
const { createRng, randInt, shuffle } = require('./story-sim-random.js');
const { clampValue, effectiveTraits, personRank, resolveSkill, resolveTrait, validatePersonState } = require('./person-state.js');
const { requirePlanWrite } = require('./volume-plan-gate.js');

const POINT_WHERE = ['chapter-enter', 'scene-enter', 'beat', 'scene-leave', 'chapter-leave'];

const POINT_WITH_ID = new Set(['scene-enter', 'beat', 'scene-leave']);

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


/** The bytes writePlan would put on disk; the gate compares against these. */
function planText(plan) {
  return JSON.stringify(plan, null, 2) + '\n';
}


/**
 * Write a volume plan. A canonical volume plan (volume-{0,}N.events.json inside a
 * book) is a decided artifact: volume-plan-gate.js refuses a byte-changing write
 * with no accepted proposal, and reports an identical rewrite as no-byte-change,
 * which writes nothing.
 */
function writePlan(file, plan) {
  const resolved = path.resolve(file);
  const text = planText(plan);
  const gate = requirePlanWrite({ file: resolved, plannedContent: text }, (message) => new SimError(message));
  if (gate.reason === 'no-byte-change') return;
  fsSafe.writeAtomic(resolved, text);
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


/** Roll one effect value: null when its chance misses, else {op, amount}. */
function rollEffect(raw, rng) {
  if (isInt(raw)) return { op: 'add', amount: raw };
  const chance = isInt(raw.chance) ? raw.chance : 100;
  if (chance < 100 && rng() * 100 >= chance) return null;
  const amount = isInt(raw.min) && isInt(raw.max) ? randInt(rng, raw.min, raw.max) : raw.amount;
  return { op: raw.op || 'add', amount };
}

module.exports = {
  acceptSlot,
  applyPlan,
  buildBrief,
  candidatePool,
  editSlot,
  findSlot,
  formatPlan,
  monthForSlot,
  monthOrder,
  neighbourOrders,
  newVolumePlan,
  parsePointSpec,
  readPlan,
  regenPlan,
  rejectSlot,
  rollEffect,
  savePlanChecked,
  scoreCandidate,
  seedPlanEvents,
  validatePlan,
  validateSlotPoint,
  writePlan,
  writeTarget,
};
