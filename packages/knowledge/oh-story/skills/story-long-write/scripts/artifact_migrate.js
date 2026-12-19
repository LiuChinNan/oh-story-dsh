#!/usr/bin/env node
'use strict';

/**
 * artifact_migrate.js - one dry-run and one apply for migrating a book's
 * Markdown artifacts to JSON, never overwriting a conflict.
 *
 * Steps run in this order and only inside this skill's deployment:
 *   layout    migrate-layout.js    rename legacy directory spellings
 *   settings  settings-compile.js  check in dry-run, compile on apply
 *   outline   outline_migrate.js   book/volume outline and scene-plan JSON
 *   tracking  tracking_migrate.js  tracking-* JSON
 *
 * --force is never passed: a conflict is reported and left untouched.
 *
 * CLI:
 *   node artifact_migrate.js --book <dir> [--apply] [--json]
 *                            [--only layout,settings,outline,tracking] [--skip-audit]
 *
 * Exit codes: 0 ok, 1 a step failed or an apply left conflicts, 2 usage error.
 */

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const SCHEMA = 'artifact-migrate/v1';
const SCRIPT_DIR = __dirname;

const STEPS = [
  {
    id: 'layout',
    script: 'migrate-layout.js',
    args: ({ book, apply }) => ['--project', book, ...(apply ? ['--apply'] : [])],
  },
  {
    id: 'settings',
    script: 'settings-compile.js',
    args: ({ book, apply }) => (apply ? ['compile', '--book', book] : ['check', '--book', book]),
  },
  {
    id: 'outline',
    script: 'outline_migrate.js',
    args: ({ book, apply }) => ['migrate', '--book', book, ...(apply ? ['--apply'] : []), '--json'],
  },
  {
    id: 'tracking',
    script: 'tracking_migrate.js',
    args: ({ book, apply }) => ['migrate', '--book', book, ...(apply ? ['--apply'] : []), '--json'],
  },
];

const AUDITS = [
  { id: 'migration_audit', script: 'migration_audit.js', args: (book) => ['--book', book, '--json'] },
  { id: 'book_lint', script: 'book_lint.js', args: (book) => ['--project', book, '--json'] },
];

function defaultRunner(step, args, book) {
  const result = spawnSync(process.execPath, [path.join(SCRIPT_DIR, step.script), ...args], {
    cwd: book,
    encoding: 'utf8',
    timeout: 120000,
  });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Planned rows and conflicts from a step's JSON output, when it has one. */
function readStep(step, result) {
  const detail = parseJson(result.stdout);
  let planned = 0;
  let conflicts = 0;
  if (detail !== null && typeof detail === 'object') {
    if (Array.isArray(detail.rows)) {
      for (const row of detail.rows) {
        if (row.action === 'conflict') conflicts += 1;
        else if (row.action !== 'unchanged') planned += 1;
      }
    }
    if (Array.isArray(detail.renames)) planned += detail.renames.length;
    if (Array.isArray(detail.conflicts)) conflicts += detail.conflicts.length;
    if (Array.isArray(detail.errors)) conflicts += detail.errors.length;
  } else if (step.id === 'settings') {
    const match = /compiled (\d+) class file/.exec(result.stdout);
    if (match) planned = Number(match[1]);
  }
  return { planned, conflicts, detail };
}

function runAudit(book, runner) {
  const audit = {};
  for (const item of AUDITS) {
    const result = runner(item, item.args(book), book);
    const detail = parseJson(result.stdout);
    audit[item.id] = {
      status: result.status,
      summary: detail && typeof detail === 'object' ? detail.summary ?? null : null,
    };
  }
  return audit;
}

/**
 * Run the migration plan. `runner` is injectable so orchestration is tested
 * without spawning the real migrators.
 */
function run({ book, apply = false, only = null, runner = defaultRunner, audit = true }) {
  const selected = only === null ? STEPS : STEPS.filter((step) => only.includes(step.id));
  const steps = [];
  let stopped = false;
  for (const step of selected) {
    if (stopped) {
      steps.push({ id: step.id, status: 'skipped', exit: null, planned: 0, conflicts: 0, stderr: '' });
      continue;
    }
    const args = step.args({ book, apply });
    const result = runner(step, args, book);
    const read = readStep(step, result);
    const status = result.status === 0 ? 'ok' : 'failed';
    steps.push({ id: step.id, status, exit: result.status, ...read, stderr: (result.stderr || '').trim().slice(0, 2000) });
    if (apply && status === 'failed') stopped = true;
  }
  const failed = steps.some((step) => step.status === 'failed');
  const conflicts = steps.reduce((sum, step) => sum + step.conflicts, 0);
  // A dry-run only reports conflicts; an apply that leaves them is not ok.
  const ok = !failed && !(apply && conflicts > 0);
  return {
    schema: SCHEMA,
    book: path.resolve(book),
    apply,
    ok,
    steps,
    audit: audit ? runAudit(book, runner) : null,
    exitCode: failed || (apply && conflicts > 0) ? 1 : 0,
  };
}

function formatText(result) {
  const lines = [`artifact-migrate ${result.book} (${result.apply ? 'apply' : 'dry-run'})`];
  for (const step of result.steps) {
    const counts = step.planned || step.conflicts ? `  planned ${step.planned}, conflicts ${step.conflicts}` : '';
    lines.push(`  ${step.id.padEnd(9)} ${step.status}${counts}`);
    if (step.status === 'failed' && step.stderr) lines.push(`    ${step.stderr.split('\n')[0]}`);
  }
  if (result.audit) {
    for (const [id, item] of Object.entries(result.audit)) {
      lines.push(`  ${id} ${item.status === 0 ? 'ok' : 'failed'}${item.summary ? ` ${JSON.stringify(item.summary)}` : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const args = { book: null, apply: false, json: false, only: null, audit: true, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const readValue = () => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (index + 1 >= argv.length) throw new Error(`${token} 需要值`);
      index += 1;
      return argv[index];
    };
    if (token === '--book' || token.startsWith('--book=')) args.book = readValue();
    else if (token === '--apply') args.apply = true;
    else if (token === '--json') args.json = true;
    else if (token === '--skip-audit') args.audit = false;
    else if (token === '--only' || token.startsWith('--only=')) {
      const ids = readValue().split(',').map((id) => id.trim()).filter(Boolean);
      for (const id of ids) {
        if (!STEPS.some((step) => step.id === id)) throw new Error(`未知步驟：${id}`);
      }
      args.only = ids;
    } else if (token === '-h' || token === '--help') args.help = true;
    else throw new Error(`無法辨識的參數：${token}`);
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`artifact-migrate: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node artifact_migrate.js --book <dir> [--apply] [--json] [--only <ids>] [--skip-audit]\n');
    return 0;
  }
  if (!args.book) {
    process.stderr.write('artifact-migrate: 缺少 --book\n');
    return 2;
  }
  const result = run({ book: args.book, apply: args.apply, only: args.only, audit: args.audit });
  process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : formatText(result));
  return result.exitCode;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { STEPS, SCHEMA, main, parseArgs, readStep, run };
