'use strict';

/** Errors and shape helpers shared by the story-bible modules. */

const fs = require('node:fs');
const path = require('node:path');

const ALIAS_SPLIT_RE = /[、,，/／]/u;


class BibleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BibleError';
  }
}


class UsageError extends BibleError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}


function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}


function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}


function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}


function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new BibleError('書目錄不存在：' + root);
  return root;
}


function unquote(value) {
  const text = String(value).trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}


function aliasList(value) {
  if (Array.isArray(value)) return value.map((item) => unquote(item)).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value.split(ALIAS_SPLIT_RE).map((item) => unquote(item)).filter(Boolean);
}

module.exports = { BibleError, UsageError, isDir, isFile, isObject, requireBook, unquote, aliasList };
