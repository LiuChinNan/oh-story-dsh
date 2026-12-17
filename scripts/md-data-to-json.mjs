#!/usr/bin/env node
/* global process */

// Inventory and conversion tool for the Oh Story Markdown bundle.
//
// It walks every *.md under the bundle root, parses the heading structure into a nested tree
// (headings become keys, list items become arrays, tables become header-normalized row objects,
// paragraphs and code fences are kept as text leaves), classifies each file as:
//
//   contract  the DSH/Skill loader reads it as Markdown, so it must stay Markdown
//             (SKILL.md, Role prompts, story-setup/references/agent-references/** which the
//             oh_story_bundled_reference tool enumerates and serves as Markdown)
//   data      a keyed value catalog: section rules plus 候选值 enumerations, consumed as data
//             by story-publish/scripts/check-publish-format.js#loadOptions
//   prose     instructional or narrative reference Markdown with no keyed value catalog
//
// `data` files are converted to a same-stem .json sibling (the .md is replaced, so there is one
// source of truth); the inventory records the original .md path and the JSON output. Anything
// the parser cannot read without guessing is reported as unparsable and kept as Markdown.
//
// Usage:
//   node scripts/md-data-to-json.mjs                  dry run: print the classification summary
//   node scripts/md-data-to-json.mjs --write          write scripts/data-md-inventory.json and
//                                                    convert every data catalog to JSON
//   node scripts/md-data-to-json.mjs --check          verify the inventory against the tree
//   node scripts/md-data-to-json.mjs --json <file.md> print one file's parsed tree as JSON
//   node scripts/md-data-to-json.mjs --root <dir>     use another bundle root (defaults to
//                                                    packages/knowledge/oh-story)

import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_ROOT = join(repoRoot, "packages/knowledge/oh-story");
export const DEFAULT_INVENTORY = join(repoRoot, "scripts", "data-md-inventory.json");
export const DEFAULT_KEY_INVENTORY = join(repoRoot, "scripts", "data-md-keys.json");
export const SCHEMA_VERSION = 1;

/** Reserved keys used for non-heading blocks so they can never collide with a heading. */
const RESERVED = {
  meta: "md_meta",
  text: "md_text",
  list: "md_list",
  table: "md_table",
  code: "md_code",
  level: "md_level"
};

/** A catalog paragraph `候选值：A、B、C` is an enumeration, not prose. */
const ENUM_KEY = "候选值";
const KEY_VALUE = /^([^：:\n]{1,16})：([^\n]+)$/u;
const MAX_CATALOG_FREE_TEXT = 300;
const TABLE_SEPARATOR = /^:?-{3,}:?$/u;

/** Split one table row on unescaped pipes; `\|` and pipes inside inline code are cell content. */
export function splitTableRow(line) {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells = [];
  let cell = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\" && text[index + 1] === "|") {
      cell += "|";
      index += 2;
      continue;
    }
    if (char === "`") {
      let run = 1;
      while (text[index + run] === "`") run += 1;
      const closing = closingTicks(text, index + run, run);
      const end = closing < 0 ? index + run : closing + run;
      cell += text.slice(index, end);
      index = end;
      continue;
    }
    if (char === "|") {
      cells.push(cell.trim());
      cell = "";
      index += 1;
      continue;
    }
    cell += char;
    index += 1;
  }
  cells.push(cell.trim());
  return cells;
}

/** Index of the next backtick run of exactly `run` characters, or -1 when the span is unclosed. */
function closingTicks(text, from, run) {
  let index = from;
  while (index < text.length) {
    if (text[index] !== "`") {
      index += 1;
      continue;
    }
    let length = 1;
    while (text[index + length] === "`") length += 1;
    if (length === run) return index;
    index += length;
  }
  return -1;
}

/**
 * Parse a table block into `{ header, rows }`. A separator row is mandatory, headers use the
 * same normalization as heading keys and must be unique and non-empty, every row must have one
 * cell per header, and cells are typed only when their literal is unambiguous. Anything else is
 * unparsable instead of guessed.
 */
export function parseTableBlock(lines, firstLine) {
  const rows = lines.map(splitTableRow);
  if (rows.length < 2) return { ok: false, reason: `table at line ${String(firstLine)} has no separator row` };
  const header = rows[0].map(normalizeHeading);
  const separator = rows[1];
  if (separator.length !== header.length || !separator.every((cell) => TABLE_SEPARATOR.test(cell))) {
    return { ok: false, reason: `table at line ${String(firstLine)} has no separator row` };
  }
  if (header.some((name) => name === "")) {
    return { ok: false, reason: `table at line ${String(firstLine)} has an empty header cell` };
  }
  const seen = new Set();
  for (const name of header) {
    if (seen.has(name)) return { ok: false, reason: `table at line ${String(firstLine)} has duplicate header ${name}` };
    seen.add(name);
  }
  const records = [];
  for (let index = 2; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.length !== header.length) {
      return {
        ok: false,
        reason: `table row at line ${String(firstLine + index)} has ${String(row.length)} cells for ${String(header.length)} headers`
      };
    }
    const record = {};
    header.forEach((name, column) => {
      record[name] = cellValue(row[column]);
    });
    records.push(record);
  }
  return { ok: true, header, rows: records };
}

function toPosix(path) {
  return path.split("\\").join("/");
}

function walkFiles(root, suffix) {
  const found = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(path, suffix));
    else if (entry.isFile() && entry.name.endsWith(suffix)) found.push(path);
  }
  return found.sort();
}

function pushArray(node, key, value) {
  if (!Array.isArray(node[key])) node[key] = [];
  node[key].push(value);
}

function addKey(node, key, value) {
  let unique = key;
  for (let index = 2; Object.prototype.hasOwnProperty.call(node, unique); index += 1) {
    unique = `${key} (${index})`;
  }
  node[unique] = value;
}

function parseMeta(lines) {
  const meta = {};
  for (const line of lines) {
    const separator = line.indexOf(": ");
    if (separator > 0) addKey(meta, line.slice(0, separator), line.slice(separator + 2));
    else if (line.trim() !== "") pushArray(meta, "md_lines", line);
  }
  return meta;
}

function keyValue(text) {
  const match = KEY_VALUE.exec(text);
  if (match === null) return null;
  const key = match[1].trim();
  const raw = match[2].trim();
  // A URL or clock time is not a keyed entry: `https://…`, `12:30`.
  if (/^[a-z][a-z0-9+.-]*$/iu.test(key) && raw.startsWith("//")) return null;
  if (/^\d+$/u.test(key) && /^\d+$/u.test(raw)) return null;
  if (key === ENUM_KEY) {
    const values = raw.replace(/。$/u, "").split("、").map((value) => value.trim()).filter((value) => value !== "");
    return { key, value: values };
  }
  return { key, value: raw };
}

/**
 * Parse one Markdown document into a nested tree. Returns `{ ok: false, reason }` instead of
 * guessing when the document cannot be represented faithfully (unclosed frontmatter, unclosed
 * code fence, empty heading). A heading that skips a level (# followed by ###) is attached to
 * its nearest shallower ancestor and keeps its original level under `md_level`, so the level is
 * recorded instead of rejected.
 */
export function parseMarkdown(text) {
  const lines = text.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").split("\n");
  const root = {};
  let index = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end < 0) return { ok: false, reason: "frontmatter is not closed" };
    root[RESERVED.meta] = parseMeta(lines.slice(1, end));
    index = end + 1;
  }

  const stack = [{ level: 0, node: root }];
  const current = () => stack[stack.length - 1].node;
  let paragraphs = [];
  let tableLines = [];
  let tableStart = 0;
  let failure = null;
  let fence = null;
  let fenceLang = "";
  let fenceLines = [];
  let listItemOpen = false;

  const flushParagraph = () => {
    if (paragraphs.length === 0) return;
    const text = paragraphs.join("\n");
    const keyed = paragraphs.length === 1 ? keyValue(text) : null;
    if (keyed === null) pushArray(current(), RESERVED.text, text);
    else addKey(current(), keyed.key, keyed.value);
    paragraphs = [];
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const result = parseTableBlock(tableLines, tableStart);
    tableLines = [];
    if (!result.ok) {
      failure ??= result.reason;
      return;
    }
    pushArray(current(), RESERVED.table, result.rows);
  };

  while (index < lines.length) {
    if (failure !== null) break;
    const line = lines[index];

    if (fence !== null) {
      const closing = /^\s{0,3}(`{3,}|~{3,})\s*$/u.exec(line);
      if (closing !== null && closing[1][0] === fence[0] && closing[1].length >= fence.length) {
        pushArray(current(), RESERVED.code, { lang: fenceLang, text: fenceLines.join("\n") });
        fence = null;
        fenceLang = "";
        fenceLines = [];
      } else {
        fenceLines.push(line);
      }
      index += 1;
      continue;
    }

    const opening = /^\s{0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (opening !== null && !(opening[1][0] === "`" && opening[2].includes("`"))) {
      flushParagraph();
      flushTable();
      fence = opening[1];
      fenceLang = opening[2].trim();
      fenceLines = [];
      listItemOpen = false;
      index += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (heading !== null) {
      flushParagraph();
      flushTable();
      const level = heading[1].length;
      const title = heading[2].trim();
      if (title === "") return { ok: false, reason: `empty heading at line ${String(index + 1)}` };
      while (stack[stack.length - 1].level >= level) stack.pop();
      // A skipped level attaches to the nearest shallower ancestor; md_level keeps the original
      // level so rendering can reproduce the source heading instead of the tree depth.
      const ancestor = stack[stack.length - 1];
      const node = level > ancestor.level + 1 ? { [RESERVED.level]: level } : {};
      addKey(current(), title, node);
      stack.push({ level, node });
      listItemOpen = false;
      index += 1;
      continue;
    }

    if (line.trim() === "") {
      flushParagraph();
      flushTable();
      listItemOpen = false;
      index += 1;
      continue;
    }

    if (/^\s*\|/u.test(line)) {
      flushParagraph();
      if (tableLines.length === 0) tableStart = index + 1;
      tableLines.push(line);
      index += 1;
      continue;
    }

    const list = /^\s*([-*+]|\d+\.)\s+(.*)$/u.exec(line);
    if (list !== null) {
      flushParagraph();
      flushTable();
      pushArray(current(), RESERVED.list, list[2]);
      listItemOpen = true;
      index += 1;
      continue;
    }

    if (/^\s*>/u.test(line)) {
      flushParagraph();
      flushTable();
      pushArray(current(), RESERVED.text, line);
      listItemOpen = false;
      index += 1;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/u.test(line)) {
      flushParagraph();
      flushTable();
      listItemOpen = false;
      index += 1;
      continue;
    }

    if (listItemOpen && /^\s{2,}\S/u.test(line)) {
      const items = current()[RESERVED.list];
      items[items.length - 1] += `\n${line.trim()}`;
      index += 1;
      continue;
    }

    listItemOpen = false;
    flushTable();
    paragraphs.push(line);
    index += 1;
  }

  if (fence !== null) return { ok: false, reason: "code fence is not closed" };
  flushParagraph();
  flushTable();
  if (failure !== null) return { ok: false, reason: failure };
  return { ok: true, tree: root };
}

function walkTree(node, visit) {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return;
  for (const [key, value] of Object.entries(node)) {
    visit(key, value);
    walkTree(value, visit);
  }
}

export function classifyMarkdown(relPath, parsed) {
  const posix = toPosix(relPath);
  if (basename(posix) === "SKILL.md") {
    return { classification: "contract", reason: "contract: SKILL.md is parsed and served as markdown by the DSH skill provider" };
  }
  if (posix.startsWith("roles/")) {
    return { classification: "contract", reason: "contract: Role prompt served as markdown by the DSH Role provider" };
  }
  if (posix.startsWith("skills/story-setup/references/agent-references/")) {
    return { classification: "contract", reason: "contract: pinned bundled reference enumerated and served as markdown by oh_story_bundled_reference" };
  }
  if (posix.startsWith("skills/story-publish/references/fanqie-")) {
    return { classification: "contract", reason: "contract: option catalog read as Markdown by story-publish/scripts/check-publish-format.js" };
  }
  if (!parsed.ok) {
    return { classification: "prose", reason: `unparsable (${parsed.reason}); kept as markdown` };
  }
  let catalogs = 0;
  let longestText = 0;
  walkTree(parsed.tree, (key, value) => {
    if (key === ENUM_KEY && Array.isArray(value)) catalogs += 1;
    if (key === RESERVED.text && Array.isArray(value)) {
      for (const text of value) longestText = Math.max(longestText, text.length);
    }
  });
  if (catalogs > 0 && longestText <= MAX_CATALOG_FREE_TEXT) {
    return {
      classification: "data",
      reason: `data: ${String(catalogs)} ${ENUM_KEY} catalog(s); consumed as data by story-publish/scripts/check-publish-format.js#loadOptions`
    };
  }
  return { classification: "prose", reason: "prose: instructional reference without a keyed value catalog" };
}

function headingStats(parsed) {
  if (!parsed.ok) return { headings: 0, maxDepth: 0 };
  let headings = 0;
  let maxDepth = 0;
  const visit = (node, depth) => {
    if (node === null || typeof node !== "object" || Array.isArray(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith("$")) continue;
      headings += 1;
      maxDepth = Math.max(maxDepth, depth + 1);
      visit(value, depth + 1);
    }
  };
  visit(parsed.tree, 0);
  return { headings, maxDepth };
}

// ---------------------------------------------------------------------------
// Key analysis: every heading key in the bundle with its normalized name,
// language, colon form, the shapes of its body, and the types of its values.
// ---------------------------------------------------------------------------

const CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u;
const LATIN = /[A-Za-z]/u;
const SCALAR_PATTERNS = [
  ["integer", /^-?\d+$/u],
  ["float", /^-?\d+\.\d+$/u],
  ["boolean", /^(?:true|false)$/u],
  ["null", /^null$/u],
  ["date", /^\d{4}-\d{2}-\d{2}$/u]
];
const ANALYSIS_KEY_VALUE = /^([^：:\n]{1,16})[：:]\s*([^\n]+)$/u;

export const KEY_LANGUAGES = ["zh", "en", "mixed", "none"];
export const KEY_COLONS = ["none", "fullwidth", "halfwidth", "both"];
export const KEY_SHAPES = ["child", "list", "single", "multi"];
export const VALUE_TYPES = ["integer", "float", "boolean", "null", "date", "string", "unknown"];
export const NODE_CLASSES = {
  ObjectNode: "A heading section: reserved $-keys hold blocks; every other key is a nested section, a keyed text value, or a list value.",
  ListNode: "An array block: md_list items or an enumeration such as 候选值.",
  TextNode: "A prose string (single- or multi-line) kept verbatim.",
  TableNode: "A Markdown table: the normalized header plus one object per data row, keyed by header name.",
  ScalarNode: "A string whose content is a scalar literal (integer, float, boolean, null, or ISO date); the converter keeps it a string, so the class records the inferred shape instead of coercing."
};

export function headingLanguage(raw) {
  const cjk = CJK.test(raw);
  const latin = LATIN.test(raw);
  if (cjk && latin) return "mixed";
  if (cjk) return "zh";
  if (latin) return "en";
  return "none";
}

export function headingColon(raw) {
  const fullwidth = raw.includes("：");
  const halfwidth = raw.includes(":");
  if (fullwidth && halfwidth) return "both";
  if (fullwidth) return "fullwidth";
  if (halfwidth) return "halfwidth";
  return "none";
}

/**
 * Fold the spelling variants that carry no meaning: width (NFKC), markdown emphasis,
 * leading ordering markers (1. / （一） / 第一章 / Step 2), trailing punctuation, case,
 * and whitespace. Script variants (traditional/simplified) are not folded: that needs a
 * conversion dictionary the repository does not contain, so they stay distinct names and
 * every raw spelling is still recorded in the mapping table.
 */
export function normalizeHeading(raw) {
  let text = raw.normalize("NFKC").replace(/[*_`~]/gu, "").trim();
  text = text.replace(/^#{1,6}\s*/u, "");
  const beforeOrdering = text;
  for (;;) {
    const before = text;
    text = text.replace(/^\d+(?:\.\d+)*[.、)]\s*/u, "");
    text = text.replace(/^[（(][一二三四五六七八九十百零0-9]+[）)]\s*/u, "");
    text = text.replace(/^[一二三四五六七八九十百零]+[、.]\s*/u, "");
    text = text.replace(/^第[一二三四五六七八九十百零0-9]+[章节節步部分篇卷]\s*/u, "");
    text = text.replace(/^step\s*\d+[:.]?\s*/iu, "");
    if (text === before) break;
  }
  // A marker is noise only when something remains: `第一步` is a name, not an empty marker.
  if (text === "") text = beforeOrdering;
  text = text.replace(/[：:。，,、；;！!？?]+$/u, "");
  text = text.replace(/^[：:。，,、；;！!？?\-\s]+/u, "");
  const result = text.replace(/\s+/gu, " ").trim().toLowerCase();
  return result === "" ? raw.normalize("NFKC").trim().toLowerCase() : result;
}

/** Types of a value that is exactly one scalar literal; empty when it is not a literal. */
function exactScalarTypes(text) {
  if (text === "") return [];
  // A zero-padded number is either an integer or an identifier such as 007: record both.
  if (/^-?0\d+$/u.test(text)) return ["integer", "string"];
  return SCALAR_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

/** Value classes; only literal and example values are type-inferred. */
export const VALUE_CLASSES = ["literal", "description", "example", "enum", "template"];

const TEMPLATE_MARKERS = /\{[^}\n]+\}|<[^>\n]+>|\b(?:YYYY|MM|DD|NNN?|XXX+)\b|\.\.\.|…|\$\{?[A-Z_]+\}?/u;
const EXAMPLE_MARKERS = /^(?:例(?:如)?|比如|示例|如|e\.g\.)[：:]?\s*|^(?:❌|✅)\s*/iu;
const DESCRIPTION_MARKERS = /[。！？；]|的|一個|一个|这个|這個|那个|那個|表示|意味|用于|用於|用来|用來|说明|說明|描述|代表|指的是|即|也就是|可以|需要|必须|必須|不要|不能|不会|不會|若|如果|当|當|每|各|按|先|再|然后|然後|以及|并|並|与|與|或者|左右|約|大约|最多|至少|上限|下限|不超过|不少于|几个|数个/u;

/**
 * Class of one value: literal (a concrete value), description (it explains what something
 * means), example (marked as an example), enum (a candidate option), or template (a
 * placeholder). Only literal and example values are type-inferred; a description keeps its
 * original text and never becomes a date just because it mentions one.
 */
export function classifyValue(value, context = {}) {
  const text = value.trim();
  if (context.enumeration === true) return "enum";
  if (TEMPLATE_MARKERS.test(text)) return "template";
  if (EXAMPLE_MARKERS.test(text)) return "example";
  if (exactScalarTypes(text).length > 0) return "literal";
  if (DESCRIPTION_MARKERS.test(text) || text.length > 60) return "description";
  return "literal";
}

/**
 * Type of a literal or example value. A whole-value scalar wins; otherwise only
 * literals embedded in descriptive text count, and several types make it a string too.
 */
/**
 * Type of a literal or example value. Only an exact scalar literal is typed; explanatory
 * text is never mined for a type (「一個發佈時間」 is a description, not a date).
 */
export function inferValueTypes(value) {
  const text = value.trim();
  if (text === "") return ["unknown"];
  const exact = exactScalarTypes(text);
  return exact.length > 0 ? exact : ["string"];
}

/** One classified value with its original text; `type` is null unless it is literal or example. */
export function classifyTypedValue(value, context = {}) {
  const valueClass = classifyValue(value, context);
  if (valueClass !== "literal" && valueClass !== "example") return { class: valueClass, type: null, text: value.trim() };
  const text = valueClass === "example" ? value.trim().replace(EXAMPLE_MARKERS, "") : value.trim();
  return { class: valueClass, type: inferValueTypes(text), text: value.trim() };
}

/** A table cell: convert only an unambiguous exact literal; anything else stays text. */
export function cellValue(text) {
  const value = text.trim();
  const types = exactScalarTypes(value);
  if (types.length !== 1) return value;
  switch (types[0]) {
    case "integer": {
      const number = Number(value);
      return Number.isSafeInteger(number) ? number : value;
    }
    case "float":
      return Number(value);
    case "boolean":
      return value === "true";
    case "null":
      return null;
    default:
      return value; // an ISO date has no JSON literal, so it stays a string
  }
}

function valuesOfText(text) {
  const trimmed = text.trim();
  const keyed = ANALYSIS_KEY_VALUE.exec(trimmed);
  if (keyed === null) return [trimmed];
  if (keyed[1].trim() === ENUM_KEY) {
    return keyed[2].replace(/。$/u, "").split("、").map((value) => value.trim()).filter((value) => value !== "");
  }
  if (/^[a-z][a-z0-9+.-]*$/iu.test(keyed[1].trim()) && keyed[2].startsWith("//")) return [trimmed];
  return [keyed[2].trim()];
}

function analyzeHeadingBody(body) {
  const shapes = new Set();
  const values = [];
  const tables = [];
  let paragraph = [];
  let tableLines = [];
  let inFence = false;
  const flush = () => {
    if (paragraph.length === 0) return;
    shapes.add(paragraph.length === 1 ? "single" : "multi");
    recordValues(paragraph.join("\n"));
    paragraph = [];
  };
  const recordValues = (text) => {
    const keyed = ANALYSIS_KEY_VALUE.exec(text.trim());
    const enumeration = keyed !== null && keyed[1].trim() === ENUM_KEY;
    for (const value of valuesOfText(text)) values.push(classifyTypedValue(value, { enumeration }));
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const header = splitTableRow(tableLines[0]);
    const separator = tableLines.length >= 2 && splitTableRow(tableLines[1]).every((cell) => TABLE_SEPARATOR.test(cell));
    const rows = tableLines.slice(separator ? 2 : 1);
    tables.push({ columns: header.length, rows: rows.length, separator });
    for (const row of rows) for (const cell of splitTableRow(row)) values.push(classifyTypedValue(cell));
    tableLines = [];
  };
  for (const line of body) {
    const isTable = !inFence && /^\s*\|/u.test(line);
    if (!isTable) flushTable();
    if (/^\s{0,3}(`{3,}|~{3,})/u.test(line)) {
      flush();
      inFence = !inFence;
      if (inFence) shapes.add("multi");
      continue;
    }
    if (inFence) continue;
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (isTable) {
      shapes.add("list");
      tableLines.push(line);
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/u.test(line)) {
      flush();
      shapes.add("list");
      recordValues(line.replace(/^\s*([-*+]|\d+\.)\s+/u, ""));
      continue;
    }
    paragraph.push(line);
  }
  flushTable();
  flush();
  return { shapes: [...shapes].sort(), values, tables };
}

/** A single paragraph line `key：value` (not a URL, clock time, or markdown block) is a field key. */
function keyedParagraph(line) {
  const match = ANALYSIS_KEY_VALUE.exec(line);
  if (match === null) return null;
  const key = match[1].trim();
  const raw = match[2].trim();
  if (/^[a-z][a-z0-9+.-]*$/iu.test(key) && raw.startsWith("//")) return null;
  if (/^\d+$/u.test(key) && /^\d+$/u.test(raw)) return null;
  return { key, raw };
}

function analyzeKeysForFile(text) {
  const lines = text.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").split("\n");
  const headings = [];
  const fields = [];
  const headingStack = [];
  let inFence = false;
  let paragraph = [];
  const flushParagraph = () => {
    if (paragraph.length === 1) {
      const keyed = keyedParagraph(paragraph[0].text);
      if (keyed !== null) {
        fields.push({
          index: paragraph[0].index,
          line: paragraph[0].index + 1,
          ...keyed,
          text: paragraph[0].text,
          ancestors: headingStack.map((heading) => normalizeHeading(heading.raw))
        });
      }
    }
    paragraph = [];
  };
  lines.forEach((line, index) => {
    if (/^\s{0,3}(`{3,}|~{3,})/u.test(line)) {
      flushParagraph();
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const match = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (match !== null) {
      flushParagraph();
      const heading = { index, line: index + 1, level: match[1].length, raw: match[2].trim() };
      headings.push(heading);
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= heading.level) headingStack.pop();
      headingStack.push(heading);
      return;
    }
    if (line.trim() === "") {
      flushParagraph();
      return;
    }
    if (
      /^\s*\|/u.test(line)
      || /^\s*([-*+]|\d+\.)\s+/u.test(line)
      || /^\s*>/.test(line)
      || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/u.test(line)
    ) {
      flushParagraph();
      return;
    }
    paragraph.push({ index, text: line });
  });
  flushParagraph();

  const headingPaths = [];
  const pathStack = [];
  for (const heading of headings) {
    while (pathStack.length > 0 && pathStack[pathStack.length - 1].level >= heading.level) pathStack.pop();
    headingPaths.push([...pathStack.map((item) => normalizeHeading(item.raw)), normalizeHeading(heading.raw)]);
    pathStack.push(heading);
  }

  const summarize = (values) => ({
    valueClasses: [...new Set(values.map((value) => value.class))].sort(),
    types: [...new Set(values.flatMap((value) => value.type ?? []))].sort()
  });

  const headingEntries = headings.map((heading, position) => {
    const end = position + 1 < headings.length ? headings[position + 1].index : lines.length;
    const { shapes, values, tables } = analyzeHeadingBody(lines.slice(heading.index + 1, end));
    if (position + 1 < headings.length && headings[position + 1].level > heading.level) shapes.push("child");
    return {
      key: {
        kind: "heading",
        line: heading.line,
        raw: heading.raw,
        normalized: normalizeHeading(heading.raw),
        language: headingLanguage(heading.raw),
        colon: headingColon(heading.raw),
        path: headingPaths[position],
        shapes: shapes.sort(),
        ...summarize(values),
        tables,
        values
      },
      values
    };
  });
  const fieldEntries = fields.map((field) => {
    const values = valuesOfText(field.text).map((value) => classifyTypedValue(value));
    return {
      key: {
        kind: "field",
        line: field.line,
        raw: field.key,
        normalized: normalizeHeading(field.key),
        language: headingLanguage(field.key),
        colon: field.text.includes("：") ? "fullwidth" : "halfwidth",
        path: [...field.ancestors, normalizeHeading(field.key)],
        shapes: ["single"],
        ...summarize(values),
        values
      },
      values
    };
  });
  return [...headingEntries, ...fieldEntries].sort((left, right) => left.key.line - right.key.line);
}

export const JOERN_CPGS = [
  "/private/var/folders/1f/fjy747j97c763w8x421q14y00000gp/T/joern-ohstory/packages-cpg.bin",
  "/private/var/folders/1f/fjy747j97c763w8x421q14y00000gp/T/joern-ohstory/scripts-cpg.bin"
];

/** Category of a trace site: SKILL.md, another reference, a data file, or a script. */
export function traceCategory(relPath) {
  if (relPath.endsWith("/SKILL.md") || relPath === "SKILL.md") return "skill";
  if (relPath.endsWith(".md")) return "reference";
  if (relPath.endsWith(".json")) return "data";
  if (/\.(?:c?js|mjs|tsx?|sh)$/u.test(relPath)) return "script";
  return "other";
}

/** Every searchable file of the bundle plus the repo scripts, with line offsets. */
function traceCorpus(root) {
  const paths = [];
  for (const suffix of [".md", ".json", ".js", ".mjs", ".ts", ".sh"]) paths.push(...walkFiles(root, suffix));
  for (const suffix of [".js", ".mjs", ".ts"]) paths.push(...walkFiles(join(repoRoot, "scripts"), suffix));
  const seen = new Set();
  const corpus = [];
  for (const path of paths) {
    const relPath = toPosix(relative(repoRoot, path));
    // Test files quote keys as fixtures; they are not read/write sites of the data.
    if (relPath.startsWith("scripts/tests/")) continue;
    if (seen.has(relPath)) continue;
    seen.add(relPath);
    const text = readFileSync(path, "utf8");
    const lineStarts = [0];
    for (let index = 0; index < text.length; index += 1) if (text[index] === "\n") lineStarts.push(index + 1);
    corpus.push({ file: relPath, category: traceCategory(relPath), text, lineStarts });
  }
  return corpus.sort((left, right) => left.file.localeCompare(right.file));
}

function lineOf(lineStarts, offset) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (lineStarts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

/** Literal occurrences of one spelling, cached; a site is one file:line. */
function occurrencesOf(corpus, cache, needle) {
  if (cache.has(needle)) return cache.get(needle);
  const sites = new Map();
  for (const entry of corpus) {
    let offset = entry.text.indexOf(needle);
    while (offset >= 0) {
      const line = lineOf(entry.lineStarts, offset);
      sites.set(`${entry.file}:${String(line)}`, { file: entry.file, line, category: entry.category });
      offset = entry.text.indexOf(needle, offset + needle.length);
    }
  }
  const result = [...sites.values()];
  cache.set(needle, result);
  return result;
}

/**
 * Cross-file trace of every key: its definition sites and every other literal occurrence,
 * categorized by file kind. A key whose sites are only SKILL.md/scripts is an orphan
 * definition. Code evidence from Joern is attached per key, separate from the prose sites.
 */
export function buildKeyTrace(corpus, definitions, codeEvidence = {}) {
  const cache = new Map();
  const keys = {};
  const totals = { keys: 0, definitions: 0, references: 0, orphans: 0, codeUsages: 0, byCategory: { skill: 0, reference: 0, data: 0, script: 0, other: 0 } };
  const count = (map, key) => {
    map[key] = (map[key] ?? 0) + 1;
  };
  for (const name of [...definitions.keys()].sort()) {
    const entry = definitions.get(name);
    const definitionSites = new Set(entry.sites.map((site) => `${site.file}:${String(site.line)}`));
    const references = new Map();
    for (const spelling of entry.spellings) {
      for (const site of occurrencesOf(corpus, cache, spelling)) {
        if (definitionSites.has(`${site.file}:${String(site.line)}`)) continue;
        references.set(`${site.file}:${String(site.line)}`, site);
      }
    }
    const referenceList = [...references.values()].sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);
    const categories = { skill: 0, reference: 0, data: 0, script: 0, other: 0 };
    for (const site of entry.sites) count(categories, traceCategory(site.file));
    for (const site of referenceList) count(categories, site.category);
    const orphanDefinition = categories.reference === 0 && categories.data === 0;
    const valueClasses = new Set();
    const types = new Set();
    const paths = new Set();
    for (const site of entry.sites) {
      for (const valueClass of site.valueClasses ?? []) valueClasses.add(valueClass);
      for (const type of site.types ?? []) types.add(type);
      if (site.path !== undefined) paths.add(site.path);
    }
    const codeUsages = codeEvidence[name] ?? [];
    keys[name] = {
      spellings: [...entry.spellings].sort(),
      definitions: entry.sites,
      references: referenceList,
      categories,
      orphanDefinition,
      paths: [...paths].sort(),
      valueClasses: [...valueClasses].sort(),
      types: [...types].sort(),
      codeUsages
    };
    totals.keys += 1;
    totals.definitions += entry.sites.length;
    totals.references += referenceList.length;
    totals.codeUsages += codeUsages.length;
    if (orphanDefinition) totals.orphans += 1;
    for (const [category, value] of Object.entries(categories)) totals.byCategory[category] += value;
  }
  return { keys, totals };
}

/** Joern code evidence, produced by scripts/joern-key-evidence.mjs when the CPGs are available. */
function readJoernEvidence() {
  const evidencePath = join(repoRoot, "scripts", "joern-key-evidence.json");
  if (!existsSync(evidencePath)) return null;
  return JSON.parse(readFileSync(evidencePath, "utf8"));
}

/** Build the key register, including the normalized-name mapping table and the totals. */
export function buildKeyInventory(root) {
  const files = [];
  const aliases = new Map();
  const definitions = new Map();
  const totals = {
    files: 0,
    keys: 0,
    headings: 0,
    fields: 0,
    values: 0,
    typedValues: 0,
    emptySections: 0,
    colon: { none: 0, fullwidth: 0, halfwidth: 0, both: 0 },
    language: { zh: 0, en: 0, mixed: 0, none: 0 },
    shapes: { child: 0, list: 0, single: 0, multi: 0 },
    shapeSets: {},
    tables: 0,
    tableRows: 0,
    valueClasses: {},
    types: {},
    typeSets: {},
    ambiguousValues: 0,
    unknownValues: 0,
    uniqueKeys: 0,
    keysWithSeveralSpellings: 0
  };
  const count = (map, key) => {
    map[key] = (map[key] ?? 0) + 1;
  };
  const rootPrefix = toPosix(relative(repoRoot, root));
  for (const path of walkFiles(root, ".md")) {
    const relPath = toPosix(relative(root, path));
    const analyzed = analyzeKeysForFile(readFileSync(path, "utf8"));
    files.push({
      path: relPath,
      keys: analyzed.map((entry) => entry.key)
    });
    totals.files += 1;
    for (const { key, values } of analyzed) {
      totals.keys += 1;
      if (key.kind === "heading") totals.headings += 1;
      else totals.fields += 1;
      count(totals.colon, key.colon);
      count(totals.language, key.language);
      if (key.shapes.length === 0) totals.emptySections += 1;
      for (const shape of key.shapes) count(totals.shapes, shape);
      count(totals.shapeSets, key.shapes.join("+") || "none");
      for (const table of key.tables ?? []) {
        totals.tables += 1;
        totals.tableRows += table.rows;
      }
      for (const value of values) {
        totals.values += 1;
        count(totals.valueClasses, value.class);
        if (!Array.isArray(value.type)) continue; // description/enum/template carry no type
        totals.typedValues += 1;
        for (const type of value.type) count(totals.types, type);
        count(totals.typeSets, value.type.join("+"));
        if (value.type.length > 1) totals.ambiguousValues += 1;
        if (value.type.length === 1 && value.type[0] === "unknown") totals.unknownValues += 1;
      }
      const spellings = aliases.get(key.normalized) ?? new Set();
      spellings.add(key.raw);
      aliases.set(key.normalized, spellings);
      const definition = definitions.get(key.normalized) ?? { spellings: new Set(), sites: [] };
      definition.spellings.add(key.raw);
      definition.sites.push({
        file: rootPrefix === "" ? relPath : `${rootPrefix}/${relPath}`,
        line: key.line,
        kind: key.kind,
        raw: key.raw,
        path: key.path.join(" > "),
        valueClasses: key.valueClasses,
        types: key.types
      });
      definitions.set(key.normalized, definition);
    }
  }
  const mapping = {};
  for (const name of [...aliases.keys()].sort()) {
    const spellings = [...aliases.get(name)].sort();
    mapping[name] = spellings;
    if (spellings.length > 1) totals.keysWithSeveralSpellings += 1;
  }
  totals.uniqueKeys = Object.keys(mapping).length;
  const joern = readJoernEvidence();
  const trace = buildKeyTrace(traceCorpus(root), definitions, joern?.keys ?? {});
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedBy: "scripts/md-data-to-json.mjs --keys",
    root: toPosix(relative(repoRoot, root)),
    normalization: {
      rules: [
        "NFKC width folding, then strip markdown emphasis ( * _ ` ~ )",
        "strip leading ordering markers repeatedly: 1. / 1.2 / （一） / 一、 / 第一章 / Step 2, then leading punctuation",
        "strip trailing punctuation (： : 。 ， , 、 ； ; ！ ! ？ ?), collapse whitespace, lowercase latin",
        "ordering numbers are treated as noise: two sections titled alike but numbered differently share one normalized name (their raw spellings stay listed)",
        "traditional/simplified variants are not folded (no conversion dictionary in the repository); every raw spelling is listed in aliases"
      ],
      aliases: mapping
    },
    trace: {
      method:
        "literal substring search of every raw key spelling over the bundle (.md/.json/.js/.mjs/.ts/.sh) and scripts/ (.js/.mjs/.ts); a site is one file:line, categorized skill (SKILL.md), reference (other .md), data (.json), or script",
      joern: {
        evidence: joern === null ? null : "scripts/joern-key-evidence.json",
        cpgFiles: JOERN_CPGS,
        totals: joern === null ? null : joern.totals,
        note:
          "Joern reads code only: string literals from the CPGs are matched to registered keys and listed as codeUsages per key. It cannot read Markdown prose, so prose sites (definitions/references) are traced separately by literal grep and read line by line; the two kinds of evidence are kept apart"
      },
      totals: trace.totals,
      keys: trace.keys
    },
    nodeClasses: NODE_CLASSES,
    totals,
    files
  };
}

function inventoryEntries(root) {
  return walkFiles(root, ".md").map((path) => {
    const relPath = toPosix(relative(root, path));
    const parsed = parseMarkdown(readFileSync(path, "utf8"));
    const { headings, maxDepth } = headingStats(parsed);
    const { classification, reason } = classifyMarkdown(relPath, parsed);
    return {
      path: relPath,
      headings,
      maxDepth,
      classification,
      disposition: classification === "data" ? "converted" : "keep",
      reason,
      ...(classification === "data" ? { jsonPath: relPath.replace(/\.md$/u, ".json") } : {})
    };
  }).sort((left, right) => left.path.localeCompare(right.path));
}

export function deriveTotals(files) {
  const totals = { md: files.length, data: 0, contract: 0, prose: 0, converted: 0, kept: 0 };
  for (const entry of files) {
    totals[entry.classification] += 1;
    if (entry.disposition === "converted") totals.converted += 1;
    else totals.kept += 1;
  }
  return totals;
}

function buildInventory(root, files) {
  return {
    schemaVersion: SCHEMA_VERSION,
    root: toPosix(relative(repoRoot, root)),
    generatedBy: "scripts/md-data-to-json.mjs",
    classifications: {
      contract: "DSH/Skill loader reads it as markdown (SKILL.md, Role prompts, pinned agent-references)",
      data: "keyed value catalog (section rules plus 候选值 enumerations) consumed as data by check-publish-format.js",
      prose: "instructional or narrative reference markdown without a keyed value catalog"
    },
    totals: deriveTotals(files),
    files
  };
}

function writeInventory(root, inventoryPath, { convert = true } = {}) {
  const byPath = new Map(inventoryEntries(root).map((entry) => [entry.path, entry]));
  if (existsSync(inventoryPath)) {
    // Converted sources are gone from disk; keep their record so the conversion stays proven.
    const prior = JSON.parse(readFileSync(inventoryPath, "utf8"));
    for (const entry of prior.files ?? []) {
      if (entry.disposition === "converted" && !byPath.has(entry.path) && existsSync(join(root, entry.jsonPath))) {
        byPath.set(entry.path, entry);
      }
    }
  }
  const files = [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
  const converted = [];
  for (const entry of convert ? files.filter((item) => item.classification === "data") : []) {
    const source = join(root, entry.path);
    const target = join(root, entry.jsonPath);
    if (!existsSync(source)) {
      if (!existsSync(target)) throw new Error(`${entry.path}: neither the source nor ${entry.jsonPath} exists`);
      continue;
    }
    const parsed = parseMarkdown(readFileSync(source, "utf8"));
    if (!parsed.ok) throw new Error(`${entry.path} was classified data but does not parse: ${parsed.reason}`);
    writeFileSync(target, `${JSON.stringify(parsed.tree, null, 2)}\n`);
    JSON.parse(readFileSync(target, "utf8"));
    rmSync(source);
    converted.push(`${entry.path} -> ${entry.jsonPath}`);
  }
  const inventory = buildInventory(root, files);
  writeFileSync(inventoryPath, `${JSON.stringify(inventory, null, 2)}\n`);
  for (const line of converted) process.stdout.write(`converted ${line}\n`);
  printSummary(inventory);
}

function checkInventory(root, inventoryPath) {
  const errors = [];
  if (!existsSync(inventoryPath)) return [`inventory is missing: ${inventoryPath}`];
  const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
  const files = Array.isArray(inventory.files) ? inventory.files : [];
  const byPath = new Map();
  for (const entry of files) {
    if (byPath.has(entry.path)) errors.push(`duplicate inventory entry: ${entry.path}`);
    byPath.set(entry.path, entry);
    if (!["data", "contract", "prose"].includes(entry.classification)) errors.push(`${entry.path}: bad classification ${String(entry.classification)}`);
    if (!["keep", "converted"].includes(entry.disposition)) errors.push(`${entry.path}: bad disposition ${String(entry.disposition)}`);
    const expected = entry.classification === "data" ? "converted" : "keep";
    if (entry.disposition !== expected) errors.push(`${entry.path}: ${entry.classification} must be ${expected}, not ${entry.disposition}`);
    const source = join(root, entry.path);
    if (entry.disposition === "keep") {
      if (!existsSync(source)) {
        errors.push(`${entry.path}: kept markdown is missing`);
      } else {
        const parsed = parseMarkdown(readFileSync(source, "utf8"));
        const { classification } = classifyMarkdown(entry.path, parsed);
        if (classification !== entry.classification) errors.push(`${entry.path}: classified ${entry.classification} but the rule now says ${classification}`);
      }
      const sibling = join(root, entry.path.replace(/\.md$/u, ".json"));
      if (existsSync(sibling)) errors.push(`${entry.path}: non-data markdown has a JSON sibling ${toPosix(relative(root, sibling))}`);
    } else {
      if (existsSync(source)) errors.push(`${entry.path}: converted markdown still exists`);
      if (entry.jsonPath !== entry.path.replace(/\.md$/u, ".json")) errors.push(`${entry.path}: jsonPath must use the same stem`);
      const target = join(root, String(entry.jsonPath));
      if (!existsSync(target)) {
        errors.push(`${entry.path}: converted JSON is missing`);
      } else {
        try {
          JSON.parse(readFileSync(target, "utf8"));
        } catch (error) {
          errors.push(`${entry.path}: converted JSON does not parse (${String(error)})`);
        }
      }
    }
  }
  const mdOnDisk = walkFiles(root, ".md").map((path) => toPosix(relative(root, path)));
  for (const path of mdOnDisk) {
    const entry = byPath.get(path);
    if (entry === undefined) errors.push(`${path}: markdown on disk is not in the inventory`);
    else if (entry.disposition !== "keep") errors.push(`${path}: converted markdown reappeared on disk`);
  }
  const jsonOnDisk = walkFiles(root, ".json").map((path) => toPosix(relative(root, path)));
  for (const path of jsonOnDisk) {
    const stem = path.replace(/\.json$/u, ".md");
    if (!byPath.has(stem)) continue;
    const entry = byPath.get(stem);
    if (entry.jsonPath !== path) errors.push(`${path}: JSON sibling has no matching data inventory entry`);
  }
  const totals = deriveTotals(files);
  if (JSON.stringify(totals) !== JSON.stringify(inventory.totals)) {
    errors.push(`totals drifted: inventory says ${JSON.stringify(inventory.totals)}, derived ${JSON.stringify(totals)}`);
  }
  return errors;
}

function printSummary(inventory) {
  const totals = inventory.totals;
  process.stdout.write(
    `Oh Story markdown inventory (${inventory.root})\n`
    + `  total .md  ${String(totals.md)}\n`
    + `  data       ${String(totals.data)} (converted ${String(totals.converted)})\n`
    + `  contract   ${String(totals.contract)}\n`
    + `  prose      ${String(totals.prose)}\n`
  );
  for (const entry of inventory.files.filter((item) => item.reason.startsWith("unparsable"))) {
    process.stdout.write(`  unparsable: ${entry.path} (${entry.reason})\n`);
  }
}

function usage() {
  process.stdout.write("Usage: node scripts/md-data-to-json.mjs [--write [--inventory-only]|--check|--keys|--json <file.md>] [--root <dir>]\n");
}

function main(argv) {
  let root = DEFAULT_ROOT;
  let inventoryPath = DEFAULT_INVENTORY;
  let keyInventoryPath = DEFAULT_KEY_INVENTORY;
  let mode = "summary";
  let inventoryOnly = false;
  let jsonFile;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--root" || argument === "--inventory" || argument === "--key-inventory" || argument === "--json") {
      const value = argv[index + 1];
      if (value === undefined) {
        process.stderr.write(`${argument} needs a value\n`);
        return 2;
      }
      index += 1;
      if (argument === "--root") root = resolve(value);
      else if (argument === "--inventory") inventoryPath = resolve(value);
      else if (argument === "--key-inventory") keyInventoryPath = resolve(value);
      else {
        jsonFile = resolve(value);
        mode = "json";
      }
    } else if (argument === "--write") {
      mode = "write";
    } else if (argument === "--inventory-only") {
      inventoryOnly = true;
    } else if (argument === "--check") {
      mode = "check";
    } else if (argument === "--keys") {
      mode = "keys";
    } else if (argument === "--help" || argument === "-h") {
      usage();
      return 0;
    } else {
      process.stderr.write(`Unknown argument: ${argument}\n`);
      usage();
      return 2;
    }
  }

  if (mode === "keys") {
    const keyInventory = buildKeyInventory(root);
    writeFileSync(keyInventoryPath, `${JSON.stringify(keyInventory, null, 2)}\n`);
    const totals = keyInventory.totals;
    const trace = keyInventory.trace.totals;
    process.stdout.write(
      `Oh Story key inventory (${keyInventory.root})\n`
      + `  files                ${String(totals.files)}\n`
      + `  keys                 ${String(totals.keys)} (heading ${String(totals.headings)}, field ${String(totals.fields)})\n`
      + `  unique normalized    ${String(totals.uniqueKeys)} (${String(totals.keysWithSeveralSpellings)} with several spellings)\n`
      + `  values               ${String(totals.values)} (typed ${String(totals.typedValues)})\n`
      + `  value classes        ${JSON.stringify(totals.valueClasses)}\n`
      + `  colon                ${JSON.stringify(totals.colon)}\n`
      + `  language             ${JSON.stringify(totals.language)}\n`
      + `  shapes               ${JSON.stringify(totals.shapes)}\n`
      + `  tables               ${String(totals.tables)} tables, ${String(totals.tableRows)} rows\n`
      + `  types                ${JSON.stringify(totals.types)}\n`
      + `  ambiguous values     ${String(totals.ambiguousValues)}\n`
      + `  unknown values       ${String(totals.unknownValues)}\n`
      + `  trace                ${String(trace.references)} references, ${String(trace.orphans)} orphan definitions, ${String(trace.codeUsages)} code usages\n`
    );
    return 0;
  }
  if (mode === "json") {
    const parsed = parseMarkdown(readFileSync(jsonFile, "utf8"));
    if (!parsed.ok) {
      process.stdout.write(`${JSON.stringify({ path: toPosix(relative(repoRoot, jsonFile)), parsable: false, reason: parsed.reason }, null, 2)}\n`);
      return 1;
    }
    process.stdout.write(`${JSON.stringify(parsed.tree, null, 2)}\n`);
    return 0;
  }
  if (inventoryOnly && mode !== "write") {
    process.stderr.write("--inventory-only needs --write\n");
    return 2;
  }
  if (mode === "write") {
    writeInventory(root, inventoryPath, { convert: !inventoryOnly });
    return 0;
  }
  if (mode === "check") {
    const errors = checkInventory(root, inventoryPath);
    if (errors.length > 0) {
      for (const error of errors) process.stderr.write(`inventory check: ${error}\n`);
      return 1;
    }
    const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
    printSummary(inventory);
    process.stdout.write("inventory check OK\n");
    return 0;
  }
  const files = inventoryEntries(root);
  printSummary(buildInventory(root, files));
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
