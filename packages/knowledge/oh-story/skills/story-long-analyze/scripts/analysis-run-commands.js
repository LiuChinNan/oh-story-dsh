#!/usr/bin/env node
'use strict';

/**
 * Analysis commands: commit a batch from cache, repair, split, stage and mark
 * outputs, and digest the run.
 */

const fs = require("fs");
const path = require("path");
const { isFile, existsPath, atomicWrite, decodeUtf8Strict } = require("./build_chapter_index.js");
const { inspect, listMdFiles, resolveReal, toPosix } = require("./inspect_existing_assets.js");
const { RunError, loadState, normalized, rangeMd5, readIndex, writeState } = require("./analysis-run-state.js");
const { BATCH_ID_RE, POINT_HEADER_RE, POINT_TAG_RE, OBS_START, OBS_END, escapeRegExp, parseBatchId, parseCache, parseModelOutput, renderCache, renderSummary } = require("./analysis-run-parse.js");
const { MAX_CHAPTERS, MAX_CHARS, cacheComplete, cachePath, charsByChapter, completedBatch, isDir, listBatchCaches, parseChapterWindow, relPosix, requireRoot, summaryPath } = require("./analysis-run-plan.js");

const SUMMARY_FIELDS = [
  "概要", "关键事件", "因果", "局面结果", "涉及", "信息变化", "状态变化",
  "三维节奏", "章尾钩子", "证据",
];


function commitCommand(args) {
  const root = requireRoot(args.root);
  const [inputKind, start, end] = parseBatchId(args.batchId);
  if (end - start + 1 > MAX_CHAPTERS) {
    throw new RunError("batch_too_large", `${args.batchId} exceeds ${MAX_CHAPTERS} chapters`);
  }
  const text = decodeUtf8Strict(fs.readFileSync(args.input));
  const indexCandidate = args.index || path.join(root, "chapter_index.csv");
  const indexRows = inputKind === "raw-original" || isFile(indexCandidate) ? readIndex(root, args.index) : null;
  const records = parseModelOutput(text, start, end, inputKind, charsByChapter(indexRows));
  if (inputKind === "raw-original" && end > start) {
    const totalChars = indexRows
      .filter((row) => row.chapter >= start && row.chapter <= end)
      .reduce((acc, row) => acc + row.char_count, 0);
    if (totalChars > MAX_CHARS) {
      throw new RunError("batch_too_large", `${args.batchId} exceeds ${MAX_CHARS} characters`);
    }
  }
  const currentHash = inputKind === "raw-original" ? rangeMd5(indexRows, start, end) : "existing-results";
  if (inputKind === "raw-original" && !args.rangeMd5) {
    throw new RunError("range_hash_required", "pass the value printed by plan");
  }
  if (args.rangeMd5 && args.rangeMd5 !== currentHash) {
    throw new RunError("range_hash_mismatch", args.batchId);
  }
  const targetCache = cachePath(root, args.batchId);
  const data = renderCache(args.batchId, start, end, inputKind, currentHash, args.sourceFiles, text);
  if (!isFile(targetCache) || !fs.readFileSync(targetCache).equals(data)) {
    if (isFile(targetCache)) {
      const oldData = fs.readFileSync(targetCache);
      const stem = path.basename(targetCache, path.extname(targetCache));
      const history = path.join(root, "_analysis_cache", "legacy", `${stem}.${md5(oldData).slice(0, 12)}.md`);
      if (!existsPath(history)) {
        atomicWrite(history, oldData);
      }
    }
    atomicWrite(targetCache, data);
  }
  if (process.env.STORY_ANALYZE_FAIL_AFTER_CACHE === "1") {
    throw new Error("injected_failure_after_cache");
  }
  const metadata = parseCache(targetCache);
  const result = commitFromCache(root, metadata, targetCache, indexRows);
  return {
    ...result,
    ok: true,
    cache: relPosix(root, targetCache),
    validated_chapters: Object.keys(records).map((k) => parseInt(k, 10)).sort((a, b) => a - b),
  };
}


function commitFromCache(root, metadata, cacheFile, indexRows) {
  const batchId = metadata.batch_id;
  const [inputKind, idStart, idEnd] = parseBatchId(batchId);
  const start = metadata.start;
  const end = metadata.end;
  if (start !== idStart || end !== idEnd || inputKind !== metadata.input_kind) {
    throw new RunError("cache_invalid", "batch metadata mismatch");
  }
  let currentHash;
  if (inputKind === "raw-original") {
    if (!indexRows) {
      throw new RunError("chapter_index_required", batchId);
    }
    currentHash = rangeMd5(indexRows, start, end);
    if (metadata.range_md5 !== currentHash) {
      throw new RunError("range_hash_mismatch", batchId);
    }
  } else {
    currentHash = metadata.range_md5;
  }
  const records = parseModelOutput(metadata.model_output, start, end, inputKind, charsByChapter(indexRows));
  const hashes = {};
  for (const row of indexRows || []) hashes[row.chapter] = row.chapter_md5;
  const created = [];
  const kept = [];
  const recordChapters = Object.keys(records).map((k) => parseInt(k, 10)).sort((a, b) => a - b);
  for (const chapter of recordChapters) {
    const fields = records[chapter];
    const targetPath = summaryPath(root, chapter);
    if (existsPath(targetPath)) {
      kept.push(chapter);
      continue;
    }
    const chapterHash = hashes[chapter] || "0".repeat(64);
    atomicWrite(targetPath, renderSummary(chapter, fields, inputKind, chapterHash, batchId));
    created.push(relPosix(root, targetPath));
    const failureAfter = process.env.STORY_ANALYZE_FAIL_AFTER_SUMMARIES;
    if (failureAfter && created.length >= parseInt(failureAfter, 10)) {
      throw new Error(`injected_failure_after_${failureAfter}_summaries`);
    }
  }
  const missing = [];
  for (let ch = start; ch <= end; ch += 1) {
    if (!isFile(summaryPath(root, ch))) missing.push(ch);
  }
  if (missing.length) {
    throw new RunError("summary_projection_missing", missing.join(","));
  }
  const [state] = loadState(path.join(root, "_progress.md"));
  state.batches[batchId] = {
    batch_id: batchId,
    start,
    end,
    input_kind: inputKind,
    range_md5: currentHash,
    status: "completed",
    parent: "",
    cache: relPosix(root, cacheFile),
  };
  const changed = writeState(path.join(root, "_progress.md"), state);
  return {
    batch_id: batchId,
    created_summaries: created,
    kept_existing_summary_chapters: kept,
    progress_updated: changed,
  };
}


function digestCaches(root) {
  const [state] = loadState(path.join(root, "_progress.md"));
  const chosen = new Map();
  for (const row of Object.values(state.batches)) {
    if (row.status !== "completed" && row.status !== "success") continue;
    const p = row.cache ? path.join(root, row.cache) : cachePath(root, row.batch_id);
    if (cacheComplete(p)) {
      chosen.set(row.batch_id, [row.start, row.end, row.batch_id, p]);
    }
  }
  if (!chosen.size) {
    for (const p of listBatchCaches(root)) {
      const stem = path.basename(p, path.extname(p));
      const batchId = stem.slice("批次-".length);
      try {
        const [, start, end] = parseBatchId(batchId);
        if (cacheComplete(p)) {
          chosen.set(stem, [start, end, batchId, p]);
        }
      } catch {
        continue;
      }
    }
  }
  return Array.from(chosen.values()).sort((a, b) => {
    if (a[0] !== b[0]) return a[0] - b[0];
    if (a[1] !== b[1]) return a[1] - b[1];
    if (a[2] !== b[2]) return a[2] < b[2] ? -1 : 1;
    return a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0;
  });
}


function digestCommand(args) {
  const root = requireRoot(args.root);
  const window = parseChapterWindow(args.chapters);
  const parts = [];
  if (args.part === "observations") {
    for (const [start, end, batchId, p] of digestCaches(root)) {
      if (window && (end < window[0] || start > window[1])) continue;
      const model = parseCache(p).model_output;
      if (!model.includes(OBS_START) || !model.includes(OBS_END)) continue;
      let body = model.split(OBS_START)[1].split(OBS_END)[0].trim();
      body = body.replace(/^##\s*跨章观察\s*\n/gm, "").trim();
      parts.push(`## ${batchId}（第${start}-${end}章）\n\n${body}`);
    }
  } else {
    const fields = (args.fields || "").split(",").map((item) => item.trim()).filter(Boolean);
    const unknown = fields.filter((item) => !SUMMARY_FIELDS.includes(item));
    if (unknown.length) {
      throw new RunError("unknown_summary_field", unknown.join(","));
    }
    if (!fields.length && args.points === "none") {
      throw new RunError("digest_empty_request", "pass --fields and/or --points");
    }
    const chapterDir = decon(root).dir("chapters");
    const chapterFiles = new Map();
    if (isDir(chapterDir)) {
      for (const name of fs.readdirSync(chapterDir).sort()) {
        const match = /^第(\d+)章_摘要\.md$/.exec(name);
        if (!match) continue;
        const chapter = parseInt(match[1], 10);
        const filePath = path.join(chapterDir, name);
        if (!chapterFiles.has(chapter) || name === `第${chapter}章_摘要.md`) {
          chapterFiles.set(chapter, { chapter, filePath });
        }
      }
    }
    const chapters = Array.from(chapterFiles.values()).sort((a, b) => a.chapter - b.chapter);
    for (const { chapter, filePath } of chapters) {
      if (window && (chapter < window[0] || chapter > window[1])) continue;
      const text = normalized(decodeUtf8Strict(fs.readFileSync(filePath)));
      const lines = [`### 第${chapter}章`];
      for (const name of fields) {
        lines.push(`- ${name}：${summaryField(text, name) || "未提供"}`);
      }
      if (args.points !== "none") {
        lines.push(...summaryPoints(text, args.points));
      }
      parts.push(lines.join("\n"));
    }
  }
  if (!parts.length) {
    throw new RunError("digest_nothing_found", "no committed batch caches or summaries in range");
  }
  return { ok: true, text: parts.join("\n\n") + "\n" };
}


function fileSize(filePath) {
  try {
    const st = fs.statSync(filePath);
    return st.isFile() ? st.size : 0;
  } catch {
    return 0;
  }
}


function markStageCommand(args) {
  const root = requireRoot(args.root);
  if (args.prepare) {
    if (args.stage !== "stage5") {
      throw new RunError("prepare_stage_unsupported", args.stage);
    }
    const reportPath = decon(root).path("report");
    const backupPath = path.join(decon(root).dir("cache"), "legacy", "report.md");
    let created = false;
    let selectedBackup = backupPath;
    if (isFile(reportPath)) {
      const reportData = fs.readFileSync(reportPath);
      if (existsPath(backupPath) && !fs.readFileSync(backupPath).equals(reportData)) {
        selectedBackup = path.join(path.dirname(backupPath), `report.${md5(reportData).slice(0, 12)}.md`);
      }
      if (!existsPath(selectedBackup)) {
        atomicWrite(selectedBackup, reportData);
        created = true;
      }
    }
    return {
      ok: true,
      stage: args.stage,
      prepared: true,
      legacy_report_backup: isFile(selectedBackup) ? relPosix(root, selectedBackup) : null,
      backup_created: created,
      progress_updated: false,
    };
  }

  const requiredOutputs = args.status === "completed" ? stageRequiredOutputs(root, args.stage) : [];
  const missingRequired = requiredOutputs.filter((name) => fileSize(path.join(root, name)) === 0);
  if (missingRequired.length) {
    throw new RunError("stage_output_missing", missingRequired.join(","));
  }
  let relativeOutput = "";
  if (args.output) {
    const outPath = path.isAbsolute(args.output) ? args.output : path.join(root, args.output);
    if (args.status === "completed" && fileSize(outPath) === 0) {
      throw new RunError("stage_output_missing", String(outPath));
    }
    const resolvedOut = resolveReal(outPath);
    const rel = path.relative(root, resolvedOut);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new RunError("stage_output_outside_root", String(outPath));
    }
    relativeOutput = toPosix(rel);
  } else if (requiredOutputs.length) {
    relativeOutput = requiredOutputs.join(";");
  }
  const [state] = loadState(path.join(root, "_progress.md"));
  state.stages[args.stage] = { status: args.status, output: relativeOutput };
  const changed = writeState(path.join(root, "_progress.md"), state);
  const result = { ok: true, stage: args.stage, status: args.status, progress_updated: changed };
  if (
    args.stage === "stage1" &&
    args.status === "completed" &&
    isFile(path.join(root, "chapter_index.csv")) &&
    fileSize(path.join(root, "_style-sample.txt")) === 0
  ) {
    result.missing_recommended_outputs = ["_style-sample.txt"];
    result.warnings = [
      "_style-sample.txt 缺失或为空：原文可用时请在 Stage 1 摘录 2–3 段 200–300 字连续原文语感切片落盘",
    ];
  }
  return result;
}


function repairCommand(args) {
  const root = requireRoot(args.root);
  const indexCandidate = args.index || path.join(root, "chapter_index.csv");
  const indexRows = isFile(indexCandidate) ? readIndex(root, args.index) : null;
  const paths = args.batchId ? [cachePath(root, args.batchId)] : listBatchCaches(root);
  const [state] = loadState(path.join(root, "_progress.md"));
  const repaired = [];
  const skipped = [];
  const errors = [];
  for (const filePath of paths) {
    const stem = path.basename(filePath, path.extname(filePath));
    const batchId = stem.startsWith("批次-") ? stem.slice("批次-".length) : "";
    if (BATCH_ID_RE.test(batchId)) {
      const [, start, end] = parseBatchId(batchId);
      const covered = new Set();
      for (const other of Object.values(state.batches)) {
        if (other.batch_id !== batchId && completedBatch(root, other, indexRows)) {
          for (let ch = other.start; ch <= other.end; ch += 1) covered.add(ch);
        }
      }
      let allCovered = true;
      for (let ch = start; ch <= end; ch += 1) {
        if (!covered.has(ch)) {
          allCovered = false;
          break;
        }
      }
      if ((state.batches[batchId] && state.batches[batchId].status === "superseded") || allCovered) {
        skipped.push({ cache: relPosix(root, filePath), reason: "superseded" });
        continue;
      }
    }
    try {
      const metadata = parseCache(filePath);
      repaired.push(commitFromCache(root, metadata, filePath, indexRows));
    } catch (err) {
      errors.push({
        cache: toPosix(filePath),
        error: err instanceof RunError ? err.code : String(err.message || err),
        detail: String(err.message || err),
      });
    }
  }
  return { ok: errors.length === 0, repaired, skipped, errors };
}


function splitCommand(args) {
  const root = requireRoot(args.root);
  const [inputKind, start, end] = parseBatchId(args.batchId);
  if (start >= end) {
    throw new RunError("batch_not_splittable", args.batchId);
  }
  const indexRows = inputKind === "raw-original" ? readIndex(root, args.index) : null;
  let splitAt = args.at;
  if (splitAt === null || splitAt === undefined) {
    if (indexRows) {
      const counts = {};
      for (const row of indexRows) counts[row.chapter] = row.char_count;
      let total = 0;
      for (let ch = start; ch <= end; ch += 1) total += counts[ch];
      let running = 0;
      splitAt = start;
      for (let ch = start; ch < end; ch += 1) {
        running += counts[ch];
        splitAt = ch;
        if (running >= total / 2) break;
      }
    } else {
      splitAt = Math.floor((start + end) / 2);
    }
  }
  if (splitAt < start || splitAt >= end) {
    throw new RunError("invalid_split_point", String(splitAt));
  }
  const [state] = loadState(path.join(root, "_progress.md"));
  const parentHash = indexRows ? rangeMd5(indexRows, start, end) : "existing-results";
  state.batches[args.batchId] = {
    batch_id: args.batchId,
    start,
    end,
    input_kind: inputKind,
    range_md5: parentHash,
    status: "superseded",
    parent: "",
    cache: "",
  };
  const prefix = inputKind === "raw-original" ? "RAW" : "REUSE";
  const children = [];
  for (const [childStart, childEnd] of [[start, splitAt], [splitAt + 1, end]]) {
    const childId = `${prefix}-${childStart}-${childEnd}`;
    const childHash = indexRows ? rangeMd5(indexRows, childStart, childEnd) : "existing-results";
    const existing = state.batches[childId];
    if (!existing || (existing.status !== "completed" && existing.status !== "success")) {
      state.batches[childId] = {
        batch_id: childId,
        start: childStart,
        end: childEnd,
        input_kind: inputKind,
        range_md5: childHash,
        status: "planned",
        parent: args.batchId,
        cache: "",
      };
    }
    children.push(childId);
  }
  writeState(path.join(root, "_progress.md"), state);
  return { ok: true, parent: args.batchId, status: "superseded", children };
}


function stageRequiredOutputs(root, stage) {
  if (stage === "stage1") {
    const expected = inspect(root, null).expected_chapters || 3;
    const required = [];
    for (let ch = 1; ch <= Math.min(3, expected); ch += 1) {
      required.push(`chapters/第${ch}章_深度拆解.md`);
    }
    required.push("preview.md");
    if (existsPath(path.join(root, "_style-sample.txt"))) {
      required.push("_style-sample.txt");
    }
    return required;
  }
  if (stage === "stage2") {
    const expected = inspect(root, null).expected_chapters;
    if (!expected) {
      throw new RunError("expected_chapters_unknown", "Stage 2 completion requires a known chapter count");
    }
    const required = [];
    for (let ch = 1; ch <= expected; ch += 1) {
      required.push(`chapters/第${ch}章_摘要.md`);
    }
    return required;
  }
  if (stage === "stage3") {
    return ["plot/情绪模块.md", "plot/节奏.md"];
  }
  if (stage === "stage4") {
    const characterFiles = listMdFiles(decon(root).dir("characters"), false).filter(
      (p) => path.basename(p) !== "角色关系.md" && fileSize(p) > 0
    );
    const settingFiles = listMdFiles(decon(root).dir("settings"), true).filter((p) => fileSize(p) > 0);
    const missing = [];
    if (!characterFiles.length) missing.push("characters/*.md");
    if (!settingFiles.length) missing.push("settings/**/*.md");
    if (missing.length) {
      throw new RunError("stage_output_missing", missing.join(","));
    }
    return [relPosix(root, characterFiles[0]), relPosix(root, settingFiles[0])];
  }
  if (stage === "stage5") {
    return ["report.md"];
  }
  if (stage === "stage6") {
    return ["style.md"];
  }
  throw new RunError("stage_unknown", stage);
}


function summaryField(text, name) {
  if (name === "关键事件") {
    const match = /^\*\*关键事件\*\*\s*[：:]\s*\n([\s\S]*?)(?=^\*\*|(?![\s\S]))/m.exec(text);
    if (!match) return "";
    return match[1].split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
  }
  const re = new RegExp(`^\\*\\*${escapeRegExp(name)}\\*\\*\\s*[：:]\\s*(\\S.*)$`, "m");
  const match = re.exec(text);
  return match ? match[1].trim() : "";
}


function summaryPoints(text, mode) {
  const lines = text.split("\n");
  const points = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const header = POINT_HEADER_RE.exec(line.trim());
    if (!header) continue;
    const segments = header[3].split(/[|｜]/).map((item) => item.trim());
    let tone = "";
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j += 1) {
      const follow = lines[j].trim();
      const tag = POINT_TAG_RE.exec(follow);
      if (tag) {
        tone = tag[2];
        break;
      }
      if (POINT_HEADER_RE.test(follow)) {
        break;
      }
    }
    const pointType = segments[0].startsWith("类型") ? segments[0].slice(2).replace(/^[ ：:]+/, "") : segments[0];
    if (mode === "brief") {
      points.push(`P${header[1]} ${header[2].trim()}｜${pointType}｜${tone || "—"}`);
    } else {
      points.push(`${line.trim()} ｜基调：${tone || "—"}`);
    }
  }
  return points;
}

module.exports = { commitCommand, commitFromCache, digestCaches, digestCommand, fileSize, markStageCommand, repairCommand, splitCommand, stageRequiredOutputs, summaryField, summaryPoints };
