'use strict';

/** N rules: book layout names, spec file names, chapter and record names, symlinks and misplaced entries. */

const fs = require('node:fs');
const { BOOK_DIRS, SPEC_FILES, SUB_DIRS } = require('./layout.js');
const path = require('node:path');

const { isDir, isFile, rel, walk } = require('./book-lint-utils.js');
const { severityOf } = require('./book-lint-report.js');

const NOVEL_STUDIO_NAMES = new Set(['book.json', 'bible', 'manuscript', 'candidates', '.studio']);


function checkLayoutNames(root, findings, strict) {
  const families = [];
  for (const [key, names] of Object.entries(BOOK_DIRS)) families.push({ key, parent: root, names });
  for (const [key, names] of Object.entries(SUB_DIRS)) {
    const [parentKey] = key.split('.');
    const parentNames = BOOK_DIRS[parentKey] || (parentKey === 'story' ? BOOK_DIRS.story : null);
    if (!parentNames) continue;
    const parent = [parentNames[0], ...parentNames.slice(1)]
      .map((name) => path.join(root, name))
      .find(isDir);
    if (parent) families.push({ key, parent, names });
  }
  for (const family of families) {
    const existing = family.names.filter((name) => isDir(path.join(family.parent, name)));
    const canonical = family.names[0];
    if (existing.length > 1) {
      findings.add('N001', 'error', rel(root, family.parent), `同一邏輯目錄同時存在多種拼寫：${existing.join('、')}`, {
        canonical,
        also: existing.filter((name) => name !== canonical),
      });
    } else if (existing.length === 1 && existing[0] !== canonical) {
      findings.add('N002', severityOf('N002', strict), rel(root, family.parent), `只有舊名目錄 ${existing[0]}，缺少 canonical ${canonical}`);
    }
  }
}


function checkUnknownTopLevel(root, findings) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  const known = new Set(Object.values(BOOK_DIRS).flat());
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (known.has(entry.name)) continue;
    if (NOVEL_STUDIO_NAMES.has(entry.name)) continue;
    if (entry.name === 'illustrations' || entry.name === '插画' || entry.name === '插圖') continue;
    if (['characters', '角色', 'factions', 'world', '世界觀', '世界观'].includes(entry.name)) continue;
    findings.add('N003', 'warning', entry.name, '書根出現未知的第一層目錄');
  }
}


function specFilesIn(parent) {
  const byKind = [];
  for (const [kind, entry] of Object.entries(SPEC_FILES)) {
    const dir = parent ? path.join(parent, entry.dir) : null;
    if (!dir || !isDir(dir)) continue;
    const existing = [...new Set(Object.values(entry.names))].filter((name) => isFile(path.join(dir, name)));
    byKind.push({ kind, dir, entry, existing });
  }
  return byKind;
}


function checkSpecFileNames(root, layout, findings, strict) {
  for (const { kind, dir, entry, existing } of specFilesIn(root)) {
    if (existing.length > 1) {
      findings.add('N004', 'error', rel(root, dir), `${kind} 同時存在多個語言檔名：${existing.join('、')}`);
      continue;
    }
    if (existing.length !== 1) continue;
    const expected = entry.names[layout.specFileNames] || entry.names.en;
    if (existing[0] !== expected) {
      findings.add('N005', severityOf('N005', strict), rel(root, path.join(dir, existing[0])), `${kind} 檔名不是 spec_file_names=${layout.specFileNames} 的寫入名 ${expected}`);
    }
  }
}


function chaptersOf(root, layout) {
  const dir = layout.dirs.chapters;
  if (!dir || !isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => {
      const full = path.join(dir, name);
      const match = /^第(\d{3})章_.+\.md$/.exec(name);
      const loose = /^第(\d+)章/.exec(name);
      return { name, full, canonical: match !== null, chapter: loose ? Number(loose[1]) : null };
    });
}


function checkChapters(root, layout, findings, allowGap) {
  const chapters = chaptersOf(root, layout);
  const seen = new Map();
  for (const item of chapters) {
    if (!item.canonical) {
      findings.add('N006', 'error', rel(root, item.full), '正文檔名不符合 第{N:03}章_{章名}.md');
    }
    if (item.chapter === null) continue;
    if (seen.has(item.chapter)) {
      findings.add('N007', 'error', rel(root, item.full), `正文章號重複：第${item.chapter}章`, { also: rel(root, seen.get(item.chapter)) });
    } else {
      seen.set(item.chapter, item.full);
    }
  }
  if (!allowGap && seen.size) {
    const max = Math.max(...seen.keys());
    const missing = [];
    for (let chapter = 1; chapter <= max; chapter += 1) if (!seen.has(chapter)) missing.push(chapter);
    if (missing.length) {
      findings.add('N008', 'warning', rel(root, layout.dirs.chapters), `正文章號有斷號：${missing.slice(0, 12).join('、')}${missing.length > 12 ? '…' : ''}`, { missing });
    }
  }
  return chapters;
}


function checkOutlineNames(root, layout, findings) {
  const dir = layout.dirs.outline;
  if (!dir || !isDir(dir)) return;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue;
    if (/^volume-/.test(name) && !/^volume-\d{2}\.md$/.test(name)) {
      findings.add('N009', 'error', rel(root, path.join(dir, name)), '卷綱檔名位數不符（canonical volume-{NN}.md）');
    }
    if (/^chapter-/.test(name)) {
      const match = /^chapter-(\d+)(?:-(\d+))?\.md$/.exec(name);
      if (!match) {
        findings.add('N009', 'error', rel(root, path.join(dir, name)), '章綱檔名格式不符（canonical chapter-{NNN}.md）');
        continue;
      }
      const bad = [match[1], match[2]].filter((part) => part !== undefined && !/^\d{3}$/.test(part));
      if (bad.length) {
        findings.add('N009', 'error', rel(root, path.join(dir, name)), '章綱檔名位數不符（canonical chapter-{NNN}.md）');
      }
    }
  }
}


function checkRecordNames(root, layout, findings) {
  const dir = layout.dir('tracking.records');
  if (!dir || !isDir(dir)) return;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue;
    if (!/^ch-\d{3}\.md$/.test(name)) {
      findings.add('N010', 'error', rel(root, path.join(dir, name)), '逐章記錄檔名不是 ch-{N:03}.md');
    }
  }
}


function checkSymlinks(root, findings) {
  const roots = [];
  for (const names of Object.values(BOOK_DIRS)) {
    for (const name of names) {
      const target = path.join(root, name);
      if (isDir(target)) roots.push(target);
    }
  }
  for (const dir of roots) {
    const { symlinks } = walk(dir);
    for (const link of symlinks) {
      findings.add('N011', 'warning', rel(root, link), '受管目錄內有 symlink（只報告，不改名）');
    }
  }
}


function checkWrongParent(root, findings, strict) {
  const severity = severityOf('N012', strict);
  const rootSettingsDirs = ['characters', '角色', 'factions', 'world', '世界觀', '世界观', 'illustrations', '插画', '插圖'];
  for (const name of rootSettingsDirs) {
    if (isDir(path.join(root, name))) {
      findings.add('N012', severity, name, '設定層目錄出現在書根，應在 settings/ 之下');
    }
  }
  for (const entry of Object.values(SPEC_FILES)) {
    if (entry.dir !== 'settings') continue;
    for (const name of new Set(Object.values(entry.names))) {
      if (isFile(path.join(root, name))) {
        findings.add('N012', severity, name, '設定層檔案出現在書根，應在 settings/ 之下');
      }
    }
  }
}

module.exports = { checkLayoutNames, checkUnknownTopLevel, specFilesIn, checkSpecFileNames, chaptersOf, checkChapters, checkOutlineNames, checkRecordNames, checkSymlinks, checkWrongParent, NOVEL_STUDIO_NAMES };
