'use strict';

/**
 * One record as labelled fields, never a table. A field with no value is
 * omitted instead of printed as an empty cell: absence is information.
 */
function renderFieldRecord(record) {
  const title = record?.title;
  const lines = title === undefined || title === null || title === '' ? [] : [`## ${String(title)}`];
  for (const field of Array.isArray(record?.fields) ? record.fields : []) {
    const value = field?.value;
    if (value === undefined || value === null || value === '') continue;
    const text = Array.isArray(value) ? value.join('、') : String(value);
    if (text === '') continue;
    lines.push(`- ${field.label}：${text}`);
  }
  return lines.join('\n');
}

function renderFieldRecords(records) {
  const blocks = (Array.isArray(records) ? records : []).map(renderFieldRecord).filter(Boolean);
  return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`;
}

module.exports = { renderFieldRecord, renderFieldRecords };
