#!/usr/bin/env node
'use strict';

/**
 * migrate-layout.js — one-shot rename of a book folder onto the English layout.
 *
 * Contract: ../references/artifact-layout.md
 *
 *   node migrate-layout.js --project <bookDir>                 # dry run: print the plan
 *   node migrate-layout.js --project <bookDir> --apply         # perform the renames
 *   node migrate-layout.js --project <bookDir> --spec-language zh-TW
 *
 * Only renames files and folders. Never edits file content, never deletes anything.
 * Symlinked layers are reported and skipped: migrate the physical target instead.
 * Conflicts (target already exists) are reported and skipped; exit code 1.
 */

const fs = require('node:fs');
const path = require('node:path');

const layout = require('./layout.js');

function rel(root, target) {
  return path.relative(root, target).split(path.sep).join('/');
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isSymlink(target) {
  try {
    return fs.lstatSync(target).isSymbolicLink();
  } catch {
    return false;
  }
}

function firstExisting(parent, names) {
  for (const name of names) {
    const candidate = path.join(parent, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function currentPath(source, executed) {
  // Executed steps all start from the original tree, so the most specific prefix must win:
  // a child rename ("設定/角色" -> "settings/characters") has to be applied before
  // its parent rename ("設定" -> "settings"), otherwise the child prefix stops matching.
  const steps = [...executed].sort((a, b) => b.from.length - a.from.length);
  let result = source;
  for (const step of steps) {
    if (result === step.from) {
      result = step.to;
      continue;
    }
    if (result.startsWith(step.from + path.sep)) {
      result = step.to + result.slice(step.from.length);
    }
  }
  return result;
}

function collect(root, config) {
  const entries = [];
  const executed = [];
  const conflicts = [];
  const warnings = [];
  const claimed = new Set();

  const add = (from, to, kind) => {
    if (from === to) return;
    if (!fs.existsSync(from)) return;
    if (claimed.has(to) || fs.existsSync(to)) {
      conflicts.push({ kind, from: rel(root, from), to: rel(root, to), reason: 'target-exists' });
      return;
    }
    if (isSymlink(from)) {
      warnings.push({ kind: 'symlink-layer', path: rel(root, from), hint: 'migrate the physical target, then relink' });
      return;
    }
    entries.push({ kind, from, to });
    executed.push({ from, to });
    claimed.add(to);
  };

  const actualDirs = {};
  for (const [key, names] of Object.entries(layout.BOOK_DIRS)) {
    actualDirs[key] = firstExisting(root, names) || path.join(root, names[0]);
  }

  // Phase 1: top-level story folders.
  for (const [key, names] of Object.entries(layout.BOOK_DIRS)) {
    if (names.length < 2) continue;
    const canonical = path.join(root, names[0]);
    for (const legacy of names.slice(1)) {
      const source = path.join(root, legacy);
      if (isDir(source) && !fs.existsSync(canonical)) add(source, canonical, 'dir:' + key);
    }
  }

  const futureDirs = {};
  for (const [key] of Object.entries(layout.BOOK_DIRS)) {
    futureDirs[key] = currentPath(actualDirs[key], executed);
  }

  // Symlinked layers are migrated at their physical target, never through the link:
  // renaming through a link would move files out of the wiki/raw tree.
  const blocked = new Set();
  for (const [key] of Object.entries(layout.BOOK_DIRS)) {
    if (isSymlink(actualDirs[key])) blocked.add(key);
  }

  // Phase 2: second-level folders.
  for (const [key, names] of Object.entries(layout.SUB_DIRS)) {
    const [parentKey, childKey] = key.split('.');
    const parentReal = actualDirs[parentKey];
    if (!parentReal || !fs.existsSync(parentReal)) continue;
    if (blocked.has(parentKey)) continue;
    const target = path.join(futureDirs[parentKey], names[0]);
    if (fs.existsSync(target) || claimed.has(target)) continue;
    for (const legacy of names.slice(1)) {
      const source = path.join(parentReal, legacy);
      if (isDir(source)) {
        add(source, target, 'dir:' + childKey);
        break;
      }
    }
    void childKey;
  }

  // Phase 3: spec files.
  const specParents = {};
  for (const dirKey of ['settings', 'outline', 'tracking']) {
    specParents[dirKey] = {
      real: actualDirs[dirKey],
      future: futureDirs[dirKey],
    };
  }
  for (const [kind, entry] of Object.entries(layout.SPEC_FILES)) {
    const parent = specParents[entry.dir];
    if (!parent || !fs.existsSync(parent.real) || blocked.has(entry.dir)) continue;
    const target = path.join(parent.future, layout.specName(kind, config.spec_file_names));
    if (fs.existsSync(target) || claimed.has(target)) continue;
    for (const name of layout.specNameCandidates(kind)) {
      const source = path.join(parent.real, name);
      if (fs.existsSync(source)) {
        add(source, target, 'spec:' + kind);
        break;
      }
    }
  }

  // Phase 4: numbered outline files.
  const outline = specParents.outline;
  if (outline && isDir(outline.real) && !blocked.has('outline')) {
    const volumeRe = /^(?:volume-(\d{1,2})|卷[綱纲]_第(\d+)卷)\.md$/u;
    const chapterRe = /^(?:chapter-(\d{3})(?:-(\d{3}))?|[細细][綱纲]_第(\d{3})(?:-(\d{3}))?章)\.md$/u;
    for (const name of fs.readdirSync(outline.real)) {
      const volume = volumeRe.exec(name);
      if (volume) {
        const number = Number(volume[1] || volume[2]);
        add(path.join(outline.real, name),
          path.join(outline.future, layout.specName('volume', config.spec_file_names, number)), 'spec:volume');
        continue;
      }
      const chapter = chapterRe.exec(name);
      if (chapter) {
        const first = Number(chapter[1] || chapter[3]);
        const last = Number(chapter[2] || chapter[4] || first);
        const value = (chapter[2] || chapter[4]) ? [first, last] : first;
        add(path.join(outline.real, name),
          path.join(outline.future, layout.specName('chapterOutline', config.spec_file_names, value)), 'spec:chapterOutline');
      }
    }
  }

  // Phase 5: tracking records.
  const tracking = specParents.tracking;
  if (tracking && isDir(tracking.real) && !blocked.has('tracking')) {
    const recordsReal = firstExisting(tracking.real, layout.SUB_DIRS['tracking.records']);
    const recordsFuture = firstExisting(tracking.future, layout.SUB_DIRS['tracking.records'])
      || path.join(tracking.future, layout.SUB_DIRS['tracking.records'][0]);
    if (recordsReal && isDir(recordsReal)) {
      for (const name of fs.readdirSync(recordsReal)) {
        const match = /^(?:ch-(\d{3})|第(\d{3})章)\.md$/u.exec(name);
        if (!match) continue;
        const number = Number(match[1] || match[2]);
        add(path.join(recordsReal, name),
          path.join(recordsFuture, layout.specName('record', config.spec_file_names, number)), 'record');
      }
    }
  }

  // Phase 6: .story/work scratch folders and files.
  const storyReal = actualDirs.story;
  if (isDir(storyReal)) {
    const storyWork = path.join(storyReal, 'work');
    if (isDir(storyWork)) {
      const workRenames = [
        ['修訂原稿', 'revision-backup'], ['修订原稿', 'revision-backup'],
        ['去味原稿', 'deslop-backup'],
        ['排綱', 'outline'], ['排纲', 'outline'],
        ['導入記錄.md', 'import-log.md'], ['导入记录.md', 'import-log.md'],
        ['導入原文.md', 'import-source.md'], ['导入原文.md', 'import-source.md'],
      ];
      for (const [legacy, canonical] of workRenames) {
        const source = path.join(storyWork, legacy);
        const target = path.join(storyWork, canonical);
        if (fs.existsSync(source)) add(source, target, 'work');
      }
      for (const name of fs.readdirSync(storyWork)) {
        const match = /^第(\d+)章$/u.exec(name);
        if (!match) continue;
        add(path.join(storyWork, name), path.join(storyWork, 'ch-' + layout.pad(Number(match[1]), 3)), 'work');
      }
    }
  }

  // Warnings: markdown that still mentions a legacy name.
  const legacyNames = [
    '設定/', '设定/', '大綱/', '大纲/', '正文/', '追蹤/', '追踪/', '對標/', '对标/', '拆文庫/', '拆文库/',
    '題材定位', '题材定位', '全書梗概', '全书梗概', '關係.md', '关系.md', '文風.md', '文风.md',
  ];
  const walk = (dir) => {
    let children = [];
    try {
      children = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const child of children) {
      if (child.name === '.git' || child.name === 'node_modules' || child.isSymbolicLink()) continue;
      const full = path.join(dir, child.name);
      if (child.isDirectory()) {
        walk(full);
      } else if (child.name.endsWith('.md')) {
        let text = '';
        try {
          text = fs.readFileSync(full, 'utf8');
        } catch {
          continue;
        }
        const hits = legacyNames.filter((name) => text.includes(name));
        if (hits.length) warnings.push({ file: rel(root, full), tokens: hits });
      }
    }
  };
  walk(root);

  return { entries, conflicts, warnings };
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const project = flag('--project');
  if (!project) {
    process.stderr.write('usage: node migrate-layout.js --project <bookDir> [--apply] [--spec-language zh-TW]\n');
    process.exit(2);
  }
  const root = path.resolve(project);
  if (!isDir(root)) {
    process.stderr.write('book folder not found: ' + root + '\n');
    process.exit(2);
  }
  const config = layout.resolveBookLayout(root).config;
  const language = flag('--spec-language');
  if (language && !layout.SPEC_LANGUAGES.includes(language)) {
    process.stderr.write('spec_language must be one of: ' + layout.SPEC_LANGUAGES.join(', ') + '\n');
    process.exit(2);
  }
  if (language) config.spec_language = language;
  const plan = collect(root, config);
  const apply = args.includes('--apply');

  if (apply) {
    const executed = [];
    for (const entry of plan.entries) {
      const source = currentPath(entry.from, executed);
      if (!fs.existsSync(source)) continue;
      fs.mkdirSync(path.dirname(entry.to), { recursive: true });
      fs.renameSync(source, entry.to);
      executed.push({ from: entry.from, to: entry.to });
    }
    if (language) {
      const story = path.join(root, '.story');
      fs.mkdirSync(story, { recursive: true });
      const file = path.join(story, 'config.json');
      let existing = {};
      try {
        existing = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        existing = {};
      }
      existing.schema_version = 1;
      existing.layout = 'en';
      existing.spec_language = language;
      if (!existing.spec_file_names) existing.spec_file_names = 'en';
      fs.writeFileSync(file, JSON.stringify(existing, null, 2) + '\n');
    }
  }

  const report = {
    mode: apply ? 'applied' : 'dry-run',
    root,
    spec_language: config.spec_language,
    spec_file_names: config.spec_file_names,
    renames: plan.entries.map((entry) => ({ kind: entry.kind, from: rel(root, entry.from), to: rel(root, entry.to) })),
    conflicts: plan.conflicts,
    warnings: plan.warnings,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  process.exit(plan.conflicts.length ? 1 : 0);
}

if (require.main === module) main(process.argv);

module.exports = { collect };
