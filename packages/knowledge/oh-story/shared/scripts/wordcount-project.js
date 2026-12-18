'use strict';

/** Resolving the book directory behind a project argument. */

const fs = require('node:fs');
const path = require('node:path');

const layoutCore = require('./layout.js');
const { requireCondition } = require('./wordcount-utils.js');
const { _isDir, _isFile } = require('./wordcount-record.js');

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

module.exports = { BOOK_DIRS, BOOK_DIR_NAMES, hasStoryDirs, resolveBookDir };
