#!/usr/bin/env node
'use strict';
/**
 * build_writer_prompt.js — 确定性组装 narrative-writer 的 spawn prompt 骨架。
 *
 * 用法:
 *   node build_writer_prompt.js --project <书目录> --chapter N [--out [<文件>]]
 * `--out` 不带路径时留档到 `<书目录>/.story/work/第NNN章/writer_prompt.md`。
 * stdout 分两区：`===` 分隔线以上为 prompt 正文，以下为核对报告（不进 prompt）。
 * Exit: 0 = 骨架已输出；2 = 必在输入缺失或无效。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  CHAPTER_UNIT_FIELDS,
  UNIT_FIELD_NAMES: UNIT_CARD_FIELDS,
  chapterUnitInVolume,
  isUnitCard,
  parse: parseVolume,
} = require('./outline_view.js');
const { WordcountError, resolveBookDir } = require('./wordcount_core.js');

const layoutCore = require('./layout.js');
const trackingCommit = require('./tracking_commit.js');
const { cleanBulletLines, escapeRegExp, exists, isDir, isFile, pad3, readText, realOrResolve, stripHtmlComments, substantive, trimCap, truncateChars } = require('./writer-prompt-utils.js');
const { authorMemoryDir, benchmarkSearchRoots, bookLayout, extractBenchmarkGuardrails, extractBenchmarkPlotRecall, findBenchmarkStyleFile, findPrimaryBenchmarkDir, findWorkspace, memoryStateKind, ownNames, scoreOverlap, scoreSliceForGenre, premisePath } = require('./writer-prompt-benchmark.js');
const { collectProseSlices, extractGenreProseTechniques, extractProseSlices, sliceGenrePack } = require('./writer-prompt-genre.js');
const { authorDecided, genreLine, learnHeadingForm, queryAuthorMemory } = require('./writer-prompt-memory.js');
const { beatSheetSection, build, matchGenreCards, recentTimelineAnchors } = require('./writer-prompt-assembly.js');





const USAGE = 'Usage: node build_writer_prompt.js --project DIR --chapter N [--out [FILE]] [--allow-gap]\n';

function parseCliArgs(argv) {
  const args = { project: null, chapter: null, out: null, allowGap: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      return { help: true };
    } else if (token === '--allow-gap') {
      args.allowGap = true;
    } else if (token === '--project') {
      if (i + 1 >= argv.length) return { error: '--project requires a value' };
      args.project = argv[++i];
    } else if (token.startsWith('--project=')) {
      args.project = token.slice('--project='.length);
    } else if (token === '--chapter') {
      if (i + 1 >= argv.length) return { error: '--chapter requires an integer' };
      const raw = argv[++i];
      if (!/^-?\d+$/.test(raw)) return { error: `invalid --chapter: ${raw}` };
      args.chapter = Number(raw);
    } else if (token.startsWith('--chapter=')) {
      const raw = token.slice('--chapter='.length);
      if (!/^-?\d+$/.test(raw)) return { error: `invalid --chapter: ${raw}` };
      args.chapter = Number(raw);
    } else if (token === '--out') {
      if (i + 1 < argv.length && !argv[i + 1].startsWith('-')) {
        args.out = argv[++i];
      } else {
        args.out = '';
      }
    } else if (token.startsWith('--out=')) {
      args.out = token.slice('--out='.length);
    } else {
      return { error: `unrecognized argument: ${token}` };
    }
  }
  if (!args.project) return { error: 'missing required --project' };
  if (args.chapter === null) return { error: 'missing required --chapter' };
  return args;
}

function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (args.error) {
    process.stderr.write(`error: ${args.error}\n`);
    return 2;
  }
  if (args.chapter < 1) {
    process.stderr.write('error: --chapter 必须大于 0\n');
    return 2;
  }
  let project = realOrResolve(args.project);
  if (!isDir(project)) {
    process.stderr.write(`项目目录不存在：${project}\n`);
    return 2;
  }
  try {
    project = resolveBookDir(project);
  } catch (err) {
    if (err instanceof WordcountError) {
      process.stderr.write(`${err.message}\n`);
      return 2;
    }
    throw err;
  }

  const report = [];
  const { prompt, errors } = build(project, args.chapter, report, { allowGap: args.allowGap });
  if (prompt === null) {
    process.stderr.write('组装中止，先修数据再重跑（这不是回落手拼的理由）：\n');
    for (const item of errors) {
      process.stderr.write(`  - ${item}\n`);
    }
    return 2;
  }

  const outlineRoot = bookLayout(project).dir('outline');
  const outlineHit = findOutlineFile(outlineRoot, args.chapter);
  const rawOutline = outlineHit ? readText(outlineHit.file) || '' : '';
  const slicedOutline = outlineHit && outlineHit.fromRangeFile ? extractChapterSlice(rawOutline, args.chapter) || '' : rawOutline;
  const title = outlineHit ? extractTitle(slicedOutline, args.chapter) : null;
  if (title) {
    const proseDir = bookLayout(project).dir('chapters');
    const ownChapterRe = new RegExp(`^第0*${args.chapter}章`);
    const clashes = isDir(proseDir)
      ? fs
          .readdirSync(proseDir)
          .filter((n) => n.endsWith(`_${title}.md`) && !ownChapterRe.test(n))
          .sort()
      : [];
    report.push(`标题预检：《${title}》${clashes.length ? `与既有章重名 → ${clashes.join('、')}` : '无重名'}`);
  }

  if (args.out !== null) {
    const out = args.out ? args.out : path.join(chapterWorkDir(project, args.chapter), 'writer_prompt.md');
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, prompt.replace(/\r\n/g, '\n'), 'utf8');
    } catch (err) {
      process.stderr.write(`留档写入失败：${out}（${err.message}）\n`);
      return 2;
    }
    report.push(`留档：${out}`);
  }

  process.stdout.write(prompt);
  process.stdout.write(`\n${'='.repeat(60)}\n`);
  process.stdout.write('以上是 prompt 正文（空槽以外一字不改，照抄）。以下不进 prompt：\n\n');
  for (const item of report) {
    process.stdout.write(`- ${item}\n`);
  }
  const slotCount = prompt.split(SLOT_MARK).length - 1;
  process.stdout.write(`- 待填槽位：${slotCount} 个（搜 ${SLOT_MARK}）\n`);
  process.stdout.write(`- 骨架长度：${Array.from(prompt).length} 字符\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { build, beatSheetSection, genreLine, matchGenreCards, queryAuthorMemory, sliceGenrePack, extractGenreProseTechniques, main, recentTimelineAnchors };
