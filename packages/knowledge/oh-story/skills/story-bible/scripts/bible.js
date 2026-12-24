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
 * `structure --apply` is the one command that does rewrite a canonical settings
 * document, so a write that changes its bytes needs an accepted proposal for that
 * logical target; the gate and its match rule are in bible-sections.js, and a
 * refusal writes nothing at all.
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

const { mintXTag } = require('./x-tag.js');
const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');
const { BibleError, UsageError, isDir, isFile, isObject, requireBook, unquote, aliasList } = require('./bible-utils.js');
const { BIBLE_SCHEMA, INDEX_SCHEMA, OUTPUT_SCHEMA, SCHEMA_REFS } = require('./bible-schema.js');
const { parseFrontmatter, firstLine, strictNorm, looseNorm, readEntries, findDuplicates, stable, buildIndex, indexPath, writeIndex, personalState, INDEX_FILE, GROUPS } = require('./bible-index.js');
const { structureSettings, attachReviewRef, reviewLedgerFile, verifyReviewLedger, writeReviewLedger, MIGRATION_MAP, REVIEW_LINKED_KINDS, SECTION_ALIASES, STRUCTURE_BY_KIND } = require('./bible-sections.js');
const { migrateSettings } = require('./bible-migrate.js');
const { checkBible } = require('./bible-check.js');



// Only suffixes that name a place at a bigger scale; not 走廊/要塞, which can be different places.

// ---------------------------------------------------------------------------
// Markdown -> JSON migration.
// ---------------------------------------------------------------------------


/**
 * Wrap each Markdown setting entry as its kind's JSON document. The body is
 * preserved verbatim in `body`; the .md file is never changed or deleted.
 * Existing JSON is never overwritten unless { force: true }.
 */

// 只有 schema 帶 sections.review_id 的 kind 才接帳本：core $defs.Character.Profile 與
// world.schema.json 有這個欄位，faction 沒有，所以 faction 刻意不在名單內。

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
