#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeDocument, loadStyleWhitelist } = require('./normalize-punctuation-core.js');

const USAGE = `Usage: node normalize-punctuation-json.js --input FILE [--check] [--quote-mode keep|curly|ascii|yan] [--book DIR] [--field FIELD] [--json]

Normalize one text field of a JSON document with the same rules as normalize-punctuation.js:
  - the text field is --field when given, otherwise the first of "after", "body", "text" that is a string;
    a document with none of them is refused unless --field names one.
  - the .deslop-whitelist is loaded from --book when given, otherwise by walking up from the JSON file.
  - without --check the field's string is replaced in place (key order preserved, 2-space indent, trailing newline).
  - --check never writes; exits 1 when there are findings. --json prints { findings, changed } to stdout.
`;

// 契約固定的候選順序：提案/正文管線的既有 JSON 工件把定稿文字放在這些鍵之一。
const DEFAULT_FIELD_CANDIDATES = ['after', 'body', 'text'];

// 給 inline require 的入口（coordinator 走這條，不走 CLI）：
// - document 是已解析的 JSON 物件；欄位選取與 CLI 相同（field 指定，否則依序找 after/body/text）。
// - 回傳 { document, findings, changed }：changed 時原地替換該欄位的字串並回同一個物件，
//   未 changed 時 document 原樣回傳；序列化（2 空格縮排、尾換行）留給呼叫端。
// - findings 的 line/column 是「該欄位文字內」的行列，不是 JSON 檔案的行列。
// - 找不到可用欄位時不丟例外，回傳多一個 error 字串，由呼叫端決定怎麼報。
function normalizeJsonTarget(document, { field, quoteMode = 'keep', whitelist = [] } = {}) {
  const picked = pickTextField(document, field);
  if (!picked.ok) {
    return { document, findings: [], changed: false, error: picked.error };
  }

  const result = normalizeDocument(picked.value, quoteMode, whitelist);
  if (result.output === picked.value) {
    return { document, findings: result.findings, changed: false };
  }
  // 只替換該欄位的字串；鍵順序沿用解析出來的物件順序，序列化時不重排。
  document[picked.field] = result.output;
  return { document, findings: result.findings, changed: true };
}

function pickTextField(document, field) {
  if (field !== undefined) {
    const value = document[field];
    if (typeof value !== 'string') {
      return { ok: false, error: `field "${field}" is not a string` };
    }
    return { ok: true, field, value };
  }
  for (const candidate of DEFAULT_FIELD_CANDIDATES) {
    if (typeof document[candidate] === 'string') {
      return { ok: true, field: candidate, value: document[candidate] };
    }
  }
  return {
    ok: false,
    error: `no text field found: pass --field or provide one of ${DEFAULT_FIELD_CANDIDATES.map((name) => `"${name}"`).join(', "')} as a string`,
  };
}

// 與 loadStyleWhitelist（書內單步映射）不同：JSON 工件不一定落在 book layout 裡，
// 這裡從 JSON 檔案所在目錄逐級往上找第一個 .deslop-whitelist。
function findWhitelistUpFrom(startPath) {
  let dir = path.dirname(path.resolve(startPath));
  for (;;) {
    const candidate = path.join(dir, '.deslop-whitelist');
    try {
      return fs.readFileSync(candidate, 'utf8')
        .split(/\r?\n/).map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .sort((a, b) => b.length - a.length);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return [];
    dir = parent;
  }
}

function main(argv) {
  const options = {
    input: null,
    check: false,
    quoteMode: 'keep',
    book: null,
    field: undefined,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input') {
      const value = argv[i + 1];
      if (!value) die('--input requires a file');
      options.input = value;
      i += 1;
    } else if (arg.startsWith('--input=')) {
      options.input = arg.slice('--input='.length);
    } else if (arg === '--check') {
      options.check = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--quote-mode') {
      const value = argv[i + 1];
      if (!value) die('--quote-mode requires keep, curly, ascii, or yan');
      options.quoteMode = value;
      i += 1;
    } else if (arg.startsWith('--quote-mode=')) {
      options.quoteMode = arg.slice('--quote-mode='.length);
    } else if (arg === '--book') {
      const value = argv[i + 1];
      if (!value) die('--book requires a directory');
      options.book = value;
      i += 1;
    } else if (arg.startsWith('--book=')) {
      options.book = arg.slice('--book='.length);
    } else if (arg === '--field') {
      const value = argv[i + 1];
      if (!value) die('--field requires a field name');
      options.field = value;
      i += 1;
    } else if (arg.startsWith('--field=')) {
      options.field = arg.slice('--field='.length);
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(USAGE);
      return 0;
    } else if (arg.startsWith('-')) {
      die(`Unknown option: ${arg}`);
    } else {
      die(`Unexpected argument: ${arg}`);
    }
  }

  if (!['keep', 'curly', 'ascii', 'yan'].includes(options.quoteMode)) {
    die(`Invalid --quote-mode: ${options.quoteMode}`);
  }
  if (!options.input) {
    die('--input is required');
  }

  const inputPath = path.resolve(options.input);
  let raw;
  try {
    raw = fs.readFileSync(inputPath, 'utf8');
  } catch (error) {
    return fail(`${options.input}: unable to read (${error.message})`);
  }

  let document;
  try {
    document = JSON.parse(raw);
  } catch (error) {
    return fail(`${options.input}: invalid JSON (${error.message})`);
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    return fail(`${options.input}: expected a JSON object`);
  }

  let whitelist;
  try {
    whitelist = options.book
      ? loadStyleWhitelist(path.join(path.resolve(options.book), '_'))
      : findWhitelistUpFrom(inputPath);
  } catch (error) {
    return fail(`${options.input}: unable to read .deslop-whitelist (${error.message})`);
  }

  const result = normalizeJsonTarget(document, {
    field: options.field,
    quoteMode: options.quoteMode,
    whitelist,
  });
  if (result.error) {
    return fail(`${options.input}: ${result.error}`);
  }

  if (options.check) {
    if (options.json) {
      // changed 的語義是「檔案是否被改寫」；--check 永不寫檔，一律報 false。
      console.log(JSON.stringify({ findings: result.findings, changed: false }));
    } else {
      for (const finding of result.findings) {
        console.log(`${options.input}:${finding.line}:${finding.column}: ${finding.type}: ${finding.message}`);
      }
    }
    return result.findings.length > 0 ? 1 : 0;
  }

  let changedFiles = 0;
  if (result.changed) {
    try {
      fs.writeFileSync(inputPath, `${JSON.stringify(result.document, null, 2)}\n`, 'utf8');
      changedFiles = 1;
    } catch (error) {
      return fail(`${options.input}: unable to write (${error.message})`);
    }
  }

  if (options.json) {
    // --json 時 stdout 只有一份機器可讀的 JSON，不再夾人讀的進度行。
    console.log(JSON.stringify({ findings: result.findings, changed: result.changed }));
    return 0;
  }

  if (result.changed) {
    console.log(`${options.input}: normalized (${result.findings.length} issue${result.findings.length === 1 ? '' : 's'})`);
  }
  console.log(`Done. Changed files: ${changedFiles}`);
  return 0;
}

function fail(message) {
  console.error(message);
  console.error(USAGE.trimEnd());
  return 2;
}

function die(message) {
  console.error(message);
  console.error(USAGE.trimEnd());
  process.exit(2);
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { normalizeJsonTarget };
