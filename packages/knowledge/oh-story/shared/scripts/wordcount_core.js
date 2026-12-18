#!/usr/bin/env node
'use strict';
/**
 * Small deterministic wordcount core shared by storyctl, tracking_commit,
 * check-outline-contract, build_writer_prompt, and build_outline_brief.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const layoutCore = require('./layout.js');
const { normalizeNewlines, stripBom, stripRecognizableFrontmatter, visibleBody, countVisibleChars, measureLineMetrics, parseTarget, normalizeAuthorRange, computeWordcountBands, invalidWordcountResult, requireCondition, WordcountError, WORDCOUNT_SCHEMA, METRIC } = require('./wordcount-utils.js');
const { checkpointWordcount, evaluateWordcount, measureWordcount, CHECKPOINT_SCHEMA, MEASUREMENT_SCHEMA } = require('./wordcount-evaluate.js');
const { readChapterOutline, readProjectChapter, buildProjectWordcountRecord, normalizeWordcountRecord, wordcountRecordDrift, validateCurrentWordcountRecord, _isDir, _isFile, effectiveAuthorRange, extractChapterSlice, findChapterFile, parseMetricField, parseRangeField, parseTargetField, rangeFromOutline, readUtf8Strict, targetFromOutline, RESOLUTIONS } = require('./wordcount-record.js');
const { BOOK_DIRS, BOOK_DIR_NAMES, resolveBookDir } = require('./wordcount-project.js');




// 细纲「字数目标」「字数范围」「字数口径」的唯一写法语法；check-outline-contract.js 直接复用本模块。
// 值里一个数字都没有的目标/范围行（「字数目标：按卷规划」）是说明文字，不参与取值。




module.exports = {
  WORDCOUNT_SCHEMA,
  MEASUREMENT_SCHEMA,
  CHECKPOINT_SCHEMA,
  METRIC,
  RESOLUTIONS,
  BOOK_DIRS,
  BOOK_DIR_NAMES,
  WordcountError,
  require: requireCondition,
  normalizeNewlines,
  stripRecognizableFrontmatter,
  visibleBody,
  countVisibleChars,
  parseTarget,
  normalizeAuthorRange,
  computeWordcountBands,
  invalidWordcountResult,
  measureWordcount,
  evaluateWordcount,
  checkpointWordcount,
  parseTargetField,
  parseRangeField,
  parseMetricField,
  targetFromOutline,
  rangeFromOutline,
  effectiveAuthorRange,
  resolveBookDir,
  extractChapterSlice,
  findChapterFile,
  readChapterOutline,
  readProjectChapter,
  readUtf8Strict,
  buildProjectWordcountRecord,
  normalizeWordcountRecord,
  wordcountRecordDrift,
  validateCurrentWordcountRecord,
};
