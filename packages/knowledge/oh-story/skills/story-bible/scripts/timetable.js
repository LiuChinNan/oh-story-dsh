#!/usr/bin/env node
'use strict';

/**
 * timetable.js - one student's week, projected from a rotating timetable.
 *
 * A high-school week is a rule, not a list: the same weekdays repeat with an
 * odd/even rotation, and a festival or exam week replaces the rule. This module
 * keeps the rule and answers one week at a time. It reads no files.
 *
 * A slot is { weekday: 1..7, period: 1..n, place_id, activity, kind? }.
 * A timetable is { character_slug, rotation: "none" | "odd-even",
 *   weeks: { all?, odd?, even? }, exceptions?: [{ week, slots }] }.
 */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

function requireSlot(slot, field) {
  if (slot === null || typeof slot !== 'object') {
    throw new TypeError(field + ' 必須是 slot 物件，收到：' + JSON.stringify(slot));
  }
  if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7) {
    throw new TypeError(field + '.weekday 必須是 1 到 7 的整數，收到：' + JSON.stringify(slot.weekday));
  }
  if (!Number.isInteger(slot.period) || slot.period < 1) {
    throw new TypeError(field + '.period 必須是正整數，收到：' + JSON.stringify(slot.period));
  }
  if (typeof slot.place_id !== 'string' || !SLUG.test(slot.place_id)) {
    throw new TypeError(field + '.place_id 必須是 slug，收到：' + JSON.stringify(slot.place_id));
  }
  if (typeof slot.activity !== 'string' || slot.activity.length === 0) {
    throw new TypeError(field + '.activity 必須是非空字串，收到：' + JSON.stringify(slot.activity));
  }
  return slot;
}

function requireSlots(slots, field) {
  if (!Array.isArray(slots)) throw new TypeError(field + ' 必須是陣列，收到：' + JSON.stringify(slots));
  const keys = new Set();
  slots.forEach((slot, index) => {
    requireSlot(slot, field + '[' + index + ']');
    const key = slot.weekday + ':' + slot.period;
    if (keys.has(key)) {
      throw new TypeError(field + ' 同一天同一節只能有一個 slot：' + key);
    }
    keys.add(key);
  });
  return slots;
}

/** Check the whole timetable once; projectWeek calls it on every projection. */
function validateTimetable(timetable) {
  if (timetable === null || typeof timetable !== 'object') {
    throw new TypeError('timetable 必須是物件，收到：' + JSON.stringify(timetable));
  }
  if (typeof timetable.character_slug !== 'string' || !SLUG.test(timetable.character_slug)) {
    throw new TypeError('timetable.character_slug 必須是 slug，收到：' + JSON.stringify(timetable.character_slug));
  }
  if (timetable.rotation !== 'none' && timetable.rotation !== 'odd-even') {
    throw new TypeError('timetable.rotation 必須是 none 或 odd-even，收到：' + JSON.stringify(timetable.rotation));
  }
  const weeks = timetable.weeks;
  if (weeks === null || typeof weeks !== 'object') {
    throw new TypeError('timetable.weeks 必須是物件，收到：' + JSON.stringify(weeks));
  }
  for (const key of Object.keys(weeks)) {
    if (key !== 'all' && key !== 'odd' && key !== 'even') {
      throw new TypeError('timetable.weeks 只接受 all、odd、even，收到：' + key);
    }
    requireSlots(weeks[key], 'timetable.weeks.' + key);
  }
  if (timetable.rotation === 'none' && (weeks.odd !== undefined || weeks.even !== undefined)) {
    throw new TypeError('rotation 是 none 時不要給 odd／even；請放進 all');
  }
  const exceptions = timetable.exceptions ?? [];
  if (!Array.isArray(exceptions)) {
    throw new TypeError('timetable.exceptions 必須是陣列');
  }
  const weeksSeen = new Set();
  exceptions.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object') {
      throw new TypeError('timetable.exceptions[' + index + '] 必須是物件');
    }
    if (!Number.isInteger(entry.week) || entry.week < 1) {
      throw new TypeError('timetable.exceptions[' + index + '].week 必須是正整數');
    }
    if (weeksSeen.has(entry.week)) {
      throw new TypeError('timetable.exceptions 同一週只能有一個例外：' + entry.week);
    }
    weeksSeen.add(entry.week);
    requireSlots(entry.slots, 'timetable.exceptions[' + index + '].slots');
  });
  return timetable;
}

/**
 * The slots of one week, sorted by weekday then period.
 * An exception replaces the whole week, including the all-week slots.
 */
function projectWeek(timetable, weekNumber) {
  validateTimetable(timetable);
  if (!Number.isInteger(weekNumber) || weekNumber < 1) {
    throw new TypeError('projectWeek.weekNumber 必須是正整數，收到：' + JSON.stringify(weekNumber));
  }
  const exception = (timetable.exceptions ?? []).find((entry) => entry.week === weekNumber);
  let slots;
  if (exception) {
    slots = exception.slots;
  } else if (timetable.rotation === 'none') {
    slots = timetable.weeks.all ?? [];
  } else {
    const rotation = weekNumber % 2 === 1 ? 'odd' : 'even';
    slots = [...(timetable.weeks.all ?? []), ...(timetable.weeks[rotation] ?? [])];
  }
  return [...slots].sort((a, b) => a.weekday - b.weekday || a.period - b.period);
}

module.exports = { projectWeek, validateTimetable };
