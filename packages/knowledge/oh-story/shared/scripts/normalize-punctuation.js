#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeDocument, loadStyleWhitelist } = require('./normalize-punctuation-core.js');

const USAGE = `Usage: node normalize-punctuation.js [--check] [--mode=auto|long|short] [--quote-mode keep|curly|ascii|yan] <file...>

Normalize正文 punctuation deterministically:
  - keep standard ellipses (……) in dialogue, 【…】 panels, and narration; unify non-standard ellipses (..., single …, ………+, 。。。+, .……..) to ……
  - keep standard em dashes (——) in dialogue quotes (“”「」『』 and paired ASCII ") and narration across both long and short modes; unify non-standard dashes (single —, triple ———+, --) to —— (and numeric ranges like 10--20 to 「到」 both inside and outside quotes)
  - --mode=auto|long|short is accepted for CLI symmetry with check-ai-patterns.js (narration —— density is governed by check-ai-patterns.js)
  - remove markdown divider lines (---) from正文
  - preserve pause punctuation covered by book-local .deslop-whitelist literals
  - keep quote style by default; convert quotes only when explicitly requested (curly|ascii|yan)
`;

const options = {
  check: false,
  mode: 'auto',
  quoteMode: 'keep',
  files: [],
};

for (let i = 2; i < process.argv.length; i += 1) {
  const arg = process.argv[i];
  if (arg === '--check') {
    options.check = true;
  } else if (arg === '--mode') {
    const value = process.argv[i + 1];
    if (!value) die('--mode requires auto, long, or short');
    options.mode = value;
    i += 1;
  } else if (arg.startsWith('--mode=')) {
    options.mode = arg.slice('--mode='.length);
  } else if (arg === '--quote-mode') {
    const value = process.argv[i + 1];
    if (!value) die('--quote-mode requires keep, curly, ascii, or yan');
    options.quoteMode = value;
    i += 1;
  } else if (arg.startsWith('--quote-mode=')) {
    options.quoteMode = arg.slice('--quote-mode='.length);
  } else if (arg === '-h' || arg === '--help') {
    process.stdout.write(USAGE);
    process.exit(0);
  } else if (arg.startsWith('-')) {
    die(`Unknown option: ${arg}`);
  } else {
    options.files.push(arg);
  }
}

if (!['auto', 'long', 'short'].includes(options.mode)) {
  die(`Invalid --mode: ${options.mode}`);
}
if (!['keep', 'curly', 'ascii', 'yan'].includes(options.quoteMode)) {
  die(`Invalid --quote-mode: ${options.quoteMode}`);
}
if (options.files.length === 0) {
  die('No files provided');
}

let totalFindings = 0;
let changedFiles = 0;
let failed = false;

for (const file of options.files) {
  const fullPath = path.resolve(file);
  let input;
  try {
    input = fs.readFileSync(fullPath, 'utf8');
  } catch (error) {
    failed = true;
    console.error(`${file}: unable to read (${error.message})`);
    continue;
  }

  let whitelist;
  try { whitelist = loadStyleWhitelist(fullPath); }
  catch (error) { die(`${file}: unable to read .deslop-whitelist (${error.message})`); }
  const result = normalizeDocument(input, options.quoteMode, whitelist);
  totalFindings += result.findings.length;

  if (options.check) {
    for (const finding of result.findings) {
      console.log(`${file}:${finding.line}:${finding.column}: ${finding.type}: ${finding.message}`);
    }
    continue;
  }

  if (result.output !== input) {
    fs.writeFileSync(fullPath, result.output, 'utf8');
    changedFiles += 1;
    console.log(`${file}: normalized (${result.findings.length} issue${result.findings.length === 1 ? '' : 's'})`);
  }
}

if (failed) {
  process.exit(2);
}
if (options.check && totalFindings > 0) {
  process.exit(1);
}
if (!options.check) {
  console.log(`Done. Changed files: ${changedFiles}`);
}

function die(message) {
  console.error(message);
  console.error(USAGE.trimEnd());
  process.exit(2);
}
