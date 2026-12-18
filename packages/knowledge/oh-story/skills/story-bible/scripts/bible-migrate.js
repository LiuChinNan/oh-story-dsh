'use strict';

/**
 * Migrating legacy Markdown settings into the JSON setting documents, keeping
 * the review ledger linked to each written entry.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const fsSafe = require('./fs-safe.js');
const { mintXTag } = require('./x-tag.js');
const { BibleError, isDir, isFile, requireBook } = require('./bible-utils.js');
const { GROUPS } = require('./bible-index.js');
const { STRUCTURE_BY_KIND, attachReviewRef, verifyReviewLedger, writeReviewLedger } = require('./bible-sections.js');

const KIND_BY_GROUP = { characters: 'character', factions: 'faction', world: 'world' };
const SINGLETONS = [
  ['premise', 'premise', 'premise.json'],
  ['synopsis', 'synopsis', 'synopsis.json'],
  ['style', 'prose-style', 'style.json'],
  ['relationships', 'relationship-map', 'relationships.json'],
  ['visualAssets', 'visual-setting', 'visual-assets.json'],
  ['visualPrompts', 'image-prompt-set', 'visual-prompts.json'],
];


function migrateOne(layout, source, target, kind, id, options) {
  // 角色文件的 id 一律是 x-tag；其他 kind 照原本的 id。清單與報告仍用可讀 id。
  const documentId = kind === 'character' ? mintXTag('characters.id', id) : kind === 'faction' ? mintXTag('factions.id', id) : kind === 'world' ? mintXTag('world.id', id) : id;
  let document = { schema_version: 1, kind, id: documentId, md_body: fs.readFileSync(source, 'utf8'), sections: {} };
  const structure = STRUCTURE_BY_KIND[kind];
  if (structure !== undefined) {
    // 一次做完：段落直接在記憶體裡從原始 Markdown 拆出，不落地 md_body。
    document = structure(document);
    const remainder = typeof document.md_body === 'string' ? document.md_body : '';
    if (remainder.trim() !== '') {
      throw new BibleError('Markdown 有映射不到段落的內容，拒絕寫入：' + layout.rel(source)
        + ' 剩下：' + JSON.stringify(remainder.trim().slice(0, 80)));
    }
    delete document.md_body;
  }
  // 帳本連結留在寫入路徑：檔案 IO 與 review_id 都在這裡做，structure* 保持純函式。
  const linked = attachReviewRef(document);
  if (linked !== null) verifyReviewLedger(layout, linked);
  const targetText = JSON.stringify(document, null, 2) + '\n';
  let action = 'create';
  if (isFile(target)) action = fs.readFileSync(target, 'utf8') === targetText ? 'unchanged' : 'conflict';
  if (action === 'conflict' && options.force === true) action = 'update';
  if (options.apply === true && (action === 'create' || action === 'update')) {
    fsSafe.writeAtomic(target, targetText);
  }
  // 冪等：已存在的帳本一個位元都不動；只有缺檔時才補一份空帳本。衝突未解決時不動帳本。
  if (options.apply === true && linked !== null && action !== 'conflict') writeReviewLedger(layout, linked);
  return { kind, id, from: layout.rel(source), to: layout.rel(target), action };
}


function migrateSettings(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const groups = options.group === undefined ? GROUPS : GROUPS.filter((group) => group.key === options.group);
  if (groups.length === 0) throw new BibleError('未知的設定群組：' + options.group);
  const rows = [];
  for (const group of groups) {
    const dir = layout.dir(group.dir);
    if (!isDir(dir)) continue;
    const names = fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md') && !name.startsWith('_') && isFile(path.join(dir, name)))
      .sort((left, right) => left.localeCompare(right));
    for (const name of names) {
      const id = path.basename(name, '.md');
      rows.push(migrateOne(layout, path.join(dir, name), path.join(dir, id + '.json'), KIND_BY_GROUP[group.key], id, options));
    }
  }
  if (options.group === undefined) {
    for (const [logical, kind, targetName] of SINGLETONS) {
      const source = layout.path(logical);
      if (!isFile(source) || !source.endsWith('.md')) continue;
      rows.push(migrateOne(layout, source, path.join(layout.dir('settings'), targetName), kind, null, options));
    }
  }
  return rows;
}

module.exports = { migrateOne, migrateSettings, KIND_BY_GROUP, SINGLETONS };
