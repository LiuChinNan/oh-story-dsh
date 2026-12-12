#!/usr/bin/env node
'use strict';
/**
 * fs-safe.js - filesystem safety helpers shared by the story-long-write scripts.
 *
 * resolveInside(rootDir, rel, label, options)
 *   Proves a relative path stays inside rootDir. Refuses absolute paths,
 *   drive letters, backslashes, NUL and any `..` segment. Returns
 *   { root, target, relative } with posix separators.
 * writeAtomic(file, data)
 *   Writes through a temporary file in the same directory, then renames, so a
 *   reader never sees a half-written document.
 * backupDir(root, base)
 *   Creates and returns a fresh timestamped directory under root/base.
 * backupTarget(dir, relative, source)
 *   Copies source to dir/relative through a temporary file, creating parents,
 *   and returns the destination path.
 * readJsonFile(file, label, options)
 *   Reads and parses a JSON document; label names the document in errors.
 *
 * Every helper that throws its own errors accepts `options.ErrorClass`, a
 * class taking one message, so callers keep their own error type.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/**
 * The tracking ledger. It is the one document only tracking_commit.js writes,
 * so every other script refuses it as a write target.
 */
const TRACKING_LEDGER = 'tracking/_tracking-state.json';

class FsSafeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FsSafeError';
  }
}

function errorClass(options) {
  return options && typeof options.ErrorClass === 'function' ? options.ErrorClass : FsSafeError;
}

function isTrackingLedger(relative) {
  return String(relative).split(path.sep).join('/').replace(/^\.\//, '') === TRACKING_LEDGER;
}

/**
 * Resolve a relative path and prove it stays inside rootDir.
 * Returns { root, target, relative } with posix separators.
 */
function resolveInside(rootDir, rel, label, options = {}) {
  const ErrorClass = errorClass(options);
  if (typeof rel !== 'string' || !rel.trim()) throw new ErrorClass('缺少 ' + label);
  if (rel.includes('\0')) throw new ErrorClass(label + ' 含非法字元');
  if (rel.includes('\\')) throw new ErrorClass(label + ' 不可使用反斜線，請用 /：' + rel);
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    throw new ErrorClass(label + ' 必須是書目錄內的相對路徑：' + rel);
  }
  const segments = rel.split('/');
  if (segments.includes('..')) throw new ErrorClass(label + ' 不可包含 ..：' + rel);
  const normalized = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  if (!normalized) throw new ErrorClass(label + ' 不能是空路徑');
  const root = path.resolve(rootDir);
  const target = path.resolve(root, normalized);
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new ErrorClass(label + ' 必須在書目錄內：' + rel);
  }
  return { root, target, relative: normalized };
}

/** Write through a temporary file in the same directory, then rename. */
function writeAtomic(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.' + path.basename(file) + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex'));
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // The temporary file may not exist; the original error is the useful one.
    }
    throw error;
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Create a unique timestamped directory under root/base and return it. */
function backupDir(root, base) {
  const stamp = timestamp();
  let dir = path.join(root, base, stamp);
  for (let index = 2; fs.existsSync(dir); index += 1) dir = path.join(root, base, stamp + '-' + index);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Copy source into dir/relative atomically and return the destination. */
function backupTarget(dir, relative, source) {
  const destination = path.join(dir, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const tmp = destination + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
  try {
    fs.copyFileSync(source, tmp);
    fs.renameSync(tmp, destination);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Nothing to clean up.
    }
    throw error;
  }
  return destination;
}

function readJsonFile(file, label, options = {}) {
  const ErrorClass = errorClass(options);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new ErrorClass('讀不到' + label + '：' + file + '（' + error.message + '）');
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ErrorClass(label + ' JSON 解析失敗：' + file + '（' + error.message + '）');
  }
}

module.exports = {
  FsSafeError,
  TRACKING_LEDGER,
  backupDir,
  backupTarget,
  isTrackingLedger,
  readJsonFile,
  resolveInside,
  writeAtomic,
};
