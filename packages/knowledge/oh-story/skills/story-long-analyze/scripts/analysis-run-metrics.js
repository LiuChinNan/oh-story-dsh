#!/usr/bin/env node
'use strict';

/**
 * Prose metrics for one analysis run: dialogue and narration balance, sentence
 * length and the Markdown report the prose-stats command prints.
 */

const fs = require("fs");
const path = require("path");
const { isFile, decodeUtf8Strict } = require("./build_chapter_index.js");
const { toPosix } = require("./inspect_existing_assets.js");
const { RunError, normalized, readIndex } = require("./analysis-run-state.js");
const { parseChapterWindow, relPosix, requireRoot } = require("./analysis-run-plan.js");

const CHAPTER_HEADING_RE = /^(?:#{1,6}\s+)?(?:正文(?:卷)?\s+)?(?:第\s*[0-9一二三四五六七八九十百千万零〇两]+\s*[章回节卷部集]|序章|楔子|引子|番外|后记|Chapter\s*\d+|\d+[.．、]\s*)/i;
const AUTHOR_NOTE_START_RE = /^(?:【\s*(?:作者有话说|作者说|PS|非水文|排雷|求票|求收藏|求书架)|作者有话说\s*[：:]?|作者说\s*[：:]|PS\s*[：:])/i;
const DIALOGUE_SPAN_RE = /“[^”\n]+”|「[^」\n]+」|『[^』\n]+』|"[^"\n]+"/g;
const PURE_DIALOGUE_RE = /^(?:“[^”\n]+”|「[^」\n]+」|『[^』\n]+』|"[^"\n]+")$/;
const DIVIDER_LINE_RE = /^[—\-─━_=*~·…\s]{4,}$/;


function calcMedian(nums) {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : round1((sorted[mid - 1] + sorted[mid]) / 2);
}


function cleanSampleLines(rawLines) {
  const out = [];
  let inFence = false;
  for (const raw of rawLines) {
    const t = raw.trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && (/^<!--[\s\S]*-->$/.test(t) || /^#{1,6}\s+/.test(t) || /^(?:source_locator|基调|示范点|出处)\s*[：:]/.test(t))) {
      continue;
    }
    out.push(raw);
  }
  return out;
}


function computeProseMetrics(paragraphs, authorNoteLines = 0) {
  const paraLens = paragraphs.map((p) => p.replace(/\s+/g, "").length).filter((n) => n > 0);
  const paraCount = paraLens.length;
  const charCount = paraLens.reduce((sum, n) => sum + n, 0);
  let le30 = 0;
  let le50 = 0;
  let gt80 = 0;
  let singleSentence = 0;
  let dialogueChars = 0;
  let exclaimCount = 0;
  let questionCount = 0;
  let emDashCount = 0;
  let ellipsisCount = 0;
  let firstDialoguePos = null;
  let cumulativeChars = 0;
  let firstPersonCount = 0;
  let thirdPersonCount = 0;

  for (const para of paragraphs) {
    const compact = para.replace(/\s+/g, "");
    const len = compact.length;
    if (!len) continue;
    if (len <= 30) le30 += 1;
    if (len <= 50) le50 += 1;
    if (len > 80) gt80 += 1;
    if (countSentencesInParagraph(para) <= 1) singleSentence += 1;

    DIALOGUE_SPAN_RE.lastIndex = 0;
    let m;
    while ((m = DIALOGUE_SPAN_RE.exec(compact)) !== null) {
      const inner = m[0].slice(1, -1).trim();
      const isQuotedOnomatopoeia =
        inner.length > 0 &&
        inner.length <= 2 &&
        /^[滴啪砰咚咔哒哐哗吱嘎叮咚叮当噗咕咕哝嗡嘭嚓轰嚓嗒吱呀咯噔哐当哗啦叮铃嗡嗡咕咚咚咚啪嗒咔嚓咔哒]+$/.test(inner);
      if (firstDialoguePos === null && inner.length > 0 && !isQuotedOnomatopoeia) {
        firstDialoguePos = cumulativeChars + m.index + 1;
      }
      dialogueChars += m[0].length;
    }

    const nonDialogue = compact.replace(DIALOGUE_SPAN_RE, "");
    const fpMatches = nonDialogue.match(/我/g);
    const tpMatches = nonDialogue.match(/[他她]/g);
    if (fpMatches) firstPersonCount += fpMatches.length;
    if (tpMatches) thirdPersonCount += tpMatches.length;

    const ex = compact.match(/[！!]/g);
    const qu = compact.match(/[？?]/g);
    if (ex) exclaimCount += ex.length;
    if (qu) questionCount += qu.length;
    if (!DIVIDER_LINE_RE.test(para)) {
      const dashes = compact.match(/——/g);
      if (dashes) emDashCount += dashes.length;
    }
    const ell = compact.match(/……|\.{3,}/g);
    if (ell) ellipsisCount += ell.length;

    cumulativeChars += len;
  }

  const per1k = charCount > 0 ? 1000 / charCount : 0;
  const per10k = charCount > 0 ? 10000 / charCount : 0;
  const pronounTotal = firstPersonCount + thirdPersonCount;
  const firstPersonRatioPct = pronounTotal > 0 ? round1((firstPersonCount / pronounTotal) * 100) : 0;
  const povGuess = firstPersonCount >= 3 && firstPersonCount > thirdPersonCount ? "第一人称" : "第三人称";

  return {
    char_count: charCount,
    para_count: paraCount,
    para_median_chars: calcMedian(paraLens),
    para_le_30_pct: paraCount ? round1((le30 / paraCount) * 100) : 0,
    para_le_50_pct: paraCount ? round1((le50 / paraCount) * 100) : 0,
    para_gt_80_pct: paraCount ? round1((gt80 / paraCount) * 100) : 0,
    single_sentence_para_pct: paraCount ? round1((singleSentence / paraCount) * 100) : 0,
    dialogue_ratio_pct: charCount ? round1((dialogueChars / charCount) * 100) : 0,
    exclaim_per_1k: round1(exclaimCount * per1k),
    question_per_1k: round1(questionCount * per1k),
    exclaim_question_per_1k: round1((exclaimCount + questionCount) * per1k),
    em_dash_per_10k: round1(emDashCount * per10k),
    ellipsis_per_1k: round1(ellipsisCount * per1k),
    first_para_chars: paraLens[0] || 0,
    first_dialogue_pos: firstDialoguePos,
    pov_guess: povGuess,
    first_person_ratio_pct: firstPersonRatioPct,
    has_author_note: authorNoteLines > 0,
    author_note_lines: authorNoteLines,
  };
}


function countSentencesInParagraph(para) {
  const trimmed = para.trim();
  if (!trimmed) return 0;
  const probe = PURE_DIALOGUE_RE.test(trimmed)
    ? trimmed.slice(1, -1)
    : trimmed.replace(DIALOGUE_SPAN_RE, "X");
  const matches = probe.match(/[。！？!?]+/g);
  return matches ? matches.length : 1;
}


function extractBodyParagraphs(rawLines, options = {}) {
  const expanded = [];
  for (const line of rawLines) {
    const parts = String(line || "").replace(/<br\s*\/?>/gi, "\n").split("\n");
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed) expanded.push(trimmed);
    }
  }
  let lines = expanded;
  if (options.stripTitle && lines.length && (CHAPTER_HEADING_RE.test(lines[0]) || (options.title && lines[0].includes(options.title)))) {
    lines = lines.slice(1);
  }
  let authorNoteLines = 0;
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (AUTHOR_NOTE_START_RE.test(line)) {
      if (i >= Math.floor(lines.length * 0.7)) {
        authorNoteLines += lines.length - i;
        break;
      }
      authorNoteLines += 1;
      continue;
    }
    kept.push(line);
  }
  return { paragraphs: kept, authorNoteLines };
}


function formatProseStatsMarkdown(payload) {
  const agg = payload.aggregate;
  const chChars = payload.chapters.length
    ? payload.chapters.map((c) => `Ch${c.chapter}: ${c.char_count}`).join(" / ")
    : `${agg.char_count} 字（样本文件）`;
  const lines = [
    "| 指标 | 实测值 |",
    "|---|---|",
    `| 篇幅字数 | ${chChars} |`,
    `| 段长中位数 | ${agg.para_median_chars} 字 |`,
    `| ≤30 字 / ≤50 字 / >80 字段占比 | ${agg.para_le_30_pct}% / ${agg.para_le_50_pct}% / ${agg.para_gt_80_pct}% |`,
    `| 单句成段率 / 对话占比 | ${agg.single_sentence_para_pct}% / ${agg.dialogue_ratio_pct}% |`,
    `| 人称估计 / ！+？（/千字） | ${agg.pov_guess}（第一人称代词占比 ${agg.first_person_ratio_pct}%） / ${agg.exclaim_question_per_1k}（！${agg.exclaim_per_1k} + ？${agg.question_per_1k}） |`,
    `| 破折号（/万字） / 省略号（/千字） | ${agg.em_dash_per_10k} / ${agg.ellipsis_per_1k} |`,
    `| 首段字数 / 首句对话字位 | ${agg.first_para_chars} 字 / ${agg.first_dialogue_pos === null ? "无对话" : `第 ${agg.first_dialogue_pos} 字`} |`,
  ];
  if (payload.author_note_warnings && payload.author_note_warnings.length) {
    lines.push("", `> 提示：已自动剥离作者有话说段落（${payload.author_note_warnings.join("；")}）`);
  }
  return lines.join("\n") + "\n";
}


function proseStatsCommand(args) {
  if (args.file) {
    const baseRoot = args.root ? requireRoot(args.root) : null;
    const targetPath = path.isAbsolute(args.file)
      ? args.file
      : baseRoot
        ? path.join(baseRoot, args.file)
        : path.resolve(args.file);
    if (!isFile(targetPath)) {
      throw new RunError("file_not_found", String(targetPath));
    }
    const rawText = normalized(decodeUtf8Strict(fs.readFileSync(targetPath)));
    const cleaned = cleanSampleLines(rawText.split("\n"));
    const { paragraphs, authorNoteLines } = extractBodyParagraphs(cleaned, { stripTitle: false });
    const metrics = computeProseMetrics(paragraphs, authorNoteLines);
    const warnings = authorNoteLines ? [`${path.basename(targetPath)} 含 ${authorNoteLines} 行作者有话说`] : [];
    const payload = {
      ok: true,
      mode: "file",
      file: baseRoot ? relPosix(baseRoot, targetPath) : toPosix(targetPath),
      chapters: [],
      aggregate: metrics,
      author_note_warnings: warnings,
    };
    payload.markdown_table = formatProseStatsMarkdown(payload);
    return payload;
  }

  const root = requireRoot(args.root);
  const indexRows = readIndex(root, args.index);
  const window = parseChapterWindow(args.chapters || "1-3");
  const selected = indexRows.filter((row) => row.chapter >= window[0] && row.chapter <= window[1]);
  if (!selected.length) {
    throw new RunError("range_not_in_index", `${window[0]}-${window[1]}`);
  }

  const fileLinesCache = new Map();
  const loadLines = (locator) => {
    const filePart = String(locator || "").split(/:L\d+-L\d+$/)[0] || "原文/原文.txt";
    const fullPath = path.isAbsolute(filePart) ? filePart : path.join(root, filePart);
    if (!fileLinesCache.has(fullPath)) {
      if (!isFile(fullPath)) {
        throw new RunError("source_file_not_found", String(fullPath));
      }
      const text = normalized(decodeUtf8Strict(fs.readFileSync(fullPath)));
      fileLinesCache.set(fullPath, text.split("\n"));
    }
    return fileLinesCache.get(fullPath);
  };

  const chapters = [];
  const pooledParagraphs = [];
  let totalAuthorNoteLines = 0;
  const authorNoteWarnings = [];

  for (const row of selected) {
    const allLines = loadLines(row.source_locator);
    const slice = allLines.slice(Math.max(0, row.start_line - 1), row.end_line);
    const { paragraphs, authorNoteLines } = extractBodyParagraphs(slice, {
      stripTitle: true,
      title: row.title || "",
    });
    const metrics = computeProseMetrics(paragraphs, authorNoteLines);
    chapters.push({
      chapter: row.chapter,
      title: row.title || "",
      source_locator: row.source_locator,
      ...metrics,
    });
    pooledParagraphs.push(...paragraphs);
    totalAuthorNoteLines += authorNoteLines;
    if (authorNoteLines > 0) {
      authorNoteWarnings.push(`第${row.chapter}章含 ${authorNoteLines} 行作者有话说`);
    }
  }

  const aggregate = computeProseMetrics(pooledParagraphs, totalAuthorNoteLines);
  if (chapters.length) {
    aggregate.first_para_chars = chapters[0].first_para_chars;
    aggregate.first_dialogue_pos = chapters[0].first_dialogue_pos;
  }
  const payload = {
    ok: true,
    mode: "chapters",
    root: String(root),
    chapter_window: [selected[0].chapter, selected[selected.length - 1].chapter],
    chapters,
    aggregate,
    author_note_warnings: authorNoteWarnings,
  };
  payload.markdown_table = formatProseStatsMarkdown(payload);
  return payload;
}


function round1(value) {
  return Math.round(value * 10) / 10;
}

module.exports = { calcMedian, cleanSampleLines, computeProseMetrics, countSentencesInParagraph, extractBodyParagraphs, formatProseStatsMarkdown, proseStatsCommand, round1 };
