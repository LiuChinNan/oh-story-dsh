#!/usr/bin/env node
'use strict';

/**
 * Runtime state of one analysis run: the managed block in _progress.md, its
 * index-derived progress, rendering and the atomic write.
 */

const fs = require("fs");
const path = require("path");
const { md5, isFile, atomicWrite, decodeUtf8Strict, parseCsvRows, parseStrictInt } = require("./build_chapter_index.js");
const { resolveReal } = require("./inspect_existing_assets.js");

const STATE_START = "<!-- story-long-analyze:runtime-state:start -->";
const STATE_END = "<!-- story-long-analyze:runtime-state:end -->";
const FINAL_STAGES = ["stage3", "stage4", "stage5", "stage6"];
const LEGACY_FINAL_RE = /^([ \t]*(?:[-*][ \t]*)?最终状态[ \t]*[：:][ \t]*)([A-Za-z0-9_]+)/m;
const BOM_UTF8 = Buffer.from([0xef, 0xbb, 0xbf]);


function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}


function decodeProgress(raw) {
  const bom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
  const text = decodeUtf8Strict(raw);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  return [text, bom, newline];
}


function emptyState() {
  return { batches: {}, stages: {} };
}


function finalStatus(stages) {
  const statuses = FINAL_STAGES.map((stage) => (stages[stage] ? stages[stage].status : undefined));
  if (statuses.every((s) => s === "completed" || s === "completed_with_errors")) {
    return statuses.includes("completed_with_errors") ? "completed_with_errors" : "completed";
  }
  return "pending";
}


function loadState(progressPath) {
  const raw = isFile(progressPath) ? fs.readFileSync(progressPath) : Buffer.alloc(0);
  const [text] = decodeProgress(raw);
  const state = emptyState();
  const startCount = countOccurrences(text, STATE_START);
  const endCount = countOccurrences(text, STATE_END);
  if (startCount !== endCount || startCount > 1) {
    throw new RunError(
      "progress_state_block_invalid",
      `expected zero or one complete managed state block; found start=${startCount} end=${endCount}`
    );
  }
  const startIdx = text.indexOf(STATE_START);
  if (startIdx === -1) {
    return [state, raw];
  }
  const endIdx = text.indexOf(STATE_END, startIdx + STATE_START.length);
  if (endIdx === -1) {
    return [state, raw];
  }
  const block = text.slice(startIdx + STATE_START.length, endIdx);
  let section = null;
  for (const line of block.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed === "### 批次状态") {
      section = "batches";
      continue;
    }
    if (trimmed === "### 阶段状态") {
      section = "stages";
      continue;
    }
    if (!line.trimStart().startsWith("|") || line.replace(/[|\-:]/g, "").trim() === "") {
      continue;
    }
    const cells = tableCells(line);
    if (section === "batches" && cells.length >= 7 && cells[0] !== "批次ID" && cells[0] !== "---") {
      const rangeParts = cells[1].split("-");
      if (rangeParts.length !== 2) continue;
      const start = parseStrictInt(rangeParts[0]);
      const end = parseStrictInt(rangeParts[1]);
      if (start === null || end === null) continue;
      state.batches[cells[0]] = {
        batch_id: cells[0],
        start,
        end,
        input_kind: cells[2],
        range_md5: cells[3],
        status: cells[4],
        parent: cells[5] === "-" ? "" : cells[5],
        cache: cells[6] === "-" ? "" : cells[6],
      };
    } else if (section === "stages" && cells.length >= 3 && cells[0] !== "阶段" && cells[0] !== "---") {
      state.stages[cells[0]] = {
        status: cells[1],
        output: cells[2] === "-" ? "" : cells[2],
      };
    }
  }
  return [state, raw];
}


function normalized(text) {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}


function rangeMd5(rows, start, end) {
  const selected = rows.filter((row) => row.chapter >= start && row.chapter <= end);
  if (selected.length !== end - start + 1) {
    throw new RunError("range_not_in_index", `${start}-${end}`);
  }
  for (let i = 0; i < selected.length; i += 1) {
    if (selected[i].chapter !== start + i) {
      throw new RunError("range_not_in_index", `${start}-${end}`);
    }
  }
  const payload = "range-v1\n" + selected.map((row) => `${row.chapter}:${row.chapter_md5}\n`).join("");
  return md5(Buffer.from(payload, "ascii"));
}


function readIndex(root, indexArg = null) {
  const indexPath = indexArg ? resolveReal(indexArg) : path.join(root, "chapter_index.csv");
  if (!isFile(indexPath)) {
    const metaFallback = !indexArg ? path.join(root, "meta", "chapter_index.csv") : null;
    const hint = metaFallback && isFile(metaFallback)
      ? `在 ${indexPath} 未找到章节索引（检测到 ${metaFallback}，请将 build_chapter_index.js --output 指向 <root>/chapter_index.csv，或传 --index ${metaFallback}）。`
      : `在 ${indexPath} 未找到章节索引，请先运行 build_chapter_index.js --output <root>/chapter_index.csv（或传 --index PATH 指定索引路径）。`;
    throw new RunError("chapter_index_required", String(indexPath), hint);
  }
  const rows = [];
  let parsed;
  try {
    const text = decodeUtf8Strict(fs.readFileSync(indexPath));
    parsed = parseCsvRows(text);
  } catch (err) {
    throw new RunError("chapter_index_unreadable", String(err.message || err));
  }
  const required = ["chapter", "start_line", "end_line", "char_count", "source_locator", "chapter_md5"];
  const fieldSet = new Set(parsed.fieldnames);
  const missing = required.filter((col) => !fieldSet.has(col)).sort();
  if (missing.length) {
    throw new RunError("chapter_index_invalid", `missing columns: ${missing.join(", ")}`);
  }
  for (const raw of parsed.rows) {
    const row = { ...raw };
    const chapter = parseStrictInt(row.chapter);
    const startLine = parseStrictInt(row.start_line);
    const endLine = parseStrictInt(row.end_line);
    const charCount = parseStrictInt(row.char_count);
    if (chapter === null || startLine === null || endLine === null || charCount === null) {
      throw new RunError("chapter_index_invalid", "numeric column invalid");
    }
    row.chapter = chapter;
    row.start_line = startLine;
    row.end_line = endLine;
    row.char_count = charCount;
    if (!/^[0-9a-f]{32}$/.test(String(row.chapter_md5 || ""))) {
      throw new RunError("chapter_index_invalid", "chapter_md5 invalid");
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].chapter !== i + 1) {
      throw new RunError("chapter_index_invalid", "chapter ids must be continuous from 1");
    }
  }
  return rows;
}


function renderState(state, newline, finalLine = true) {
  const lines = [STATE_START, "## 长篇拆文运行状态", ""];
  if (finalLine && Object.keys(state.stages).length) {
    lines.push(`- 最终状态：${finalStatus(state.stages)}`, "");
  }
  lines.push(
    "### 批次状态",
    "| 批次ID | 章节范围 | 输入 | 原文范围hash | 状态 | 父批次 | 缓存 |",
    "|---|---|---|---|---|---|---|"
  );
  const batches = Object.values(state.batches).sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return a.batch_id < b.batch_id ? -1 : a.batch_id > b.batch_id ? 1 : 0;
  });
  for (const row of batches) {
    lines.push(
      `| ${row.batch_id} | ${row.start}-${row.end} | ${row.input_kind} | ${row.range_md5} | ${row.status} | ${row.parent || "-"} | ${row.cache || "-"} |`
    );
  }
  lines.push("", "### 阶段状态", "| 阶段 | 状态 | 产物 |", "|---|---|---|");
  for (const stage of Object.keys(state.stages).sort()) {
    const row = state.stages[stage];
    lines.push(`| ${stage} | ${row.status} | ${row.output || "-"} |`);
  }
  lines.push(STATE_END);
  return lines.join(newline);
}


function tableCells(line) {
  return line.trim().replace(/^\|+|\|+$/g, "").split("|").map((cell) => cell.trim());
}


function writeState(progressPath, state) {
  const raw = isFile(progressPath) ? fs.readFileSync(progressPath) : Buffer.alloc(0);
  let [text, bom, newline] = decodeProgress(raw);
  const existingStart = text.indexOf(STATE_START);
  const existingEnd = existingStart !== -1 ? text.indexOf(STATE_END, existingStart + STATE_START.length) : -1;
  const hasExisting = existingStart !== -1 && existingEnd !== -1;
  let head = hasExisting ? text.slice(0, existingStart) : text;
  const legacy = LEGACY_FINAL_RE.exec(head);
  const status = finalStatus(state.stages);
  if (legacy && status !== "pending" && legacy[2] !== status) {
    const valStart = legacy.index + legacy[1].length;
    const valEnd = valStart + legacy[2].length;
    head = head.slice(0, valStart) + status + head.slice(valEnd);
    text = head + (hasExisting ? text.slice(existingStart) : "");
  }
  const block = renderState(state, newline, !legacy);
  let updated;
  if (hasExisting) {
    const curStart = text.indexOf(STATE_START);
    const curEnd = text.indexOf(STATE_END, curStart + STATE_START.length) + STATE_END.length;
    updated = text.slice(0, curStart) + block + text.slice(curEnd);
  } else {
    if (!text) {
      text = `# 深度拆解进度${newline}- schema_version: 2${newline}`;
    }
    const separator = text.endsWith(newline + newline) ? "" : text.endsWith(newline) ? newline : newline + newline;
    updated = text + separator + block + newline;
  }
  const bodyBuf = Buffer.from(updated, "utf8");
  const data = bom ? Buffer.concat([BOM_UTF8, bodyBuf]) : bodyBuf;
  if (data.equals(raw)) {
    return false;
  }
  atomicWrite(progressPath, data);
  return true;
}

class RunError extends Error {
  constructor(code, detail, authorMessage = null) {
    super(detail);
    this.code = code;
    this.detail = detail;
    this.authorMessage = authorMessage;
  }
}

module.exports = { STATE_START, STATE_END, FINAL_STAGES, LEGACY_FINAL_RE, BOM_UTF8, RunError, countOccurrences, decodeProgress, emptyState, finalStatus, loadState, normalized, rangeMd5, readIndex, renderState, tableCells, writeState };
