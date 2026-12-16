#!/usr/bin/env node
'use strict';
/**
 * calendar.js - project one calendar occasion onto a Japanese academic year.
 *
 * A book's calendar follows the Japanese school year: it starts on April 1 and
 * ends on the following March 31. The calendar data only stores months (a fixed
 * occasion carries month/day, a flexible one carries a month window), so the
 * year a month belongs to has to be resolved before anything can be scheduled:
 * months 4..12 fall in startYear, months 1..3 fall in startYear + 1.
 *
 * This module is pure: it reads no files and writes nothing. Callers keep the
 * projection out of the book and decide what to do with the result.
 *
 * Exports:
 *   academicYear(startYear)              -> { startYear, start, end }
 *   projectOccurrences(occasion, year)   -> [{ occasion_id, name, from, to }]
 *
 * All date arithmetic is UTC; no local timezone is ever involved.
 */

/** Last day of a 1-based month in a given year, leap years included. */
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** ISO calendar date (YYYY-MM-DD) built from UTC parts only. */
function isoDate(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** Position of a month inside an academic year: April is 0, March is 11. */
function academicMonthIndex(month) {
  return month >= 4 ? month - 4 : month + 8;
}

/** Calendar year a month belongs to inside the given academic year. */
function yearOfMonth(year, month) {
  return month >= 4 ? year.startYear : year.startYear + 1;
}

function requirePositiveInteger(value, field) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(field + ' 必須是正整數，收到：' + JSON.stringify(value));
  }
  return value;
}

function requireMonth(value, field) {
  if (!Number.isInteger(value) || value < 1 || value > 12) {
    throw new TypeError(field + ' 必須是 1 到 12 的整數，收到：' + JSON.stringify(value));
  }
  return value;
}

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(field + ' 必須是非空字串，收到：' + JSON.stringify(value));
  }
  return value;
}

/**
 * The Japanese academic year that starts on April 1 of startYear and ends on
 * March 31 of the next calendar year.
 */
function academicYear(startYear) {
  requirePositiveInteger(startYear, 'academicYear.startYear');
  return {
    startYear,
    start: isoDate(startYear, 4, 1),
    end: isoDate(startYear + 1, 3, 31),
  };
}

/** Validate the academic-year envelope projectOccurrences depends on. */
function requireYear(year) {
  if (year === null || typeof year !== 'object') {
    throw new TypeError('projectOccurrences.year 必須是 academicYear() 回傳的物件，收到：' + JSON.stringify(year));
  }
  requirePositiveInteger(year.startYear, 'year.startYear');
  requireNonEmptyString(year.start, 'year.start');
  requireNonEmptyString(year.end, 'year.end');
  if (year.start > year.end) {
    throw new TypeError('year.start 必須早於或等於 year.end，收到：' + year.start + '..' + year.end);
  }
  return year;
}

/** Fixed occasion: one calendar date inside the academic year, or none. */
function fixedRange(occasion, year) {
  const month = requireMonth(occasion.month, 'occasion.month');
  if (!Number.isInteger(occasion.day) || occasion.day < 1 || occasion.day > 31) {
    throw new TypeError('occasion.day 必須是 1 到 31 的整數，收到：' + JSON.stringify(occasion.day));
  }
  const calendarYear = yearOfMonth(year, month);
  const days = daysInMonth(calendarYear, month);
  if (occasion.day > days) {
    throw new TypeError(
      'occasion.day ' + occasion.day + ' 在 ' + calendarYear + '-' + String(month).padStart(2, '0')
      + ' 只有 ' + days + ' 天，不存在這個日期'
    );
  }
  const date = isoDate(calendarYear, month, occasion.day);
  if (date < year.start || date > year.end) return [];
  return [{ occasion_id: occasion.id, name: occasion.name, from: date, to: date }];
}

/** Flexible occasion: the month window, clipped to the academic year. */
function windowRange(occasion, year) {
  const window = occasion.window;
  if (window === null || typeof window !== 'object') {
    throw new TypeError('occasion.window 必須是 { month_start, month_end } 物件，收到：' + JSON.stringify(window));
  }
  const monthStart = requireMonth(window.month_start, 'occasion.window.month_start');
  const monthEnd = requireMonth(window.month_end, 'occasion.window.month_end');

  let fromYear = yearOfMonth(year, monthStart);
  let toYear = yearOfMonth(year, monthEnd);
  // A window that ends before it starts in academic order runs past March into
  // the next April, so the end month moves one calendar year forward.
  if (academicMonthIndex(monthEnd) < academicMonthIndex(monthStart)) toYear += 1;

  let from = isoDate(fromYear, monthStart, 1);
  let to = isoDate(toYear, monthEnd, daysInMonth(toYear, monthEnd));

  // Intersect with the academic year; a window that misses it yields nothing.
  if (to < year.start || from > year.end) return [];
  if (from < year.start) from = year.start;
  if (to > year.end) to = year.end;
  return [{ occasion_id: occasion.id, name: occasion.name, from, to }];
}

/**
 * Project one occasion (a Calendar.Event shape) onto the given academic year.
 * Returns one entry per occurrence; fixed occasions have from equal to to.
 */
function projectOccurrences(occasion, year) {
  if (occasion === null || typeof occasion !== 'object') {
    throw new TypeError('projectOccurrences.occasion 必須是事件物件，收到：' + JSON.stringify(occasion));
  }
  requireNonEmptyString(occasion.id, 'occasion.id');
  requireNonEmptyString(occasion.name, 'occasion.name');
  requireYear(year);

  if (occasion.kind === 'fixed') return fixedRange(occasion, year);
  if (occasion.kind === 'flexible') return windowRange(occasion, year);
  throw new TypeError('occasion.kind 必須是 fixed 或 flexible，收到：' + JSON.stringify(occasion.kind));
}

module.exports = {
  academicYear,
  projectOccurrences,
};
