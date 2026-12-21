'use strict';

/**
 * Low-level tracking primitives: filesystem and path access, atomic writes and
 * the value helpers every other tracking module builds on.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const layoutCore = require('./layout.js');
const { INVALID_FILE_CHARS, WINDOWS_RESERVED_NAMES, TrackingError } = require('./tracking-commit-utils.js');


function requireCondition(condition, message) {
  if (!condition) {
    throw new TrackingError(message);
  }
}


function byteSize(text) {
  return Buffer.byteLength(text, 'utf8');
}


function charLen(text) {
  return Array.from(text).length;
}


function cleanText(value, label, { allowEmpty = false, maxBytes = 768, hardMaxBytes = null } = {}) {
  requireCondition(typeof value === 'string', `${label} must be a string`);
  const cleaned = value.replace(/\|/g, '｜').trim().replace(/\s+/g, ' ');
  requireCondition(allowEmpty || Boolean(cleaned), `${label} must not be empty`);
  if (hardMaxBytes !== null) {
    requireCondition(byteSize(cleaned) <= hardMaxBytes, `${label} exceeds hard cap of ${hardMaxBytes} bytes`);
  }
  if (maxBytes !== null && byteSize(cleaned) > maxBytes) {
    // tracking-model requires this module, so the warning channel is loaded lazily.
    const { addSoftWarning, lengthHint } = require('./tracking-model.js');
    addSoftWarning(lengthHint(label, cleaned, maxBytes));
  }
  return cleaned;
}


function safeFileComponent(value, label) {
  const name = cleanText(value, label, { maxBytes: 180, hardMaxBytes: 180 }).normalize('NFC');
  requireCondition(!INVALID_FILE_CHARS.test(name), `${label} contains an invalid filename character`);
  requireCondition(name !== '.' && name !== '..' && !name.endsWith('.') && !name.endsWith(' '), `${label} is not a safe filename`);
  const stem = name.split('.')[0].toUpperCase();
  requireCondition(!WINDOWS_RESERVED_NAMES.has(stem), `${label} is reserved on Windows`);
  return name;
}


function portableNameKey(name) {
  return name.normalize('NFC').toLowerCase();
}


function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeysDeep(value[key]);
    }
    return out;
  }
  return value;
}


function readJson(filePath) {
  try {
    const raw = fs.readFileSync(filePath);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    return JSON.parse(text);
  } catch (err) {
    throw new TrackingError(`unable to read JSON ${filePath}: ${err.message}`);
  }
}


function jsonPayload(document) {
  return `${JSON.stringify(sortKeysDeep(document), null, 2)}\n`;
}


function md5Hex(value) {
  return crypto.createHash('md5').update(value).digest('hex');
}


function exists(filePath) {
  try {
    fs.statSync(filePath);
    return true;
  } catch {
    return false;
  }
}


function atomicWriteText(filePath, payload) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  let mode = 0o644;
  try {
    mode = fs.statSync(filePath).mode & 0o777;
  } catch {
    mode = 0o644;
  }
  const base = path.basename(filePath);
  let tmpPath = null;
  let fd = null;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const suffix = crypto.randomBytes(6).toString('hex');
    const candidate = path.join(dir, `.${base}.${suffix}.tmp`);
    try {
      fd = fs.openSync(candidate, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o600);
      tmpPath = candidate;
      break;
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw err;
    }
  }
  if (fd === null || tmpPath === null) {
    throw new TrackingError(`unable to create temporary file for ${filePath}`);
  }
  try {
    const normalized = payload.replace(/\r\n/g, '\n');
    fs.writeSync(fd, Buffer.from(normalized, 'utf8'));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // ignore on Windows
    }
    fs.renameSync(tmpPath, filePath);
    tmpPath = null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    if (tmpPath !== null) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // ignore
      }
    }
  }
}


function writeIfChanged(filePath, payload) {
  try {
    if (fs.readFileSync(filePath, 'utf8') === payload) {
      return;
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  _hooks.atomicWriteText(filePath, payload);
}


const _hooks = { atomicWriteText };

function trackingLayout(project) {
  return layoutCore.resolveBookLayout(path.resolve(String(project)));
}


function trackingRoot(project) {
  return trackingLayout(project).dir('tracking');
}


function pickIn(base, names) {
  const hit = names.map((name) => path.join(base, name)).find((candidate) => exists(candidate));
  return hit || path.join(base, names[0]);
}


function charactersDir(tracking) {
  return pickIn(tracking, ['characters', '角色状态', '角色狀態']);
}


function statePath(project) {
  return path.join(trackingRoot(project), '_tracking-state.json');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

module.exports = { requireCondition, byteSize, charLen, cleanText, safeFileComponent, portableNameKey, sortKeysDeep, readJson, jsonPayload, md5Hex, exists, atomicWriteText, writeIfChanged, trackingLayout, trackingRoot, pickIn, charactersDir, statePath, isPlainObject, _hooks };
