#!/usr/bin/env node
'use strict';

/**
 * tracking_query.js - the agent-facing query interface over tracking state.
 *
 * Agents ask for a record instead of grepping .md or .json entry files. The
 * generic `query --kind` form is the core; the named commands are the few
 * questions the story workflow asks repeatedly.
 *
 * CLI:
 *   node tracking_query.js --project DIR [--chapter N] [--limit N] [--json] <command>
 *   commands: event <id> | timeline | promise <id> | foreshadow <id>
 *             | open-promises | open-foreshadows | character <id>
 *             | who-knows <factId> | secrets [characterId]
 *             | query --kind <kind> [--id <id>]
 *
 * Exit codes: 0 ok, 1 query error, 2 usage error.
 */

const { createQuery, TrackingQueryError } = require('./tracking-query.js');
const { renderFieldRecords } = require('./field-block.js');
const { INDEXABLE_KINDS, queryEntries } = require('./tracking-index.js');

function parseArgs(argv) {
  const args = { project: null, chapter: undefined, limit: undefined, json: false, kind: null, id: null, help: false, command: null, positional: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = () => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      index += 1;
      if (index >= argv.length) throw new Error(`${token} 需要值`);
      return argv[index];
    };
    if (token === '--project' || token.startsWith('--project=')) args.project = value();
    else if (token === '--chapter' || token.startsWith('--chapter=')) {
      const raw = value();
      if (!/^\d+$/.test(raw)) throw new Error(`--chapter 需要非負整數：${raw}`);
      args.chapter = Number(raw);
    } else if (token === '--limit' || token.startsWith('--limit=')) {
      const raw = value();
      if (!/^\d+$/.test(raw)) throw new Error(`--limit 需要非負整數：${raw}`);
      args.limit = Number(raw);
    } else if (token === '--kind' || token.startsWith('--kind=')) args.kind = value();
    else if (token === '--id' || token.startsWith('--id=')) args.id = value();
    else if (token === '--json') args.json = true;
    else if (token === '-h' || token === '--help') args.help = true;
    else if (token.startsWith('--')) throw new Error(`無法辨識的參數：${token}`);
    else if (args.command === null) args.command = token;
    else args.positional.push(token);
  }
  return args;
}

const USAGE = [
  'usage: node tracking_query.js --project DIR [--chapter N] [--limit N] [--json] <command>',
  '  event <id>',
  '  timeline [--limit N]',
  '  promise <id>｜foreshadow <id>',
  '  open-promises｜open-foreshadows',
  '  character <id>',
  '  characters',
  '  context',
  '  who-knows <factId>',
  '  secrets [characterId]',
  '  query --kind <kind> [--id <id>]',
  '  （raw 條目 kind：tracking-character｜tracking-promise｜tracking-event｜tracking-faction｜tracking-world 直接輸出條目 JSON，走可棄读的 SQLite 讀取索引）',
].join('\n');

function run(args) {
  const query = createQuery(args.project, { chapter: args.chapter });
  const first = args.positional[0];
  switch (args.command) {
    case 'event': return [query.event(first)];
    case 'timeline': return query.timeline({ limit: args.limit });
    case 'promise':
    case 'foreshadow': return [query.promise(first)];
    case 'open-promises':
    case 'open-foreshadows': return query.openPromises();
    case 'character': return [query.character(first)];
    case 'characters': return query.characters();
    case 'context': return [query.context()];
    case 'who-knows': return query.whoKnows(first);
    case 'secrets': return first === undefined ? query.secrets() : query.characterSecrets(first);
    case 'query': {
      if (!args.kind) throw new TrackingQueryError('query 需要 --kind');
      if (INDEXABLE_KINDS.has(args.kind)) {
        // Raw entry kinds are served through the disposable SQLite index;
        // queryEntries itself falls back to the JSON entry files on any
        // index failure, so correctness never depends on the cache. The
        // record is the entry JSON itself (for --json / raw rendering).
        return queryEntries(args.project, { kind: args.kind, id: args.id, chapter: args.chapter });
      }
      return query.query(args.kind, { id: args.id });
    }
    default:
      throw new TrackingQueryError(`不支援的指令：${args.command}`);
  }
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`tracking-query: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!args.project) {
    process.stderr.write('tracking-query: 缺少 --project\n');
    return 2;
  }
  if (args.command === null) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  let records;
  try {
    records = run(args);
  } catch (error) {
    if (error instanceof TrackingQueryError) {
      process.stderr.write(`tracking-query: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
  // Raw entry kinds answer with the entry document itself; there is no
  // field-record shape for it.
  const raw = args.command === 'query' && INDEXABLE_KINDS.has(args.kind);
  process.stdout.write(args.json || raw ? `${JSON.stringify(records, null, 2)}\n` : renderFieldRecords(records));
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { USAGE, main, parseArgs, run };
