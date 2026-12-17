'use strict';

/**
 * Document vocabulary: what counts as a book document on disk, and the
 * registry rows a catalog projects. Neither function simulates anything.
 */

const crypto = require('node:crypto');
const path = require('node:path');

const { SimError } = require('./story-sim-utils.js');

const MANUSCRIPT_PATH_RE = /(^|\/)(chapters\/[^/]+\.md|manuscript\.md)$/;


/**
 * Classify one document path against the JSON/Markdown boundary:
 * 正文（chapters/*.md、manuscript.md）分類為 ManuscriptDocument，維持
 * Markdown；其餘 .json 是 JSON 文件；其他副檔名未知。
 */
function classifyDocumentPath(file) {
  const normalized = String(file).split(path.sep).join('/');
  if (MANUSCRIPT_PATH_RE.test(normalized)) return 'ManuscriptDocument';
  if (normalized.endsWith('.json')) return 'JsonDocument';
  return null;
}


/**
 * One registry row per catalog object: type, readable id, display name and an
 * MD5 fingerprint of type:id. The fingerprint is stable under a rename and is
 * used for lookup and collision checks, not as the primary id.
 */
function registryEntries(catalog) {
  const groups = [
    ['trait', catalog.traits],
    ['skill', catalog.skills],
    ['faction', catalog.factions],
    ['place', catalog.places],
    ['event', catalog.events],
    ['calendar-event', catalog.calendar],
    ['decision', catalog.decisions],
    ['desire', catalog.desires],
    ['intimacy-profile', catalog.intimacy],
  ];
  const entries = [];
  const byMd5 = new Map();
  for (const [type, items] of groups) {
    const names = new Set();
    for (const item of items) {
      const md5 = crypto.createHash('md5').update(type + ':' + item.id).digest('hex');
      if (byMd5.has(md5)) throw new SimError('MD5 衝突：' + byMd5.get(md5) + ' 與 ' + type + ':' + item.id);
      byMd5.set(md5, type + ':' + item.id);
      if (names.has(item.name)) throw new SimError(type + ' 名稱重複：' + item.name);
      names.add(item.name);
      entries.push({ type, id: item.id, name: item.name, md5 });
    }
  }
  return entries.sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
}

module.exports = { classifyDocumentPath, registryEntries };
