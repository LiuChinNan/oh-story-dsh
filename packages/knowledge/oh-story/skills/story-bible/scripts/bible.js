#!/usr/bin/env node
'use strict';
/**
 * bible.js - the settings index and consistency check for one book.
 *
 * The settings layer is the book's bible: characters, factions and world
 * entries, each one file. This script reads them by the layout contract,
 * builds a deterministic index at settings/_index.json, and reports the
 * conflicts a human would otherwise find by hand:
 *   - a frontmatter name that disagrees with its file name,
 *   - two entries that are the same name after punctuation or a place suffix,
 *   - a missing or stale index.
 *
 * It never edits the setting entries and never merges them. Merging is the
 * author's decision (and a later proposal), because it can lose content.
 *
 * CLI:
 *   node bible.js list  --book <dir> [--json]
 *   node bible.js check --book <dir> [--json]
 *   node bible.js index --book <dir> [--apply] [--json]
 *
 * Exit codes: 0 ok, 1 errors found (check), 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const adultContract = require('./adult.js');
const { mintXTag } = require('./x-tag.js');
const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');
const { BibleError, UsageError, isDir, isFile, isObject, requireBook, unquote, aliasList } = require('./bible-utils.js');
const { BIBLE_SCHEMA, INDEX_SCHEMA, OUTPUT_SCHEMA, SCHEMA_REFS } = require('./bible-schema.js');
const { parseFrontmatter, firstLine, strictNorm, looseNorm, readEntries, findDuplicates, stable, buildIndex, indexPath, writeIndex, personalState, INDEX_FILE, GROUPS } = require('./bible-index.js');
const { structureSettings, attachReviewRef, reviewLedgerFile, verifyReviewLedger, writeReviewLedger, MIGRATION_MAP, REVIEW_LINKED_KINDS, SECTION_ALIASES, STRUCTURE_BY_KIND } = require('./bible-sections.js');



// Only suffixes that name a place at a bigger scale; not 走廊/要塞, which can be different places.

function checkBible(book) {
  const root = requireBook(book);
  const entries = readEntries(root);
  const findings = [];
  for (const entry of entries.formal) {
    const stem = path.basename(entry.path, path.extname(entry.path));
    if (entry.name !== stem) {
      findings.push({ rule: 'name-mismatch', severity: 'error', path: entry.path, message: 'frontmatter name「' + entry.name + '」與檔名「' + stem + '」不一致' });
    }
    if (entry.path.endsWith('.json')) {
      let document = null;
      try {
        document = JSON.parse(fs.readFileSync(path.join(root, entry.path), 'utf8'));
      } catch {
        document = null;
      }
      const identityAge = document?.sections?.identity?.age;
      const slug = document?.sections?.identity?.slug ?? stem;
      // 個人狀態記的是當前章節的年齡；時間跳躍後可以大於 identity.age 的起點。
      const state = personalState(root, slug);
      const sexual = document?.sections?.sexual;
      if (sexual !== undefined) {
        const check = adultContract.adultAgeFindings(identityAge, state?.age);
        for (const item of check.findings) {
          findings.push({ rule: item.rule, severity: 'error', path: entry.path, message: item.message });
        }
      }
      // 設定是作者宣告的基線，個人狀態是當前值；兩邊都有同一個量測時必須一致。
      const body = document?.sections?.body;
      if (body !== undefined) {
        const stateBody = state?.body;
        if (stateBody !== undefined) {
          for (const [key, value] of Object.entries(body)) {
            if (!Number.isInteger(value) || !Number.isInteger(stateBody[key])) continue;
            if (stateBody[key] !== value) {
              findings.push({ rule: 'adult-body-mismatch', severity: 'error', path: entry.path, message: `body.${key} 與個人狀態 body.${key} 不一致（${value} != ${stateBody[key]}）` });
            }
          }
        }
        const gated = ['bust_cm', 'waist_cm', 'hip_cm', 'bust_cup'].filter((key) => body[key] !== undefined);
        if (gated.length) {
          const check = adultContract.adultAgeFindings(identityAge, state?.age);
          for (const item of check.findings) {
            findings.push({ rule: 'adult-minor', severity: 'error', path: entry.path, message: 'body.' + gated.join('/') + '：' + item.message });
          }
        }
      }
    }
  }
  const edgeIds = new Set();
  const characterRelations = [];
  const layout = layoutModule.resolveBookLayout(root);
  const jsonPaths = entries.formal.filter((entry) => entry.path.endsWith('.json')).map((entry) => entry.path);
  for (const name of ['premise.json', 'synopsis.json', 'style.json', 'relationships.json', 'visual-assets.json', 'visual-prompts.json']) {
    const rel = layout.rel(path.join(layout.dir('settings'), name));
    if (isFile(path.join(root, rel))) jsonPaths.push(rel);
  }
  for (const rel of jsonPaths) {
    let document = null;
    try {
      document = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    } catch {
      document = null;
    }
    if (document?.kind === 'relationship-map') {
      for (const edge of document.sections?.edges ?? []) {
        if (typeof edge.id === 'string') edgeIds.add(edge.id);
      }
    }
    if (document?.kind === 'character' && Array.isArray(document.sections?.relations)) {
      for (const id of document.sections.relations) characterRelations.push({ path: rel, id });
    }
    // 帶 review_id 的文件必須找得到它自己的帳本：帳本 id 取自 review_id（review:<帳本 id>），
    // 帳本的 id 要與之相同，subject 要等於文件自己的 <kind>:<document.id>。
    const reviewRef = document?.sections?.review_id;
    if (document !== null && typeof reviewRef === 'string' && reviewRef !== '') {
      const subject = document.kind + ':' + (typeof document.id === 'string' ? document.id : '');
      const ledgerId = reviewRef.startsWith('review:') ? reviewRef.slice('review:'.length) : '';
      const ledgerFile = reviewLedgerFile(layout, ledgerId);
      if (ledgerId === '' || !isFile(ledgerFile)) {
        findings.push({ rule: 'review-ledger-missing', severity: 'error', path: rel, message: 'sections.review_id「' + reviewRef + '」的帳本不存在：' + layout.rel(ledgerFile) });
      } else {
        let ledger = null;
        try {
          ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
        } catch {
          ledger = null;
        }
        if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger) || ledger.id !== ledgerId || ledger.subject !== subject) {
          findings.push({ rule: 'review-ledger-mismatch', severity: 'error', path: rel, message: 'review 帳本與設定文件不符：' + layout.rel(ledgerFile) + ' 應為 id「' + ledgerId + '」subject「' + subject + '」' });
        }
      }
    }
  }
  for (const relation of characterRelations) {
    if (!edgeIds.has(relation.id)) {
      findings.push({ rule: 'relation-edge-missing', severity: 'error', path: relation.path, message: '關係 id 不存在於 relationship-map：' + relation.id });
    }
  }
  for (const group of findDuplicates(entries.formal)) {
    findings.push({
      rule: 'duplicate-name',
      severity: 'warning',
      path: group.members.map((member) => member.path).join(','),
      message: (group.loose ? '近似重複：' : '重複名稱：') + group.members.map((member) => member.name).join('、'),
    });
  }
  const file = indexPath(root);
  if (!isFile(file)) {
    findings.push({ rule: 'index-missing', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '尚未建立設定索引' });
  } else {
    let current;
    try {
      current = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      current = undefined;
    }
    if (current === undefined || stable(current) !== stable(buildIndex(root))) {
      findings.push({ rule: 'index-stale', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '設定索引已過時，請重建' });
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------
// Markdown -> JSON migration.
// ---------------------------------------------------------------------------

const KIND_BY_GROUP = { characters: 'character', factions: 'faction', world: 'world' };

/**
 * Wrap each Markdown setting entry as its kind's JSON document. The body is
 * preserved verbatim in `body`; the .md file is never changed or deleted.
 * Existing JSON is never overwritten unless { force: true }.
 */
const SINGLETONS = [
  ['premise', 'premise', 'premise.json'],
  ['synopsis', 'synopsis', 'synopsis.json'],
  ['style', 'prose-style', 'style.json'],
  ['relationships', 'relationship-map', 'relationships.json'],
  ['visualAssets', 'visual-setting', 'visual-assets.json'],
  ['visualPrompts', 'image-prompt-set', 'visual-prompts.json'],
];

// 只有 schema 帶 sections.review_id 的 kind 才接帳本：core $defs.Character.Profile 與
// world.schema.json 有這個欄位，faction 沒有，所以 faction 刻意不在名單內。

function migrateOne(layout, source, target, kind, id, options) {
  // 角色文件的 id 一律是 x-tag；其他 kind 照原本的 id。清單與報告仍用可讀 id。
  const documentId = kind === 'character' ? mintXTag('characters.id', id) : id;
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

// ---------------------------------------------------------------------------
// Markdown body -> declared sections.
// ---------------------------------------------------------------------------



/** kind -> 把 Markdown 正文拆成段落的函式；沒有列出的 kind 維持原樣。 */

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { json: false, help: false, positional: [], values: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === 'json') {
      options.json = true;
      continue;
    }
    if (name === 'help') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      options.values[name] = next;
      index += 1;
    } else {
      options.values[name] = true;
    }
  }
  return options;
}

function requiredOption(options, name) {
  const value = options.values[name];
  if (typeof value !== 'string') throw new UsageError('缺少 --' + name);
  return value;
}

const OUTPUT_DEFS = { list: 'ListOutput', check: 'CheckOutput', index: 'IndexOutput', migrate: 'MigrateOutput', structure: 'StructureOutput' };

function jsonLine(command, payload) {
  try {
    jsonSchema.assertValid({ $ref: '#/$defs/' + OUTPUT_DEFS[command] }, payload, 'bible ' + command + ' 輸出', OUTPUT_SCHEMA, SCHEMA_REFS);
  } catch (error) {
    throw new BibleError(error.message);
  }
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node bible.js list  --book <dir> [--json]',
  '  node bible.js check --book <dir> [--json]',
  '  node bible.js index --book <dir> [--apply] [--json]',
  '  node bible.js migrate --book <dir> [--group characters|factions|world] [--apply] [--force] [--json]',
  '  node bible.js structure --book <dir> --target <kind:id> [--apply] [--json]',
].join('\n');

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const command = options.positional[0];
  if (!command) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  try {
    if (command === 'list') {
      const book = requiredOption(options, 'book');
      const entries = readEntries(book);
      if (options.json) {
        jsonLine('list', { schema: BIBLE_SCHEMA, counts: entries.counts, drafts: entries.drafts, entries: entries.formal });
      } else {
        for (const entry of entries.formal) process.stdout.write(entry.label + '  ' + entry.name + '  ' + entry.path + '\n');
        process.stdout.write('草稿  ' + entries.drafts + '\n');
      }
      return 0;
    }
    if (command === 'check') {
      const book = requiredOption(options, 'book');
      const findings = checkBible(book);
      if (options.json) {
        jsonLine('check', { schema: BIBLE_SCHEMA, findings });
      } else if (!findings.length) {
        process.stdout.write('設定集檢查通過\n');
      } else {
        for (const finding of findings) process.stdout.write(finding.rule + '  ' + finding.path + '  ' + finding.message + '\n');
      }
      return findings.some((finding) => finding.severity === 'error') ? 1 : 0;
    }
    if (command === 'index') {
      const book = requiredOption(options, 'book');
      if (options.values.apply === true) {
        const result = writeIndex(book);
        process.stdout.write((result.changed ? '已重建：' : '無變更：') + result.path + '\n');
      } else {
        const document = buildIndex(book);
        if (options.json) jsonLine('index', { schema: BIBLE_SCHEMA, document });
        else process.stdout.write('將寫入 settings/' + INDEX_FILE + '：設定 ' + document.counts.settings + ' 筆、疑似重複 ' + document.duplicates.length + ' 組（乾跑）\n');
      }
      return 0;
    }
    if (command === 'migrate') {
      const rows = migrateSettings(requiredOption(options, 'book'), {
        group: options.values.group,
        apply: options.values.apply === true,
        force: options.values.force === true,
      });
      if (options.json) {
        jsonLine('migrate', { schema: BIBLE_SCHEMA, rows });
      } else if (!rows.length) {
        process.stdout.write('（沒有可遷移的 Markdown 設定）\n');
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.kind + ':' + row.id + '  ' + row.to + '\n');
      }
      return 0;
    }
    if (command === 'structure') {
      const rows = structureSettings(requiredOption(options, 'book'), {
        target: requiredOption(options, 'target'),
        apply: options.values.apply === true,
      });
      if (options.json) {
        jsonLine('structure', { schema: BIBLE_SCHEMA, rows });
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.target + (row.path ? '  ' + row.path : '') + '\n');
      }
      return 0;
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return error instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  BIBLE_SCHEMA,
  BibleError,
  GROUPS,
  INDEX_FILE,
  UsageError,
  buildIndex,
  checkBible,
  findDuplicates,
  looseNorm,
  main,
  migrateSettings,
  parseFrontmatter,
  readEntries,
  strictNorm,
  structureSettings,
  writeIndex,
};
