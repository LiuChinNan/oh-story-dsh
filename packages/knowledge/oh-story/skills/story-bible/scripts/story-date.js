#!/usr/bin/env node
'use strict';

/**
 * story-date.js - granular story dates and their ordering.
 *
 * A story date has one of four precisions: year (YYYY), quarter (YYYY-QN),
 * month (YYYY-MM) or day (YYYY-MM-DD). The story ledger writes the precision
 * it knows, so a parser must keep the difference instead of padding it away.
 */

const YEAR = /^(\d{4})$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})$/;

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * @param {string} text a story date such as 2029, 2029-Q2, 2029-04 or 2029-04-17
 * @returns {{year:number, month:number|null, day:number|null, quarter:number|null, precision:string}}
 */
function parseStoryDate(text) {
  if (typeof text !== 'string') throw new TypeError('story date: must be a string');
  let match = YEAR.exec(text);
  if (match) return { year: Number(match[1]), month: null, day: null, quarter: null, precision: 'year' };
  match = QUARTER.exec(text);
  if (match) return { year: Number(match[1]), month: null, day: null, quarter: Number(match[2]), precision: 'quarter' };
  match = MONTH.exec(text);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: null, quarter: null, precision: 'month' };
  match = DAY.exec(text);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (day < 1 || day > daysInMonth(year, month)) {
      throw new TypeError(`story date: ${text} is not a real day`);
    }
    return { year, month, day, quarter: null, precision: 'day' };
  }
  throw new TypeError(`story date: ${text} is not YYYY, YYYY-QN, YYYY-MM or YYYY-MM-DD`);
}

/**
 * The first day a date can mean. A year starts on January 1, a quarter on its
 * first month, a month on its first day, and a day is itself.
 */
function toSortKey(date) {
  const month = date.month ?? (date.quarter === null ? 1 : (date.quarter - 1) * 3 + 1);
  const day = date.day ?? 1;
  return `${String(date.year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Compare two story dates by the first day they can mean.
 * Two precisions with the same start compare equal; the key is the start.
 */
function compareStoryDates(left, right) {
  const a = toSortKey(left);
  const b = toSortKey(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

module.exports = { compareStoryDates, parseStoryDate, toSortKey };
