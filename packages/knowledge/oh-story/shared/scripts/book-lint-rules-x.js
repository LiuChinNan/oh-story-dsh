'use strict';

/** X rules: cross-file consistency and leftover Novel Studio names. */

const fs = require('node:fs');
const path = require('node:path');

const { isDir, outlineNumbers, parseVolumeRange, readText, rel } = require('./book-lint-utils.js');
const { NOVEL_STUDIO_NAMES } = require('./book-lint-rules-n.js');


function checkCrossFile(root, layout, state, chapters, findings) {
  const outlineDir = layout.dirs.outline;
  const outlineEntries = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      const numbers = outlineNumbers(name);
      if (numbers) outlineEntries.push({ name, ...numbers });
    }
  }

  const volumeRanges = [];
  if (outlineDir && isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).sort()) {
      if (!/^volume-\d+\.md$/.test(name)) continue;
      const range = parseVolumeRange(readText(path.join(outlineDir, name)));
      if (range) volumeRanges.push({ name, ...range });
    }
  }

  // X005 volume ranges overlap
  for (let i = 0; i < volumeRanges.length; i += 1) {
    for (let j = i + 1; j < volumeRanges.length; j += 1) {
      const a = volumeRanges[i];
      const b = volumeRanges[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X005', 'error', rel(root, path.join(outlineDir, b.name)), `卷綱章節範圍與 ${a.name} 重疊`);
      }
    }
  }

  // X006 chapter outline ranges overlap
  for (let i = 0; i < outlineEntries.length; i += 1) {
    for (let j = i + 1; j < outlineEntries.length; j += 1) {
      const a = outlineEntries[i];
      const b = outlineEntries[j];
      if (a.first <= b.last && b.first <= a.last) {
        findings.add('X006', 'error', rel(root, path.join(outlineDir, b.name)), `章綱區間與 ${a.name} 重疊`);
      }
    }
  }

  // X001 chapter outline not covered by any parsed volume range
  if (volumeRanges.length) {
    for (const entry of outlineEntries) {
      const covered = volumeRanges.some((range) => entry.first >= range.first && entry.last <= range.last);
      if (!covered) {
        findings.add('X001', 'warning', rel(root, path.join(outlineDir, entry.name)), '章綱章號沒有卷綱涵蓋');
      }
    }
  }

  const chapterNumbers = new Set(chapters.map((item) => item.chapter).filter((n) => n !== null));
  const outlineCovered = new Set();
  for (const entry of outlineEntries) {
    for (let chapter = entry.first; chapter <= entry.last; chapter += 1) outlineCovered.add(chapter);
  }

  // X002 prose chapter has no chapter outline
  for (const chapter of [...chapterNumbers].sort((a, b) => a - b)) {
    if (outlineEntries.length && !outlineCovered.has(chapter)) {
      findings.add('X002', 'warning', rel(root, layout.dirs.chapters), `正文第${chapter}章沒有章綱`);
    }
  }

  // X003 record has no prose chapter
  const recordsDir = layout.dir('tracking.records');
  if (recordsDir && isDir(recordsDir)) {
    for (const name of fs.readdirSync(recordsDir).sort()) {
      const match = /^(?:ch-(\d+)|第(\d+)章)\.md$/.exec(name);
      if (!match) continue;
      const chapter = Number(match[1] || match[2]);
      if (!chapterNumbers.has(chapter)) {
        findings.add('X003', 'warning', rel(root, path.join(recordsDir, name)), `逐章記錄第${chapter}章沒有對應正文`);
      }
    }
  }

  // X004 last_committed_chapter exceeds the highest prose chapter
  if (state && Number.isInteger(state.last_committed_chapter) && chapterNumbers.size) {
    const highest = Math.max(...chapterNumbers);
    if (state.last_committed_chapter > highest) {
      findings.add('X004', 'error', rel(root, layout.dirs.tracking), `last_committed_chapter=${state.last_committed_chapter} 大於正文最大章號 ${highest}`);
    }
  }
}


function checkNovelStudio(root, findings) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!NOVEL_STUDIO_NAMES.has(entry.name)) continue;
    findings.add('M001', 'warning', entry.name, '書內出現 novel-studio 版面產物，Oh Story 不讀取');
  }
}

module.exports = { checkCrossFile, checkNovelStudio };
