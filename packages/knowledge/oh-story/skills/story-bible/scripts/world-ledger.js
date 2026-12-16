#!/usr/bin/env node
'use strict';

/**
 * world-ledger.js - read one world chronicle ledger line into a record.
 *
 * The world chronicle is written by hand as a Markdown ledger: one event per
 * line, a story date (with any plain-language qualifier left attached), then
 * sections split by the markers 生效：, 效果： and 依據：. Named things inside
 * the text carry an inline identity marker <x-tag id=... type=...>名字</x-tag>.
 *
 * This module only parses. It writes no file and turns nothing into a
 * Chronicle.Entry; that is build-world's next step. Sections are split by the
 * position of their marker, never by 。, because a section may contain periods.
 *
 * Export:
 *   parseLedgerLine(text) -> { raw, from, to, qualifier, tags, active, effect, basis }
 */

const { compareStoryDates, parseStoryDate } = require('./story-date.js');
const { XTAG_RE } = require('./x-tag.js');

/** A date token is the longest leading story date; anything after it is a qualifier. */
const DATE_TOKEN = /^\d{4}(?:-(?:Q[1-4]|0[1-9]|1[0-2])(?:-\d{2})?)?/;
/** The full-width bar separates the date from the sections. */
const SECTION_BAR = '｜';
/** The range separator between two date tokens. */
const RANGE_TO = '至';
/** Sections, in the order their markers appear in a line. */
const MARKERS = [
  { key: 'active', marker: '生效：' },
  { key: 'effect', marker: '效果：' },
  { key: 'basis', marker: '依據：' },
];
const X_TAG = /<x-tag\b([^>]*)>([\s\S]*?)<\/x-tag>/gu;
const X_TAG_ATTR = /(\w+)\s*=\s*"([^"]*)"/gu;

function stripListItem(text) {
  return text.replace(/^\s*-\s+/, '').trim();
}

/** Remove the sentence-ending full-width period and surrounding spaces. */
function cleanSection(text) {
  const value = text.replace(/^[\s。]+/u, '').replace(/[\s。]+$/u, '').trim();
  return value.length === 0 ? null : value;
}

/**
 * Read the first date token of a segment and return the token, the parsed date
 * and the leftover text that follows it.
 */
function readDate(segment, where) {
  const match = DATE_TOKEN.exec(segment);
  if (match === null) {
    throw new TypeError(`ledger line: ${where} 沒有日期 token：${JSON.stringify(segment)}`);
  }
  return { token: match[0], date: parseStoryDate(match[0]), rest: segment.slice(match[0].length) };
}

/** Read the second date token of a range; it follows 至 inside the date segment. */
function readRangeEnd(tail, rangeAt) {
  const after = tail.slice(rangeAt + RANGE_TO.length);
  const match = DATE_TOKEN.exec(after);
  if (match === null) {
    throw new TypeError(`ledger line: ${RANGE_TO} 之後沒有日期 token：${JSON.stringify(tail)}`);
  }
  return { token: match[0], date: parseStoryDate(match[0]), rest: after.slice(match[0].length) };
}

/** Join the two qualifiers of a range in their original order. */
function joinQualifiers(left, right) {
  const joined = [left, right].filter((part) => part.length > 0).join('');
  return joined.length === 0 ? null : joined;
}

/** Parse every inline identity marker in the line. */
function readTags(raw) {
  const tags = [];
  for (const match of raw.matchAll(X_TAG)) {
    const attributes = {};
    for (const attr of match[1].matchAll(X_TAG_ATTR)) attributes[attr[1]] = attr[2];
    const id = attributes.id ?? null;
    if (id === null || !XTAG_RE.test(id)) {
      throw new TypeError(`ledger line: x-tag id 必須是 16 位小寫十六進位，收到：${JSON.stringify(id)}`);
    }
    tags.push({
      id,
      type: attributes.type ?? null,
      subtype: attributes.subtype ?? null,
      name: match[2],
    });
  }
  return tags;
}

/** Split the sections by marker position, so periods inside a section survive. */
function readSections(raw) {
  const found = [];
  for (const { key, marker } of MARKERS) {
    const at = raw.indexOf(marker);
    if (at >= 0) found.push({ key, at, end: at + marker.length });
  }
  found.sort((left, right) => left.at - right.at);
  const sections = { active: null, effect: null, basis: null };
  found.forEach((section, index) => {
    const stop = index + 1 < found.length ? found[index + 1].at : raw.length;
    sections[section.key] = cleanSection(raw.slice(section.end, stop));
  });
  return sections;
}

/**
 * Parse one ledger line.
 * @param {string} text a line such as `- 2029-04-17深夜｜生效：…。效果：…。依據：…。`
 * @returns {{raw:string, from:object, to:object|null, qualifier:string|null,
 *            tags:Array<{id:string,type:string|null,subtype:string|null,name:string}>,
 *            active:string|null, effect:string|null, basis:string|null}}
 */
function parseLedgerLine(text) {
  if (typeof text !== 'string') throw new TypeError('ledger line: must be a string');
  const raw = stripListItem(text);
  if (raw.length === 0) throw new TypeError('ledger line: 空行');
  const bar = raw.indexOf(SECTION_BAR);
  if (bar < 0) throw new TypeError(`ledger line: 沒有 ${SECTION_BAR} 分隔日期與段落：${JSON.stringify(raw)}`);

  const fromRead = readDate(raw.slice(0, bar), '開頭');
  const from = fromRead.date;
  const tail = fromRead.rest;
  let to = null;
  let qualifier = tail.length > 0 ? tail : null;

  const rangeAt = tail.indexOf(RANGE_TO);
  if (rangeAt >= 0) {
    const toRead = readRangeEnd(tail, rangeAt);
    to = toRead.date;
    qualifier = joinQualifiers(tail.slice(0, rangeAt), toRead.rest);
    if (compareStoryDates(from, to) > 0) {
      throw new TypeError(`ledger line: 起日 ${fromRead.token} 晚於終日 ${toRead.token}`);
    }
  }

  return {
    raw,
    from,
    to,
    qualifier,
    tags: readTags(raw),
    ...readSections(raw),
  };
}

module.exports = { parseLedgerLine };
