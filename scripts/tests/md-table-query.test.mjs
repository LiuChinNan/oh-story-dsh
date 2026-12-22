import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectTables, parseTables, queryRecords, toRecords } from '../md-table-query.mjs';

const TEXT = `前言
| 章節 | 事件 | 狀態 |
|------|------|------|
| 第7章 | 採訪 | 好奇 |
| 第8章 | 微信 | 親近 |
尾註`;

test('parses a Markdown table out of prose', () => {
  const tables = parseTables(TEXT, 'text');
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].header, ['章節', '事件', '狀態']);
  assert.deepEqual(tables[0].rows, [
    ['第7章', '採訪', '好奇'],
    ['第8章', '微信', '親近']
  ]);
});

test('turns rows into records keyed by the header', () => {
  const [table] = parseTables(TEXT);
  assert.deepEqual(toRecords(table)[1], { 章節: '第8章', 事件: '微信', 狀態: '親近' });
});

test('queries by column and projects columns', () => {
  const records = toRecords(parseTables(TEXT)[0]);
  assert.deepEqual(queryRecords(records, { where: '章節=第7章' }), [
    { 章節: '第7章', 事件: '採訪', 狀態: '好奇' }
  ]);
  assert.deepEqual(queryRecords(records, { select: '事件' }), [{ 事件: '採訪' }, { 事件: '微信' }]);
});

test('finds tables inside nested JSON strings by path', () => {
  const tables = collectTables({ sections: { notes: '無表格', text: TEXT } });
  assert.equal(tables.length, 1);
  assert.equal(tables[0].path, 'sections.text');
});

test('keeps escaped pipes inside a cell', () => {
  const [table] = parseTables('| a | b |\n|---|---|\n| x \\| y | z |');
  assert.deepEqual(table.rows, [['x | y', 'z']]);
});

test('ignores a pipe line that is not a table', () => {
  assert.deepEqual(parseTables('只是想分隔 | 不是表格'), []);
});
