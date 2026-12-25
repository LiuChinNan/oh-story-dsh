#!/usr/bin/env node
'use strict';

/**
 * book-lint CLI: parse the arguments, run every rule group and print the report.
 * It owns the command surface; the rules live in book-lint-rules-*.
 */

const fs = require('node:fs');
const path = require('node:path');

const { resolveBookLayout } = require('./layout.js');
const { isPlainObject, readJson } = require('./book-lint-utils.js');
const { createFindings, filterFindings, summarize, sortFindings, formatText } = require('./book-lint-report.js');
const { checkLayoutNames, checkUnknownTopLevel, checkSpecFileNames, checkChapters, checkOutlineNames, checkRecordNames, checkSymlinks, checkWrongParent } = require('./book-lint-rules-n.js');
const { trackingStatePath, checkTrackingState, checkConfig, checkPersonalStates, checkDerivedViews } = require('./book-lint-rules-j.js');
const { checkFrontmatter } = require('./book-lint-rules-f.js');
const { checkCrossFile, checkNovelStudio, checkSpeechGateSettings } = require('./book-lint-rules-x.js');

const SCHEMA = 'book-lint/v1';
const SCRIPT_DIR = __dirname;
const RULE_IDS = [
  'N001', 'N002', 'N003', 'N004', 'N005', 'N006', 'N007', 'N008', 'N009', 'N010', 'N011', 'N012',
  'J001', 'J002', 'J003', 'J004', 'J005', 'J006', 'J007',
  'F001', 'F002', 'F003', 'F004',
  'X001', 'X002', 'X003', 'X004', 'X005', 'X006', 'X007',
  'M001',
];
const RULE_SET = new Set(RULE_IDS);
const STRICT_PROMOTES = new Set(['N002', 'N005', 'N012']);


function parseArgs(argv) {
  const args = { project: null, strict: false, json: false, baseline: null, diff: null, rules: null, allow: new Map(), allowGap: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = () => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (index + 1 >= argv.length) throw new Error(`${token} 需要值`);
      index += 1;
      return argv[index];
    };
    if (token === '--project' || token.startsWith('--project=')) args.project = value();
    else if (token === '--strict') args.strict = true;
    else if (token === '--json') args.json = true;
    else if (token === '--allow-gap') args.allowGap = true;
    else if (token === '--baseline' || token.startsWith('--baseline=')) args.baseline = value();
    else if (token === '--diff' || token.startsWith('--diff=')) args.diff = value();
    else if (token === '--rules' || token.startsWith('--rules=')) {
      args.rules = value().split(',').map((rule) => rule.trim()).filter(Boolean);
      for (const rule of args.rules) {
        if (!RULE_SET.has(rule) && !/^[NJFXM]$/.test(rule)) throw new Error(`未知規則：${rule}`);
      }
    } else if (token === '--allow' || token.startsWith('--allow=')) {
      const raw = value();
      const separator = raw.indexOf(':');
      if (separator <= 0) throw new Error('--allow 格式為 <規則>:<理由>');
      const rule = raw.slice(0, separator).trim();
      const reason = raw.slice(separator + 1).trim();
      if (!RULE_SET.has(rule)) throw new Error(`未知規則：${rule}`);
      if (!reason) throw new Error('--allow 需要理由');
      args.allow.set(rule, reason);
    } else if (token === '-h' || token === '--help') {
      args.help = true;
    } else {
      throw new Error(`無法辨識的參數：${token}`);
    }
  }
  return args;
}


function baselineKeys(file) {
  const parsed = readJson(file);
  if (!parsed.ok || !isPlainObject(parsed.value) || !Array.isArray(parsed.value.findings)) {
    throw new Error(`baseline 檔不可讀或格式不符：${file}`);
  }
  return new Set(parsed.value.findings.map((finding) => `${finding.rule}|${finding.path}|${finding.message}`));
}


function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`book-lint: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node book_lint.js --project <bookDir> [--strict] [--json] [--baseline <file>] [--diff <file>] [--rules <ids>] [--allow <rule>:<reason>] [--allow-gap]\n');
    return 0;
  }
  if (!args.project) {
    process.stderr.write('book-lint: 缺少 --project\n');
    return 2;
  }
  let layout;
  try {
    layout = resolveBookLayout(args.project);
  } catch (error) {
    process.stderr.write(`book-lint: ${error.message}\n`);
    return 2;
  }
  const root = layout.root;
  const findings = createFindings();

  checkLayoutNames(root, findings, args.strict);
  checkUnknownTopLevel(root, findings);
  checkSpecFileNames(root, layout, findings, args.strict);
  const chapters = checkChapters(root, layout, findings, args.allowGap);
  checkOutlineNames(root, layout, findings);
  checkRecordNames(root, layout, findings);
  checkSymlinks(root, findings);
  checkWrongParent(root, findings, args.strict);

  const statePath = trackingStatePath(root, layout);
  const state = statePath ? checkTrackingState(root, statePath, findings) : undefined;
  checkConfig(root, findings);
  checkPersonalStates(root, layout, findings);
  checkDerivedViews(root, statePath, findings);

  checkFrontmatter(root, layout, findings);
  checkCrossFile(root, layout, state, chapters, findings);
  checkSpeechGateSettings(root, layout, findings);
  checkNovelStudio(root, findings);

  let diff = null;
  if (args.diff) {
    try {
      diff = baselineKeys(args.diff);
    } catch (error) {
      process.stderr.write(`book-lint: ${error.message}\n`);
      return 2;
    }
  }
  const list = sortFindings(filterFindings(findings.list, { rules: args.rules, allow: args.allow, diff }));
  const report = { schema: SCHEMA, project: root, spec_file_names: layout.specFileNames, summary: summarize(list), findings: list };

  if (args.baseline) {
    try {
      fs.mkdirSync(path.dirname(path.resolve(args.baseline)), { recursive: true });
      fs.writeFileSync(args.baseline, `${JSON.stringify(report, null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`book-lint: 無法寫入 baseline：${error.message}\n`);
      return 2;
    }
  }

  process.stdout.write(args.json ? `${JSON.stringify(report, null, 2)}\n` : formatText(report));
  return report.summary.errors > 0 ? 1 : 0;
}

module.exports = { RULE_IDS, SCHEMA, main, parseArgs };
