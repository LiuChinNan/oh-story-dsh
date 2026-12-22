#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const USAGE = `usage:
  node scripts/md-table-query.mjs extract <file.json|file.md> [--table N] [--records]
  node scripts/md-table-query.mjs query <file> [--table N] [--where column=value] [--select column,column]

Reads Markdown tables embedded in text. JSON files are walked recursively, so a
table stored inside a prose field is found by its path; Markdown files are read
whole. Rows are addressed by their header names.`;

const SEPARATOR = /^:?-{3,}:?$/;

function splitRow(line) {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

export function parseTables(text, path = '') {
  const tables = [];
  let current;

  const close = () => {
    if (current && current.rows.length > 0) tables.push(current);
    current = undefined;
  };

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) {
      close();
      continue;
    }
    const cells = splitRow(line);
    if (!current) {
      current = { path, header: cells, rows: [] };
      continue;
    }
    if (cells.length > 0 && cells.every((cell) => SEPARATOR.test(cell))) continue;
    current.rows.push(current.header.map((_, index) => cells[index] ?? ''));
  }
  close();
  return tables;
}

export function toRecords(table) {
  return table.rows.map((row) =>
    Object.fromEntries(table.header.map((name, index) => [name, row[index] ?? '']))
  );
}

export function queryRecords(records, { where, select } = {}) {
  const separator = where ? where.indexOf('=') : -1;
  const whereKey = separator === -1 ? undefined : where.slice(0, separator);
  const whereValue = separator === -1 ? undefined : where.slice(separator + 1);
  const columns = select
    ? select.split(',').map((column) => column.trim()).filter(Boolean)
    : undefined;
  return records
    .filter((record) => whereKey === undefined || String(record[whereKey] ?? '').includes(whereValue))
    .map((record) =>
      columns
        ? Object.fromEntries(columns.map((column) => [column, record[column] ?? '']))
        : record
    );
}

export function collectTables(value, path = '') {
  if (typeof value === 'string') return parseTables(value, path);
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectTables(item, `${path}[${index}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) =>
      collectTables(item, path ? `${path}.${key}` : key)
    );
  }
  return [];
}

function options(argv) {
  const flags = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (!name.startsWith('--')) continue;
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) flags.set(name, true);
    else {
      flags.set(name, next);
      index += 1;
    }
  }
  return flags;
}

function main() {
  const [command, file] = process.argv.slice(2);
  if (!command || !file || !['extract', 'query'].includes(command)) {
    console.error(USAGE);
    process.exit(2);
  }
  const flags = options(process.argv.slice(4));
  const raw = readFileSync(file, 'utf8');
  const tables = file.endsWith('.json') ? collectTables(JSON.parse(raw)) : parseTables(raw, file);
  const index = Number(flags.get('--table') ?? 0);
  const table = tables[index];
  if (!table) {
    console.error(`no table ${index} in ${file} (${tables.length} found)`);
    process.exit(1);
  }
  if (command === 'extract') {
    const output = flags.has('--records')
      ? toRecords(table)
      : tables.map((entry, position) => ({
          index: position,
          path: entry.path,
          header: entry.header,
          rows: entry.rows.length
        }));
    console.log(JSON.stringify(output, null, 2));
    return;
  }
  const records = queryRecords(toRecords(table), {
    where: flags.get('--where'),
    select: flags.get('--select')
  });
  console.log(JSON.stringify(records, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
