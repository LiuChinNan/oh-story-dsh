'use strict';

/**
 * Text measurement helpers: newline normalization, frontmatter and markup
 * stripping, the visible-character metric and target parsing.
 */

const WORDCOUNT_SCHEMA = 'story-wordcount-result/v1';
const METRIC = 'visible_chars_v1';
const _WHITE_SPACE_CODEPOINTS = new Set([
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d,
  0x0020, 0x0085, 0x00a0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);
const _FRONTMATTER_KEY_RE = /^[A-Za-z_\u3400-\u9FFF][^:\n]{0,80}:[ \t]*(?:.*)$/;
const _LEADING_BLANK_RE = /^[\u0009\u0020\u3000]*$/;
const _ATX_HEADING_RE = /^[\u0009\u0020]{0,3}#{1,6}[\u0009\u0020]+\S/;
const _POSITIVE_INTEGER_RE = /^[1-9]\d*$/;


function normalizeNewlines(value) {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}


function stripBom(value) {
  return value.startsWith('\ufeff') ? value.slice(1) : value;
}


function stripRecognizableFrontmatter(value) {
  const lines = value.split('\n');
  if (!lines.length || lines[0] !== '---') {
    return value;
  }
  const limit = Math.min(lines.length, 201);
  let closing = -1;
  for (let index = 1; index < limit; index += 1) {
    if (lines[index] === '---' || lines[index] === '...') {
      closing = index;
      break;
    }
  }
  if (closing < 2 || !lines.slice(1, closing).some((line) => _FRONTMATTER_KEY_RE.test(line))) {
    return value;
  }
  return lines.slice(closing + 1).join('\n');
}


function visibleBody(value) {
  if (typeof value !== 'string') {
    throw new TypeError('body must be a string');
  }
  let text = normalizeNewlines(value);
  if (text.startsWith('\ufeff')) {
    text = text.slice(1);
  }
  const lines = stripRecognizableFrontmatter(text).split('\n');
  while (lines.length && _LEADING_BLANK_RE.test(lines[0])) {
    lines.shift();
  }
  if (lines.length && _ATX_HEADING_RE.test(lines[0])) {
    lines.shift();
  }
  return lines.join('\n');
}


function countVisibleChars(value) {
  const body = visibleBody(value);
  let count = 0;
  for (const ch of body) {
    if (!_WHITE_SPACE_CODEPOINTS.has(ch.codePointAt(0))) {
      count += 1;
    }
  }
  return count;
}


function measureLineMetrics(value) {
  const body = visibleBody(value);
  let lineCount = 0;
  let totalVisible = 0;
  let gt35LineCount = 0;
  for (const rawLine of body.split('\n')) {
    let len = 0;
    for (const ch of rawLine) {
      if (!_WHITE_SPACE_CODEPOINTS.has(ch.codePointAt(0))) len += 1;
    }
    if (len === 0) continue;
    lineCount += 1;
    totalVisible += len;
    if (len > 35) gt35LineCount += 1;
  }
  return {
    line_count: lineCount,
    mean_line_chars: lineCount > 0 ? Number((totalVisible / lineCount).toFixed(1)) : 0,
    gt35_line_count: gt35LineCount,
  };
}


function parseTarget(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  if (!_POSITIVE_INTEGER_RE.test(raw)) {
    throw new WordcountError('target must be a positive integer');
  }
  const big = BigInt(raw);
  requireCondition(big <= BigInt(Number.MAX_SAFE_INTEGER), 'target exceeds Number.MAX_SAFE_INTEGER');
  return Number(big);
}


function normalizeAuthorRange(value) {
  if (value === null || value === undefined) {
    return null;
  }
  requireCondition(
    typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 2 &&
      Object.prototype.hasOwnProperty.call(value, 'min') &&
      Object.prototype.hasOwnProperty.call(value, 'max'),
    'author range must be {min, max}'
  );
  const { min: low, max: high } = value;
  requireCondition(
    Number.isInteger(low) && low >= 1 && Number.isInteger(high) && high >= 1,
    'author range bounds must be positive integers'
  );
  requireCondition(low <= high, 'author range min must not exceed max');
  return { min: low, max: high };
}


function computeWordcountBands(value, authorRange = null) {
  const target = parseTarget(value);
  const author = normalizeAuthorRange(authorRange);
  if (author !== null) {
    return { internal: { ...author }, user: { ...author } };
  }
  const bigTarget = BigInt(target);
  return {
    internal: {
      min: Number((bigTarget * 88n + 99n) / 100n),
      max: Number((bigTarget * 112n) / 100n),
    },
    user: {
      min: Number((bigTarget * 85n + 99n) / 100n),
      max: Number((bigTarget * 115n) / 100n),
    },
  };
}


function invalidWordcountResult(reason, opts = {}) {
  const { chapter = null, caseId = null, target = null, actual = null } = opts;
  return {
    schema: WORDCOUNT_SCHEMA,
    metric: METRIC,
    chapter,
    case_id: caseId,
    target,
    actual,
    internal_band: null,
    user_band: null,
    signed_error_pct: null,
    absolute_error_pct: null,
    band_source: null,
    status: 'invalid',
    invalid_reason: reason,
  };
}


function requireCondition(condition, message) {
  if (!condition) {
    throw new WordcountError(message);
  }
}


class WordcountError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WordcountError';
  }
}

module.exports = { normalizeNewlines, stripBom, stripRecognizableFrontmatter, visibleBody, countVisibleChars, measureLineMetrics, parseTarget, normalizeAuthorRange, computeWordcountBands, invalidWordcountResult, requireCondition, WordcountError, WORDCOUNT_SCHEMA, METRIC, _WHITE_SPACE_CODEPOINTS, _FRONTMATTER_KEY_RE, _LEADING_BLANK_RE, _ATX_HEADING_RE, _POSITIVE_INTEGER_RE };
