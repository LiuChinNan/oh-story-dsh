'use strict';

/** Measuring visible characters, judging a chapter against its target and recording a checkpoint. */

const { countVisibleChars, measureLineMetrics, parseTarget, normalizeAuthorRange, computeWordcountBands, invalidWordcountResult, WORDCOUNT_SCHEMA, METRIC } = require('./wordcount-utils.js');

const MEASUREMENT_SCHEMA = 'story-wordcount-measurement/v1';
const CHECKPOINT_SCHEMA = 'story-wordcount-checkpoint/v1';


function measureWordcount(value, opts = {}) {
  const { chapter = null, caseId = null } = opts;
  let actual;
  try {
    actual = countVisibleChars(value);
  } catch {
    return {
      schema: MEASUREMENT_SCHEMA,
      metric: METRIC,
      chapter,
      case_id: caseId,
      actual: null,
      status: 'invalid',
      invalid_reason: 'INVALID_BODY',
    };
  }
  const lineMetrics = measureLineMetrics(value);
  return {
    schema: MEASUREMENT_SCHEMA,
    metric: METRIC,
    chapter,
    case_id: caseId,
    actual,
    ...lineMetrics,
    status: 'measured',
    invalid_reason: null,
  };
}


function evaluateWordcount(value, targetValue, opts = {}) {
  const { chapter = null, caseId = null, authorRange = null } = opts;
  let target;
  try {
    target = parseTarget(targetValue);
  } catch {
    return invalidWordcountResult('INVALID_TARGET', { chapter, caseId });
  }
  let author;
  try {
    author = normalizeAuthorRange(authorRange);
  } catch {
    return invalidWordcountResult('INVALID_RANGE', { chapter, caseId, target });
  }
  let actual;
  try {
    actual = countVisibleChars(value);
  } catch {
    return invalidWordcountResult('INVALID_BODY', { chapter, caseId, target });
  }
  if (actual === 0) {
    return invalidWordcountResult('EMPTY_BODY', { chapter, caseId, target, actual });
  }
  const bands = computeWordcountBands(target, author);
  const internalPass = bands.internal.min <= actual && actual <= bands.internal.max;
  const userPass = bands.user.min <= actual && actual <= bands.user.max;
  const status = internalPass
    ? 'internal_pass'
    : userPass
      ? 'borderline'
      : actual < bands.user.min
        ? 'under'
        : 'over';
  const signedError = (actual - target) / target;
  const lineMetrics = measureLineMetrics(value);
  return {
    schema: WORDCOUNT_SCHEMA,
    metric: METRIC,
    chapter,
    case_id: caseId,
    target,
    actual,
    ...lineMetrics,
    internal_band: { ...bands.internal, status: internalPass ? 'pass' : 'fail' },
    user_band: { ...bands.user, status: userPass ? 'pass' : 'fail' },
    signed_error_pct: signedError,
    absolute_error_pct: Math.abs(signedError),
    band_source: author ? 'author' : 'default',
    status,
    invalid_reason: null,
  };
}


function checkpointWordcount(value, targetValue, opts = {}) {
  const { chapter = null, caseId = null, authorRange = null } = opts;
  const target = parseTarget(targetValue);
  const actual = countVisibleChars(value);
  const author = normalizeAuthorRange(authorRange);
  const user = computeWordcountBands(target, author).user;
  return {
    schema: CHECKPOINT_SCHEMA,
    metric: METRIC,
    chapter,
    case_id: caseId,
    target,
    actual,
    user_band: user,
    band_source: author ? 'author' : 'default',
    remaining_user_range: {
      min: Math.max(0, user.min - actual),
      max: Math.max(0, user.max - actual),
    },
  };
}

module.exports = { checkpointWordcount, evaluateWordcount, measureWordcount, CHECKPOINT_SCHEMA, MEASUREMENT_SCHEMA };
