'use strict';

/** Filesystem, Markdown and value helpers shared by the book-lint modules. */

const fs = require('node:fs');
const path = require('node:path');

const MAX_WALK_ENTRIES = 20000;
const MAX_WALK_DEPTH = 6;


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


function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}


function readJson(file) {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (error) {
    return { ok: false, error };
  }
}


function readText(file, maxBytes = 65536) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(maxBytes);
      const size = fs.readSync(fd, buffer, 0, maxBytes, 0);
      return buffer.subarray(0, size).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}


function rel(root, target) {
  return path.relative(root, target).split(path.sep).join('/');
}


/** Walk files under `dir`, bounded by depth and entry count. Follows no symlink. */
function walk(dir, { depth = MAX_WALK_DEPTH, limit = MAX_WALK_ENTRIES } = {}) {
  const files = [];
  const symlinks = [];
  let seen = 0;
  const stack = [{ dir, level: 0 }];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      seen += 1;
      if (seen > limit) return { files, symlinks, truncated: true };
      const full = path.join(current.dir, entry.name);
      if (entry.isSymbolicLink()) {
        symlinks.push(full);
      } else if (entry.isDirectory()) {
        if (current.level < depth) stack.push({ dir: full, level: current.level + 1 });
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  }
  return { files, symlinks, truncated: false };
}


function pad3(number) {
  return String(number).padStart(3, '0');
}


/** Chapter numbers covered by an outline name (`chapter-012.md` or `chapter-012-018.md`). */
function outlineNumbers(name) {
  const range = /^chapter-(\d+)-(\d+)\.md$/.exec(name);
  if (range) {
    const first = Number(range[1]);
    const last = Number(range[2]);
    if (last < first) return { first, last: first, invalid: true };
    return { first, last, invalid: false };
  }
  const single = /^chapter-(\d+)\.md$/.exec(name);
  if (single) return { first: Number(single[1]), last: Number(single[1]), invalid: false };
  return null;
}


/** Parse `第 1–约 30 章`, `第1-30章`, `第 1 至第 30 章` out of a volume outline body. */
function parseVolumeRange(text) {
  const patterns = [
    /第\s*(\d+)\s*[–\-—~～至]\s*约?\s*(\d+)\s*章/,
    /(\d+)\s*[–\-—~～至]\s*(\d+)\s*章/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const first = Number(match[1]);
      const last = Number(match[2]);
      if (first >= 1 && last >= first) return { first, last };
    }
  }
  return null;
}


/**
 * Parse a leading YAML frontmatter block. Only flat `key: value` pairs are read;
 * indented lines are treated as nested content and ignored.
 */
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] === undefined || lines[0].trim() !== '---') {
    return { present: false, pairs: [], duplicates: [] };
  }
  const pairs = [];
  const duplicates = [];
  const seen = new Set();
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '---') return { present: true, pairs, duplicates };
    if (/^\s/.test(line) || line.trim() === '' || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (seen.has(key)) duplicates.push(key);
    seen.add(key);
    pairs.push({ key, value: match[2].trim() });
  }
  return { present: false, pairs: [], duplicates: [] };
}


function valueType(raw) {
  const value = raw.trim();
  if (value === '') return 'string';
  if (/^\[.*\]$/.test(value)) return 'array';
  if (/^-?\d+$/.test(value)) return 'integer';
  if (value === 'true' || value === 'false') return 'boolean';
  return 'string';
}


function matchesType(raw, expected) {
  const [kind, ...rest] = String(expected).split(':');
  const value = raw.trim();
  if (kind === 'enum') return rest.join(':').split('|').includes(value);
  return valueType(raw) === kind;
}


function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`);
}

module.exports = { isDir, isFile, isPlainObject, readJson, readText, rel, walk, pad3, outlineNumbers, parseVolumeRange, parseFrontmatter, valueType, matchesType, globToRegExp, MAX_WALK_DEPTH, MAX_WALK_ENTRIES };
