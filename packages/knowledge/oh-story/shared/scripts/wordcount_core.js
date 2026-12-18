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




// 细纲「字数目标」「字数范围」「字数口径」的唯一写法语法；check-outline-contract.js 直接复用本模块。
// 值里一个数字都没有的目标/范围行（「字数目标：按卷规划」）是说明文字，不参与取值。

const BOOK_DIRS = ['settings', 'outline', 'chapters', 'tracking'];
const BOOK_DIR_NAMES = Object.values(layoutCore.BOOK_DIRS)
  .flat()
  .filter((name) => !name.startsWith('.'));

function hasStoryDirs(root) {
  return BOOK_DIR_NAMES.some((name) => _isDir(path.join(root, name)));
}

function _realpathOrResolve(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function resolveBookDir(project) {
  const root = String(project);
  const marker = path.join(root, '.active-book');
  if (hasStoryDirs(root) || !_isFile(marker)) {
    return root;
  }
  const lines = fs.readFileSync(marker, 'utf8').split(/\r?\n/);
  const active = lines.length ? lines[0].trim() : '';
  const book = path.join(root, active);
  const realRoot = _realpathOrResolve(root);
  const realBook = _realpathOrResolve(book);
  const rel = path.relative(realRoot, realBook);
  const inside = rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  requireCondition(
    Boolean(active) && inside && _isDir(book),
    `${marker} 没有指向工作区里的书目录（写的是「${active}」）；--project 直接传书目录`
  );
  return book;
}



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
