#!/usr/bin/env node
'use strict';

/**
 * Parsing one analysis batch: the model output block, compact fields, plot
 * points, and the cache block that records them.
 */

const fs = require("fs");
const { decodeUtf8Strict, parseStrictInt } = require("./build_chapter_index.js");
const { RunError, countOccurrences, normalized } = require("./analysis-run-state.js");

const CACHE_START = "<!-- story-long-analyze:cache:start -->";
const CACHE_END = "<!-- story-long-analyze:cache:end -->";
const MODEL_START = "<!-- MODEL_OUTPUT_START -->";
const MODEL_END = "<!-- MODEL_OUTPUT_END -->";
const CHAPTER_TOKEN_RE = /<!--\s*CHAPTER_(START|END):(\d+)\s*-->/g;
const CHAPTER_BLOCK_RE = /<!--\s*CHAPTER_START:(\d+)\s*-->\s*([\s\S]*?)\s*<!--\s*CHAPTER_END:\1\s*-->/g;
const BATCH_ID_RE = /^(RAW|REUSE)-(\d+)-(\d+)$/;
const COMPACT_FIELDS = [
  "概要", "因果", "关键行动", "局面结果", "涉及人物", "信息变化", "状态变化",
  "三维节奏", "章尾钩子", "证据",
];
const POINT_HEADER_RE = /^P(\d+)\s+\*\*(.+?)\*\*\s*[：:]\s*(.+)$/;
const POINT_TAG_RE = /^主题标签\s*[：:]?\s*([^|｜]*?)\s*[|｜]\s*基调\s*[：:]?\s*(.*?)\s*$/;
const THEMES = ["爱情", "亲情", "友情", "权力", "金钱", "成长", "复仇", "悬念", "搞笑", "热血", "日常", "其他"];
const TONES = ["紧张", "轻松", "悲伤", "热血", "爽", "甜", "温馨", "恐怖", "压抑", "其他"];
const POINT_TYPES = ["转折点", "信息揭示", "冲突", "解决", "铺垫", "行动", "对话", "状态变化"];
const THEME_ALIASES = { "恋爱": "爱情", "权谋": "权力", "政治": "权力", "幽默": "搞笑" };
const TONE_ALIASES = {
  "悲痛": "悲伤", "伤感": "悲伤", "悲愤": "悲伤", "痛快": "爽", "解气": "爽", "惊悚": "恐怖",
  "恐惧": "恐怖", "危险": "紧张", "危急": "紧张", "绝望": "压抑", "无力": "压抑", "释然": "轻松",
};
const POINT_ALIASES = {
  "揭示": "信息揭示", "转折": "转折点", "变化": "状态变化", "动作": "行动",
  "交谈": "对话", "化解": "解决",
};
const MIN_PLOT_POINTS = 6;
const MAX_PLOT_POINTS = 30;
const CHARS_PER_FLOOR_POINT = 350;
const CHARS_PER_CEILING_POINT = 120;
const PLACEHOLDER_TOKEN_RE = /\{[^{}\n]{1,80}\}/;
const QUOTED_SPAN_RE = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|`[^`]*`/g;
const OBS_START = "<!-- BATCH_OBSERVATIONS_START -->";
const OBS_END = "<!-- BATCH_OBSERVATIONS_END -->";


function compactField(body, name) {
  const re = new RegExp(`^\\*\\*${escapeRegExp(name)}\\*\\*\\s*[：:]\\s*(\\S.*)$`, "m");
  const match = re.exec(body);
  if (!match) {
    throw new RunError("chapter_schema_incomplete", `missing field: ${name}`);
  }
  const value = match[1].trim();
  const probe = name === "证据" ? value.replace(QUOTED_SPAN_RE, "") : value;
  if (PLACEHOLDER_TOKEN_RE.test(probe)) {
    throw new RunError("template_placeholder", name);
  }
  return value;
}


function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}


function mapEnum(value, allowed, aliases, fallback = "其他") {
  const trimmed = value.trim();
  const tokens = [trimmed, ...trimmed.split(/[、/，,；;\s]+/)];
  for (const token of tokens) {
    if (allowed.includes(token)) return token;
    if (Object.prototype.hasOwnProperty.call(aliases, token)) return aliases[token];
    for (const item of allowed) {
      if (item !== "其他" && token.startsWith(item)) return item;
    }
  }
  return fallback;
}


function maxPlotPoints(chapterChars) {
  if (chapterChars === null || chapterChars === undefined) {
    return MAX_PLOT_POINTS;
  }
  return Math.max(MAX_PLOT_POINTS, Math.floor(chapterChars / CHARS_PER_CEILING_POINT));
}


function minPlotPoints(chapterChars) {
  if (chapterChars === null || chapterChars === undefined) {
    return MIN_PLOT_POINTS;
  }
  return Math.max(
    1,
    Math.min(MIN_PLOT_POINTS, Math.floor((chapterChars + Math.floor(CHARS_PER_FLOOR_POINT / 2)) / CHARS_PER_FLOOR_POINT))
  );
}


function parseBatchId(batchId) {
  const match = BATCH_ID_RE.exec(batchId);
  if (!match) {
    throw new RunError("invalid_batch_id", batchId);
  }
  const start = parseInt(match[2], 10);
  const end = parseInt(match[3], 10);
  if (start < 1 || end < start) {
    throw new RunError("invalid_batch_range", batchId);
  }
  return [match[1] === "RAW" ? "raw-original" : "existing-results", start, end];
}


function parseCache(filePath) {
  const text = normalized(decodeUtf8Strict(fs.readFileSync(filePath)));
  if (!text.trimEnd().endsWith(CACHE_END)) {
    throw new RunError("cache_incomplete", String(filePath));
  }
  const metadata = {};
  for (const key of ["batch_id", "chapters", "input_kind", "range_md5", "projection_schema"]) {
    const match = new RegExp(`^- ${key}:\\s*(.+)$`, "m").exec(text);
    if (!match) {
      throw new RunError("cache_invalid", `missing ${key}`);
    }
    metadata[key] = match[1].trim();
  }
  const chParts = metadata.chapters.split("-");
  if (chParts.length !== 2) {
    throw new RunError("cache_invalid", `chapters: ${metadata.chapters}`);
  }
  const start = parseStrictInt(chParts[0]);
  const end = parseStrictInt(chParts[1]);
  if (start === null || end === null) {
    throw new RunError("cache_invalid", `chapters: ${metadata.chapters}`);
  }
  const modelRe = new RegExp(`${escapeRegExp(MODEL_START)}\\n([\\s\\S]*?)\\n${escapeRegExp(MODEL_END)}`);
  const modelMatch = modelRe.exec(text);
  if (!modelMatch) {
    throw new RunError("cache_invalid", "model output markers missing");
  }
  metadata.start = start;
  metadata.end = end;
  metadata.model_output = modelMatch[1];
  return metadata;
}


function parseModelOutput(rawText, start, end, inputKind, chapterChars = null) {
  const text = normalized(rawText);
  if (text.includes("BATCH_ERROR:")) {
    throw new RunError("extractor_reported_error", "model returned BATCH_ERROR");
  }
  for (const marker of [CACHE_START, CACHE_END, MODEL_START, MODEL_END]) {
    if (text.includes(marker)) {
      throw new RunError("reserved_marker_in_output", "model output contains a runtime cache marker");
    }
  }
  const expectedTokens = [];
  for (let ch = start; ch <= end; ch += 1) {
    expectedTokens.push(["START", ch], ["END", ch]);
  }
  const actualTokens = [];
  let lastSourceMarker = 0;
  for (const match of text.matchAll(CHAPTER_TOKEN_RE)) {
    actualTokens.push([match[1], parseInt(match[2], 10)]);
    lastSourceMarker = Math.max(lastSourceMarker, match.index + match[0].length);
  }
  if (inputKind === "raw-original" && !tokensEqual(actualTokens, expectedTokens)) {
    throw new RunError("chapter_marker_mismatch", `expected ${JSON.stringify(expectedTokens)}; received ${JSON.stringify(actualTokens)}`);
  }
  if (actualTokens.length && !tokensEqual(actualTokens, expectedTokens)) {
    throw new RunError("chapter_marker_mismatch", `expected ${JSON.stringify(expectedTokens)}; received ${JSON.stringify(actualTokens)}`);
  }

  const records = {};
  for (const match of text.matchAll(CHAPTER_BLOCK_RE)) {
    const chapter = parseInt(match[1], 10);
    const body = match[2].trim();
    const headingRe = new RegExp(`^##\\s+第${chapter}章(?:\\s+.*)?$`, "m");
    if (!headingRe.test(body)) {
      throw new RunError("chapter_schema_incomplete", `chapter ${chapter} heading missing`);
    }
    const fields = {};
    for (const name of COMPACT_FIELDS) {
      fields[name] = compactField(body, name);
    }
    const charCount = chapterChars && Object.prototype.hasOwnProperty.call(chapterChars, chapter) ? chapterChars[chapter] : null;
    const minimum = inputKind === "raw-original" ? minPlotPoints(charCount) : 1;
    const maximum = maxPlotPoints(charCount);
    fields["情节点"] = parsePlotPoints(body, chapter, minimum, maximum);
    records[chapter] = fields;
  }

  const expectedRangeSet = new Set();
  for (let ch = start; ch <= end; ch += 1) expectedRangeSet.add(ch);
  const recordKeys = Object.keys(records).map((k) => parseInt(k, 10));
  const matchesRange =
    recordKeys.length === expectedRangeSet.size && recordKeys.every((ch) => expectedRangeSet.has(ch));
  if (inputKind === "raw-original" && !matchesRange) {
    throw new RunError("chapter_block_missing", `${start}-${end}`);
  }
  if (recordKeys.length && !matchesRange) {
    throw new RunError("chapter_block_missing", "partial reuse projection is not allowed");
  }
  if (!recordKeys.length && inputKind === "existing-results") {
    const marker = /<!--\s*REUSED_CHAPTERS:(\d+)-(\d+)\s*-->/.exec(text);
    if (!marker || parseInt(marker[1], 10) !== start || parseInt(marker[2], 10) !== end) {
      throw new RunError("reused_range_mismatch", `${start}-${end}`);
    }
  }
  if (countOccurrences(text, OBS_START) !== 1 || countOccurrences(text, OBS_END) !== 1) {
    throw new RunError("batch_marker_mismatch", "one complete cross-chapter observation block is required");
  }
  const observationStart = text.indexOf(OBS_START);
  const observationEnd = text.indexOf(OBS_END);
  const reusedMarker = /<!--\s*REUSED_CHAPTERS:\d+-\d+\s*-->/.exec(text);
  if (reusedMarker) {
    lastSourceMarker = Math.max(lastSourceMarker, reusedMarker.index + reusedMarker[0].length);
  }
  if (observationStart < lastSourceMarker || observationEnd <= observationStart) {
    throw new RunError("batch_marker_order", "cross-chapter observations must follow source coverage");
  }
  return records;
}


function parsePlotPoints(body, chapter, minimum, maximum = MAX_PLOT_POINTS) {
  const match = /^\*\*情节点\*\*\s*[：:]\s*$/m.exec(body);
  if (!match) {
    throw new RunError("chapter_schema_incomplete", `chapter ${chapter} missing field: 情节点`);
  }
  const points = [];
  const tail = body.slice(match.index + match[0].length);
  for (const line of tail.split("\n")) {
    const stripped = line.trim();
    const header = POINT_HEADER_RE.exec(stripped);
    if (header) {
      const segments = header[3].split(/[|｜]/).map((item) => item.trim());
      const inline = segments.length >= 3 ? POINT_TAG_RE.exec(segments.slice(-2).join(" | ")) : null;
      const rest = inline ? segments.slice(1, -2) : segments.slice(1);
      if (!segments[0].startsWith("类型") || !rest.length || !rest[0]) {
        throw new RunError("plot_point_invalid", `chapter ${chapter} P${header[1]} needs 类型 and 白描`);
      }
      points.push({
        number: parseInt(header[1], 10),
        title: header[2].trim(),
        type: segments[0].slice(2).replace(/^[ ：:]+/, ""),
        rest,
        quote: [],
        tag: inline ? [inline[1], inline[2]] : null,
      });
      continue;
    }
    if (!stripped || stripped === "---") {
      continue;
    }
    if (!points.length || points[points.length - 1].tag !== null) {
      throw new RunError("plot_point_invalid", `chapter ${chapter}: unexpected line ${JSON.stringify(stripped.slice(0, 40))}`);
    }
    const tag = POINT_TAG_RE.exec(stripped);
    if (tag) {
      points[points.length - 1].tag = [tag[1], tag[2]];
    } else {
      points[points.length - 1].quote.push(stripped);
    }
  }
  for (let i = 0; i < points.length; i += 1) {
    if (points[i].number !== i + 1) {
      throw new RunError("plot_point_invalid", `chapter ${chapter}: points must be numbered P1..Pn`);
    }
  }
  if (points.length < minimum || points.length > maximum) {
    throw new RunError(
      "plot_point_count",
      `chapter ${chapter} has ${points.length} points; expected ${minimum}-${maximum}`
    );
  }
  for (const point of points) {
    if (point.tag === null) {
      throw new RunError("plot_point_invalid", `chapter ${chapter} P${point.number} missing 主题标签/基调 line`);
    }
    const probe = `${point.title} ${point.rest.join(" ").replace(QUOTED_SPAN_RE, "")}`;
    if (PLACEHOLDER_TOKEN_RE.test(probe)) {
      throw new RunError("template_placeholder", `chapter ${chapter} P${point.number}`);
    }
  }
  return points;
}


function renderCache(batchId, start, end, inputKind, rangeHash, sourceFiles, modelOutput, projectionSchema = "compact-v3") {
  const text =
    `${CACHE_START}\n` +
    `# 批次 ${batchId}\n` +
    `- batch_id: ${batchId}\n` +
    `- chapters: ${start}-${end}\n` +
    `- input_kind: ${inputKind}\n` +
    `- range_md5: ${rangeHash}\n` +
    `- projection_schema: ${projectionSchema}\n` +
    `- source_files: ${JSON.stringify(Array.from(sourceFiles))}\n` +
    `${MODEL_START}\n` +
    `${normalized(modelOutput).trim()}\n` +
    `${MODEL_END}\n` +
    `${CACHE_END}\n`;
  return Buffer.from(text, "utf8");
}


function renderPlotPoint(point) {
  const pointType = mapEnum(point.type, POINT_TYPES, POINT_ALIASES, "行动");
  const theme = mapEnum(point.tag[0], THEMES, THEME_ALIASES);
  const tone = mapEnum(point.tag[1], TONES, TONE_ALIASES);
  const lines = [`P${point.number} **${point.title}**：${["类型" + pointType, ...point.rest].join(" | ")}`];
  lines.push(...point.quote);
  lines.push("", `主题标签${theme} | 基调：${tone}`);
  return lines.join("\n");
}


function renderSummary(chapter, fields, sourceKind, chapterHash, batchId) {
  const pointsBlock = fields["情节点"].map(renderPlotPoint).join("\n\n---\n\n");
  const text =
    `<!-- story-long-analyze:projection runtime=single-state-v1 source=${sourceKind} chapter_md5=${chapterHash} batch=${batchId} -->\n` +
    `## 第${chapter}章\n\n` +
    `**概要**：${fields["概要"]}\n\n` +
    `**关键事件**：\n1. ${fields["关键行动"]}\n\n` +
    `**因果**：${fields["因果"]}\n\n` +
    `**局面结果**：${fields["局面结果"]}\n\n` +
    `**涉及**：${fields["涉及人物"]}\n\n` +
    `**信息变化**：${fields["信息变化"]}\n\n` +
    `**状态变化**：${fields["状态变化"]}\n\n` +
    `**三维节奏**：${fields["三维节奏"]}\n\n` +
    `**章尾钩子**：${fields["章尾钩子"]}\n\n` +
    `**证据**：${fields["证据"]}\n\n` +
    `**情节点**：\n\n${pointsBlock}\n`;
  return Buffer.from(text, "utf8");
}


function tokensEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

module.exports = { CACHE_START, CACHE_END, MODEL_START, MODEL_END, CHAPTER_TOKEN_RE, CHAPTER_BLOCK_RE, BATCH_ID_RE, COMPACT_FIELDS, POINT_HEADER_RE, POINT_TAG_RE, THEMES, TONES, POINT_TYPES, THEME_ALIASES, TONE_ALIASES, POINT_ALIASES, MIN_PLOT_POINTS, MAX_PLOT_POINTS, CHARS_PER_FLOOR_POINT, CHARS_PER_CEILING_POINT, PLACEHOLDER_TOKEN_RE, QUOTED_SPAN_RE, OBS_START, OBS_END, compactField, escapeRegExp, mapEnum, maxPlotPoints, minPlotPoints, parseBatchId, parseCache, parseModelOutput, parsePlotPoints, renderCache, renderPlotPoint, renderSummary, tokensEqual };
