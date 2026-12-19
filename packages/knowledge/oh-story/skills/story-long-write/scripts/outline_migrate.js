#!/usr/bin/env node
'use strict';
/**
 * outline_migrate.js - wrap Markdown outline documents as JSON.
 *
 * Every outline Markdown file becomes one JSON document next to it:
 *   outline/outline.md          -> outline/outline.json          (book-outline, id null)
 *   outline/volume-01.md        -> outline/volume-01.json        (volume-outline, id "1")
 *   outline/chapter-001.md      -> outline/chapter-001.json      (chapter-card, id "1")
 *   outline/storyboard-001.md   -> outline/scene-plan-001.json   (scene-plan, id "1")
 *
 * 場景計畫（scene-plan）有自己的輸出檔名，不借用分鏡（storyboard）的名字：分鏡是
 * director 的來源文件（outline/storyboard-001.json），場景計畫是另一回事。舊的
 * `.md` 名字仍然是讀取來源，但寫出的 JSON 一律是 scene-plan-{NNN}.json；旧的
 * outline/storyboard-001.json（scene-plan）不做相容讀取，也不自動遷移。
 *
 * The Markdown body is preserved verbatim in `body`; sections stay empty
 * until a structure pass runs. The .md file is never changed or deleted.
 * An existing JSON file is never overwritten unless it is identical
 * (unchanged) or --force is given (update).
 *
 * 章卡的章級規劃欄位（章名、字數範圍與口徑、停筆點、鉤子、階段、備註、審核、出場名單）不留在
 * 章卡：遷移把它們寫進 `outline/chapter-cuts.json` 裡那一章的切點列（`cut-NNN`）。只有章卡真的被
 * 遷移或結構化時才會動那份表；表已存在就合併同一章那一列，`revision`、`cut_slug` 與 `status` 沿用現值。
 *
 * CLI:
 *   node outline_migrate.js migrate --book <dir> [--apply] [--force] [--json]
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const layoutModule = require('./layout.js');

const SCHEMA = 'story-outline-migrate/v1';

class OutlineMigrateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OutlineMigrateError';
  }
}

class UsageError extends OutlineMigrateError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pad(value, width) {
  return String(value).padStart(width, '0');
}

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new OutlineMigrateError('書目錄不存在：' + root);
  return root;
}

const KINDS = [
  {
    kind: 'book-outline',
    singleton: true,
    patterns: [/^outline\.md$/u, /^大綱\.md$/u, /^大纲\.md$/u],
    file: () => 'outline',
  },
  {
    kind: 'volume-outline',
    patterns: [/^volume-(\d{1,3})\.md$/u, /^卷綱_第(\d{1,3})卷\.md$/u, /^卷纲_第(\d{1,3})卷\.md$/u],
    file: (number) => 'volume-' + pad(number, 2),
  },
  {
    kind: 'chapter-card',
    patterns: [/^chapter-(\d{1,4})\.md$/u, /^細綱_第(\d{1,4})章\.md$/u, /^细纲_第(\d{1,4})章\.md$/u],
    file: (number) => 'chapter-' + pad(number, 3),
  },
  {
    kind: 'scene-plan',
    // 舊 `.md` 檔名照舊讀（那些書裡的分鏡草稿就是這樣檔名），但寫出的 JSON 用自己的名字。
    patterns: [/^storyboard-(\d{1,4})\.md$/u, /^分鏡_第(\d{1,4})章\.md$/u, /^分镜_第(\d{1,4})章\.md$/u],
    file: (number) => 'scene-plan-' + pad(number, 3),
  },
];

/** Match one outline Markdown name to its kind, id and canonical JSON stem. */
function matchKind(name) {
  for (const entry of KINDS) {
    for (const pattern of entry.patterns) {
      const match = pattern.exec(name);
      if (!match) continue;
      if (entry.singleton) return { kind: entry.kind, id: null, file: entry.file() };
      const number = Number(match[1]);
      if (!Number.isInteger(number) || number < 1) return undefined;
      return { kind: entry.kind, id: String(number), file: entry.file(number) };
    }
  }
  return undefined;
}

/** Plan or apply the Markdown -> JSON migration. Returns one row per document. */
function migrateOutline(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const dir = layout.dir('outline');
  if (!isDir(dir)) return [];
  const rows = [];
  const names = fs.readdirSync(dir)
    .filter((name) => name.endsWith('.md') && isFile(path.join(dir, name)))
    .sort((left, right) => left.localeCompare(right));
  const context = { characters: characterNames(layout) };
  for (const name of names) {
    const match = matchKind(name);
    if (!match) continue;
    const source = path.join(dir, name);
    const target = path.join(dir, match.file + '.json');
    let document = { schema_version: 1, kind: match.kind, id: match.id, md_body: fs.readFileSync(source, 'utf8'), sections: {} };
    const structure = OUTLINE_STRUCTURERS[match.kind];
    let chapterCut = null;
    if (structure !== undefined) {
      // 一次做完：段落直接在記憶體裡從原始 Markdown 拆出，拆不到的收進 sections.notes，不落地 md_body。
      document = structure(document, context);
      // 章卡的切點欄位不寫進章卡：它們屬那一章的切點列，另一檔。
      if (match.kind === 'chapter-card') chapterCut = takeChapterCut(document);
      // 防禦性不變量：結構函式都該把拆不到的收進 notes，所以 md_body 不該還有東西。
      const remainder = typeof document.md_body === 'string' ? document.md_body : '';
      if (remainder.trim() !== '') {
        throw new OutlineMigrateError('Markdown 有映射不到段落的內容，拒絕寫入：' + layout.rel(source)
          + ' 剩下：' + JSON.stringify(remainder.trim().slice(0, 80)));
      }
      delete document.md_body;
    }
    const targetText = JSON.stringify(document, null, 2) + '\n';
    let action = 'create';
    if (isFile(target)) action = fs.readFileSync(target, 'utf8') === targetText ? 'unchanged' : 'conflict';
    if (action === 'conflict' && options.force === true) action = 'update';
    const writes = action === 'create' || action === 'update';
    if (options.apply === true && writes) {
      fsSafe.writeAtomic(target, targetText);
    }
    const row = {
      kind: match.kind,
      id: match.id,
      from: layout.rel(source),
      to: layout.rel(target),
      action,
    };
    // 只有章卡真的被遷移時才動切點表；其他 kind 沒有章級欄位可搬。
    if (match.kind === 'chapter-card' && writes) {
      const cuts = writeChapterCuts(layout, Number(match.id), chapterCut, document.sections?.beats, options);
      if (!cuts.skipped) row.cutFile = cuts.path;
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Structure pass: Markdown body -> declared sections.
// ---------------------------------------------------------------------------

const MIGRATION_MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'migration-map.json'), 'utf8'));

function aliasesFor(entry) {
  const aliases = {};
  for (const [source, target] of Object.entries(entry?.headings ?? {})) (aliases[target] ??= []).push(source);
  return aliases;
}

const VOLUME_ALIASES = aliasesFor(MIGRATION_MAP.outline?.['volume-outline']);

function headingKey(heading) {
  return String(heading).replace(/[（(].*$/u, '').trim().toLowerCase();
}

function volumeSectionKey(name) {
  const key = headingKey(name);
  for (const [id, names] of Object.entries(VOLUME_ALIASES)) {
    if (names.some((candidate) => candidate.toLowerCase() === key)) return id;
  }
  return null;
}

function splitMarkdownSections(body) {
  const sections = [];
  let current = { heading: null, lines: [] };
  for (const line of String(body).split(/\r?\n/u)) {
    const match = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (match) {
      if (current.heading !== null || current.lines.some((item) => item.trim())) sections.push(current);
      current = { heading: match[1].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading !== null || current.lines.some((item) => item.trim())) sections.push(current);
  return sections;
}

function sectionText(section) {
  return section.lines.join('\n').trim();
}

/**
 * 章卡與切點的分界。這一章要寫多長、寫到哪裡收、留什麼鉤子、誰出場、章名與備註，都是「這一章的視圖」，
 * 也就是 outline/chapter-cuts.json 裡那一刀的欄位；章卡只留這一章的敘事結構（目標、節拍、情緒、伏筆、
 * 關鍵事件、成人向記錄與分鏡戳記）。兩組欄位名在这里列一次：解析照舊寫進 sections，輸出前照它分邊。
 */
const CUT_LEVEL_FIELDS = Object.freeze(['title', 'word_range', 'word_basis', 'stop_point', 'hook', 'stage', 'notes', 'review_id', 'cast']);
const CARD_LEVEL_FIELDS = Object.freeze(['summary', 'goal', 'beats', 'triggers_before', 'triggers_after', 'emotion', 'foreshadow', 'core_events', 'intimate', 'storyboard']);
/** 章名在切點表叫 display_name：顯示用名字從來不是身分（cut_slug 才是）。 */
const CUT_RENAMED = Object.freeze({ title: 'display_name' });
/** 切點一列的欄位順序；合併既有列時也照這個順序輸出，重跑不會換序。 */
const CUT_ROW_ORDER = Object.freeze(['cut_slug', 'chapter', 'beat_ids', 'status', 'display_name', 'prose_path', 'storyboard', 'cast', 'word_range', 'word_basis', 'stop_point', 'hook', 'stage', 'notes', 'review_id']);
const CUTS_FILE = 'chapter-cuts.json';
/** structureChapterCard 把分出來的切點欄位暫存在這個鍵上；寫章卡前一律由 takeChapterCut 取走。 */
const CUT_KEY = 'chapter_cut';

/**
 * Split a chapter-card `sections` object into what stays on the card and what belongs to the
 * chapter's cut. Only the two field sets above decide the side; anything else (a hand-written key)
 * stays on the card, because inventing a cut field here would be a second contract.
 */
function splitCardSections(sections) {
  const card = {};
  const cut = {};
  for (const [key, value] of Object.entries(sections ?? {})) {
    const side = CUT_LEVEL_FIELDS.includes(key) ? cut : card;
    side[CUT_RENAMED[key] ?? key] = value;
  }
  return { card, cut };
}

/** Move the cut-level fields off a chapter-card document; the split part rides in CUT_KEY. */
function splitOffCardCut(document) {
  const { card, cut } = splitCardSections(document.sections);
  const next = { ...document, sections: card };
  if (Object.keys(cut).length > 0) next[CUT_KEY] = cut;
  return next;
}

/** Take the split-out cut off a structured chapter-card document, so it never lands in the card JSON. */
function takeChapterCut(document) {
  const cut = document[CUT_KEY];
  delete document[CUT_KEY];
  return isObject(cut) && Object.keys(cut).length > 0 ? cut : null;
}

/**
 * The chapter's root beat ids. A card migrated from Markdown carries no beat id, so the id is minted
 * from the beat's order in the chapter (`beat-01`, …); a card that already carries `serial_id` keeps
 * it, because those ids are what the 正本 and the cut table already point at.
 * 注意：鑄出来的 id 是以單一章為範圍的，兩章都從 beat-01 開始會跨章同名。切點表的契約是「每個 root
 * beat 最多一個主章」，所以真正的 id 要由細綱（正本）那側決定；這裡只做遷移用的佔位。
 */
function cutBeatIds(beats) {
  const ids = [];
  for (const [index, beat] of (Array.isArray(beats) ? beats : []).entries()) {
    const id = isObject(beat) && typeof beat.serial_id === 'string' ? beat.serial_id.trim() : '';
    const minted = id !== '' ? id : 'beat-' + pad(index + 1, 2);
    if (!ids.includes(minted)) ids.push(minted);
  }
  return ids;
}

/**
 * Merge this chapter's cut row into outline/chapter-cuts.json: the file's `revision` and each row's
 * `cut_slug` and `status` are already-written decisions, so they stay; only the fields this migration
 * owns are set. Rows stay ordered by chapter. A chapter with nothing to move and no row of its own
 * writes nothing at all: an empty cut row would be a row no reader asked for. Without apply nothing
 * is written.
 */
function writeChapterCuts(layout, chapter, cut, beats, options = {}) {
  const file = path.join(layout.dir('outline'), CUTS_FILE);
  let existing = null;
  if (isFile(file)) {
    try {
      existing = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new OutlineMigrateError('切點表不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
  }
  const rows = (isObject(existing) && Array.isArray(existing.cuts) ? existing.cuts : []).filter(isObject);
  const at = rows.findIndex((row) => Number(row.chapter) === chapter);
  const beatIds = cutBeatIds(beats);
  const rel = layout.rel(file);
  if (at < 0 && Object.keys(cut ?? {}).length === 0 && beatIds.length === 0) {
    return { path: rel, changed: false, skipped: true };
  }
  const merged = at < 0 ? { cut_slug: 'cut-' + pad(chapter, 3), chapter, status: 'draft' } : { ...rows[at] };
  for (const [key, value] of Object.entries(cut ?? {})) merged[key] = value;
  merged.chapter = chapter;
  merged.beat_ids = beatIds;
  const row = {};
  for (const key of CUT_ROW_ORDER) if (merged[key] !== undefined) row[key] = merged[key];
  for (const [key, value] of Object.entries(merged)) if (row[key] === undefined) row[key] = value;
  if (at < 0) rows.push(row);
  else rows[at] = row;
  rows.sort((left, right) => Number(left.chapter) - Number(right.chapter));

  const document = {};
  document.schema_version = 1;
  document.kind = 'chapter-cuts';
  if (isObject(existing) && existing.id !== undefined) document.id = existing.id;
  document.revision = isObject(existing) && Number.isInteger(existing.revision) ? existing.revision : 0;
  document.cuts = rows;

  const text = JSON.stringify(document, null, 2) + '\n';
  const changed = !isFile(file) || fs.readFileSync(file, 'utf8') !== text;
  if (options.apply === true && changed) fsSafe.writeAtomic(file, text);
  return { path: rel, changed, row };
}

/** Put text that maps to no section into sections.notes; the raw Markdown body never stays on disk. */
function keepAsNotes(next, rest) {
  delete next.md_body;
  if (!rest) return next;
  const previous = typeof next.sections.notes?.text === 'string' && next.sections.notes.text.trim()
    ? next.sections.notes.text.trim() + '\n\n'
    : '';
  next.sections.notes = { text: (previous + rest).trim() };
  return next;
}

/** Map volume headings and table rows into sections; unmapped lines go to notes. */
function structureVolume(document, context = {}) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = { ...(document.sections ?? {}) };
  // Legacy JSON key: key points stored `chapter`; the schema now calls it `chapter_ref`.
  if (Array.isArray(sections.key_points)) {
    sections.key_points = sections.key_points.map((point) => {
      if (!isObject(point) || point.chapter_ref !== undefined || point.chapter === undefined) return point;
      const { chapter, ...rest } = point;
      return { ...rest, chapter_ref: chapter };
    });
  }
  const remainder = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const text = sectionText(section);
    const direct = section.heading === null ? null : volumeSectionKey(section.heading);
    if (direct !== null && text) {
      sections[direct] = sections[direct] ? sections[direct] + '\n\n' + text : text;
      continue;
    }
    const leftover = [];
    let block = [];
    const flush = () => {
      if (block.length === 0) return;
      const rows = tableRows(block);
      const header = rows[0] ?? [];
      const column = (...names) => header.findIndex((cell) => names.some((name) => headingKey(cell) === headingKey(name)));
      let handled = false;
      const plotColumn = column('关键情节', '關鍵情節', '情节', '情節');
      if (plotColumn >= 0) {
        const position = column('归一化位置', '正規化位置', '位置');
        const chapter = column('本卷章', '卷章', '章節');
        const type = column('类型', '類型');
        const points = rows.slice(1).map((row) => ({
          position: position < 0 ? '' : row[position] ?? '',
          chapter_ref: chapter < 0 ? '' : row[chapter] ?? '',
          plot: row[plotColumn] ?? '',
          type: type < 0 ? '' : row[type] ?? '',
        })).filter((point) => point.plot);
        if (points.length) {
          sections.key_points = [...(sections.key_points ?? []), ...points];
          const listed = points.map((point) => [point.chapter_ref, point.plot].filter(Boolean).join('：')).join('\n');
          sections.chapter_list = sections.chapter_list ? sections.chapter_list + '\n' + listed : listed;
          handled = true;
        }
      }
      const pressureChapter = column('章');
      const pressureLevel = column('压力级', '壓力級');
      if (!handled && pressureChapter >= 0 && pressureLevel >= 0) {
        const role = column('章节定位', '章節定位');
        const intensity = column('情绪强度', '情緒強度');
        const note = column('说明', '說明');
        const pressureRows = rows.slice(1).map((row) => ({
          chapter: Number(row[pressureChapter]),
          role: role < 0 ? '' : row[role] ?? '',
          pressure: Number(row[pressureLevel]) || 0,
          intensity: intensity < 0 ? 0 : Number(row[intensity]) || 0,
          note: note < 0 ? '' : row[note] ?? '',
        })).filter((row) => Number.isInteger(row.chapter) && row.chapter > 0);
        if (pressureRows.length) {
          sections.chapter_pressure = [...(sections.chapter_pressure ?? []), ...pressureRows];
          handled = true;
        }
      }
      const stageColumn = column('階段', '阶段');
      const arcChapterColumn = column('章節', '章节');
      if (!handled && stageColumn >= 0 && arcChapterColumn >= 0) {
        const stateColumn = column('狀態', '状态');
        const stages = rows.slice(1).map((row) => ({
          stage: row[stageColumn] ?? '',
          state: stateColumn < 0 ? '' : row[stateColumn] ?? '',
          chapters: row[arcChapterColumn] ?? '',
        })).filter((stage) => stage.stage);
        if (stages.length) {
          const arc = { character_id: null, stages };
          sections.character_arcs = [...(sections.character_arcs ?? []), arc];
          handled = true;
        }
      }
      const promiseColumn = column('伏筆 ID', '伏笔 ID', '伏筆', '伏笔');      if (!handled && promiseColumn >= 0) {
        const summaryColumn = column('內容摘要', '内容摘要', '摘要');
        const priorityColumn = column('優先級', '优先级');
        const plannedColumn = column('預計回收時機', '预计回收时机', '回收時機');
        const payoffs = rows.slice(1).map((row) => ({
          promise_id: row[promiseColumn] ?? '',
          summary: summaryColumn < 0 ? '' : row[summaryColumn] ?? '',
          priority: priorityColumn < 0 ? '' : row[priorityColumn] ?? '',
          planned_at: plannedColumn < 0 ? '' : row[plannedColumn] ?? '',
        })).filter((item) => item.promise_id);
        if (payoffs.length) {
          sections.foreshadow_payoffs = [...(sections.foreshadow_payoffs ?? []), ...payoffs];
          handled = true;
        }
      }
      if (!handled && rows.length > 1 && rows[0].length === 5 && /第\s*\d/u.test(rows[0][1] ?? '')) {
        sections.payoff_cycles = [...(sections.payoff_cycles ?? []), ...rows.map((row) => ({
          cycle: row[0] ?? '',
          chapters: row[1] ?? '',
          trigger: row[2] ?? '',
          chain: row[3] ?? '',
          kind: row[4] ?? '',
        }))];
        handled = true;
      }
      if (!handled) {
        for (const line of block) {
          const match = /^\s*\|(.+)\|\s*$/u.exec(line);
          if (!match) {
            leftover.push(line);
            continue;
          }
          const cells = match[1].split('|').map((cell) => cell.trim());
          if (cells.every((cell) => cell === '' || /^:?-{2,}:?$/u.test(cell))) continue;
          const key = volumeSectionKey(cells[0]);
          const value = cells.slice(1).join('｜').trim();
          if (key !== null && value) sections[key] = value;
          else leftover.push(line);
        }
      }
      block = [];
    };
    for (const line of section.lines) {
      if (/^\s*\|.*\|\s*$/u.test(line)) {
        block.push(line);
        continue;
      }
      flush();
      if (line.trim()) leftover.push(line);
    }
    flush();
    if (leftover.length) remainder.push(leftover.join('\n'));
  }
  const kept = [];
  let collecting = null;
  for (const line of remainder.flatMap((entry) => entry.split('\n'))) {
    const arcDirection = /^\*\*(本卷弧線方向|本卷弧线方向|本卷功能)\*\*\s*[：:]\s*(.+)$/u.exec(line);
    if (arcDirection) {
      (sections.arc_directions ??= []).push(arcDirection[2].trim());
      continue;
    }
    if (line.trim() === '---' || /^\|\s*(?:項目|项目)\s*\|\s*(?:內容|内容)\s*\|$/u.test(line.trim())) continue;
    if (/^(占比|風險標記|风险标记|題材|题材)/u.test(line) || /^>\s*注[：:]/u.test(line)
      || /^(無對標|无对标|以下伏筆|以下伏笔)/u.test(line)) {
      sections.balance = sections.balance ? sections.balance + '\n' + line : line;
      continue;
    }
    const planEntry = /^- \*\*(第[^*]+章)\*\*\s*[：:]\s*(.+)$/u.exec(line);
    if (planEntry) {
      const plan = { ...(sections.next_volume_plan ?? {}) };
      plan.entries = [...(plan.entries ?? []), { chapters: planEntry[1].trim(), summary: planEntry[2].trim() }];
      sections.next_volume_plan = plan;
      continue;
    }
    const planNote = /^>\s*((?:候選|候选).+)$/u.exec(line);
    if (planNote) {
      sections.next_volume_plan = { ...(sections.next_volume_plan ?? {}), note: planNote[1].trim() };
      continue;
    }
    const bold = /^\*\*(.+?)\*\*[：:]\s*(.*)$/u.exec(line)
      ?? /^\*\*(.+?)[：:]\s*(.*?)\*\*\s*$/u.exec(line);
    if (bold) {
      collecting = volumeSectionKey(bold[1]);
      const value = bold[2].trim();
      if (collecting !== null && value) {
        sections[collecting] = sections[collecting] ? sections[collecting] + '\n\n' + value : value;
      }
      if (collecting !== null) continue;
    }
    if (line.trim().startsWith('|') || line.trim() === '---') collecting = null;
    if (collecting !== null && line.trim()) {
      sections[collecting] = sections[collecting] ? sections[collecting] + '\n' + line : line;
      continue;
    }
    kept.push(line);
  }
  const next = { ...document, sections };
  return keepAsNotes(next, kept.join('\n').trim());
}

function tableRows(lines) {
  const rows = [];
  for (const line of lines) {
    const match = /^\s*\|(.+)\|\s*$/u.exec(line);
    if (!match) continue;
    const cells = match[1].split('|').map((cell) => cell.trim());
    if (cells.every((cell) => cell === '' || /^:?-{2,}:?$/u.test(cell))) continue;
    rows.push(cells);
  }
  return rows;
}

function bulletLines(lines) {
  return lines.map((line) => /^\s*[-*]\s*(.+)$/u.exec(line)?.[1].trim()).filter(Boolean);
}

/**
 * cast 是角色清單，不是自由文字：每一筆都是 core 的 `CharacterRef`（`character:<id>`，id 段與
 * `Ref` 相同，所以真實書裡的中文條目名照樣合格），
 * 與場景計畫的 viewpoint_id、分鏡場景的 present_ids 用同一種邏輯身分，兩邊的名單才能比對。
 * 來源已經帶前綴時不重複加，所以重跑不會變成 character:character:。
 */
function characterRef(name) {
  const value = String(name).trim();
  if (!value) return null;
  return value.startsWith('character:') ? value : 'character:' + value;
}

function characterRefs(names) {
  return names.map(characterRef).filter(Boolean);
}

function firstLine(text) {
  return text.split(/\r?\n/u).find((line) => line.trim())?.trim() ?? '';
}

function characterNames(layout) {
  const dir = layout.dir('settings.characters');
  if (!isDir(dir)) return new Set();
  return new Set(fs.readdirSync(dir)
    .filter((name) => name.endsWith('.md') || name.endsWith('.json'))
    .map((name) => name.replace(/\.(md|json)$/u, '')));
}

const BOOK_ALIASES = aliasesFor(MIGRATION_MAP.outline?.['book-outline']);

const CARD_ALIASES = aliasesFor(MIGRATION_MAP.outline?.['chapter-card']);

const SCENE_ALIASES = aliasesFor(MIGRATION_MAP.outline?.['scene-plan']);

function aliasedKey(aliases, heading) {
  const key = headingKey(heading);
  for (const [id, names] of Object.entries(aliases)) {
    if (names.some((candidate) => candidate.toLowerCase() === key)) return id;
  }
  return null;
}

function labelNumber(value) {
  if (/^\d+$/u.test(value)) return Number(value);
  const digits = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (value === '十') return 10;
  const ten = value.indexOf('十');
  if (ten >= 0) {
    const before = ten === 0 ? 1 : digits[value[ten - 1]];
    const after = ten === value.length - 1 ? 0 : digits[value[ten + 1]];
    return before * 10 + after;
  }
  return digits[value];
}

function structureBookOutline(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = { ...(document.sections ?? {}) };
  const remainder = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : aliasedKey(BOOK_ALIASES, section.heading);
    const text = sectionText(section);
    const volumeHeading = section.heading === null ? null : /^第\s*([一二三四五六七八九十百\d]+)\s*卷\s*[：:]\s*(.+)$/u.exec(section.heading);
    if (volumeHeading) {
      (sections.volumes ??= []).push({
        number: labelNumber(volumeHeading[1]),
        title: volumeHeading[2].trim(),
        premise: text,
        chapter_range: '',
      });
    } else if (key === 'title' && section.heading !== null) {
      sections.title = section.heading;
    } else if (key === 'summary' && text) {
      sections.summary = text;
    } else if (key === 'rhythm' && text) {
      sections.rhythm = text;
    } else if (key === 'lines') {
      const lines = tableRows(section.lines)
        .filter((row) => row[0] && row[0] !== '線' && row[0] !== '线')
        .map((row) => ({ id: row[0], text: row[1] ?? '', function: row[2] ?? '' }));
      if (lines.length) sections.lines = lines;
    } else if (key === 'notes' && text) {
      sections.notes = { ...(sections.notes ?? {}), text };
    } else if (key === 'threads') {
      const threads = bulletLines(section.lines).map((line, index) => {
        const idMatch = /^([A-Za-z]\d+)\s*[：:]\s*(.+)$/u.exec(line);
        const rest = idMatch ? idMatch[2] : line;
        const id = idMatch ? idMatch[1] : 'P' + String(index + 1).padStart(2, '0');
        const [promise, payoff] = rest.split(/[｜|：:]/u).map((part) => part.trim());
        return { id, promise, payoff };
      }).filter((thread) => thread.promise);
      if (threads.length) sections.threads = threads;
    } else if (key === 'volumes') {
      const volumes = [];
      for (const row of tableRows(section.lines)) {
        const number = Number(row[0]);
        if (!Number.isInteger(number) || number < 1 || !row[1]) continue;
        volumes.push({ number, title: row[1], premise: row[2] ?? '', chapter_range: row[3] ?? '' });
      }
      if (volumes.length) sections.volumes = volumes;
    } else if (text) {
      remainder.push(section.heading === null ? text : '## ' + section.heading + '\n' + text);
    }
  }
  const next = { ...document, sections };
  return keepAsNotes(next, remainder.join('\n\n').trim());
}

function absorbCardLine(line, sections) {
  const top = /^- ([^：:]+)：\s*(.*)$/u.exec(line);
  if (top === null) return false;
  const key = aliasedKey(CARD_ALIASES, top[1]);
  const value = top[2].trim();
  if (key === 'goal') {
    if (value) sections.goal = value;
  } else if (key === 'emotion_start') {
    if (value) sections.emotion = { ...(sections.emotion ?? {}), start: value };
  } else if (key === 'emotion_end') {
    if (value) sections.emotion = { ...(sections.emotion ?? {}), end: value };
  } else if (key === 'foreshadow_hold') {
    if (value) (sections.foreshadow ??= []).push({ move: 'hold', note: value });
  } else if (key === 'stop_point') {
    if (value) sections.stop_point = value;
  } else if (key === 'stage') {
    if (value) sections.stage = value;
  } else if (key === 'word_basis') {
    if (value) sections.word_basis = value;
  } else if (key === 'cast') {
    if (value) sections.cast = [...(sections.cast ?? []), ...characterRefs(value.split(/[、,，]/u))];
  } else if (key === 'word_range') {
    const range = /(\d+)\s*[-–~到]\s*(\d+)/u.exec(value);
    const single = /(\d+)/u.exec(value);
    if (range) sections.word_range = { min: Number(range[1]), max: Number(range[2]) };
    else if (single) sections.word_range = { min: Number(single[1]), max: Number(single[1]) };
  } else {
    return false;
  }
  return true;
}

/**
 * Structure one chapter outline Markdown into a chapter-card. The card keeps its own narrative
 * structure; the chapter-level planning fields are split off onto the cut (see CUT_LEVEL_FIELDS),
 * and travel in `chapter_cut` for the caller to merge into outline/chapter-cuts.json.
 */
function structureChapterCard(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return splitOffCardCut(document);
  const sections = { ...(document.sections ?? {}) };
  const remainder = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const chapterTitle = section.heading === null ? null : /^第\s*\d+\s*章\s*[：:]\s*(.+)$/u.exec(section.heading);
    if (chapterTitle) {
      sections.title = chapterTitle[1].trim();
      continue;
    }
    const key = section.heading === null ? null : aliasedKey(CARD_ALIASES, section.heading);
    const text = sectionText(section);
    if (key === 'summary' && text) {
      sections.summary = text;
    } else if (key === 'goal' && text) {
      sections.goal = text;
    } else if (key === 'beats') {
      const beats = bulletLines(section.lines).map((line) => {
        const is_turn = /[\[（(]轉[\]）)]/u.test(line);
        return { beat: line.replace(/[\[（(]轉[\]）)]/u, '').trim(), is_turn };
      }).filter((beat) => beat.beat);
      if (beats.length) (sections.beats ??= []).push(...beats);
    } else if (key === 'emotion' && text) {
      sections.emotion = { ...(sections.emotion ?? {}), start: firstLine(text) };
    } else if (key === 'emotion_start' && text) {
      sections.emotion = { ...(sections.emotion ?? {}), start: text };
    } else if (key === 'emotion_end' && text) {
      sections.emotion = { ...(sections.emotion ?? {}), end: text };
    } else if (key === 'foreshadow_hold' && text) {
      (sections.foreshadow ??= []).push({ move: 'hold', note: text });
    } else if (key === 'foreshadow') {
      const moves = [];
      for (const line of bulletLines(section.lines)) {
        const match = /^([A-Za-z]\d+)\s*[：: ]\s*(.+)$/u.exec(line);
        const action = match === null ? null : { 埋: 'plant', 推進: 'advance', 回收: 'payoff', 放棄: 'abandon' }[match[2].trim()[0]];
        if (match && action) moves.push({ promise_id: match[1], move: action, note: match[2].trim() });
        else remainder.push(line);
      }
      if (moves.length) sections.foreshadow = moves;
    } else if (key === 'word_range' && text) {
      const range = /(\d+)\s*[-–~到]\s*(\d+)/u.exec(text);
      const single = /(\d+)/u.exec(text);
      if (range) sections.word_range = { min: Number(range[1]), max: Number(range[2]) };
      else if (single) sections.word_range = { min: Number(single[1]), max: Number(single[1]) };
      else remainder.push('## ' + section.heading + '\n' + text);
    } else if (key === 'stop_point' && text) {
      sections.stop_point = text;
    } else if (key === 'hook' && text) {
      sections.hook = text;
    } else if (key === 'stage' && text) {
      sections.stage = text;
    } else if (key === 'word_basis' && text) {
      sections.word_basis = text;
    } else if (key === 'core_events') {
      const events = bulletLines(section.lines);
      sections.core_events = events.length ? events : (text ? [text] : []);
    } else if (key === 'cast') {
      const cast = characterRefs(bulletLines(section.lines));
      if (cast.length) sections.cast = [...(sections.cast ?? []), ...cast];
      else if (text) sections.cast = [...(sections.cast ?? []), ...characterRefs(text.split(/[、,，]/u))];
    } else if (text) {
      remainder.push(section.heading === null ? text : '## ' + section.heading + '\n' + text);
    }
  }
  const leftover = [];
  let collecting = null;
  for (const line of remainder.flatMap((entry) => entry.split('\n'))) {
    const top = /^- ([^：:]+)：\s*(.*)$/u.exec(line);
    if (top) {
      collecting = null;
      if (aliasedKey(CARD_ALIASES, top[1]) === 'core_events') {
        if (top[2].trim()) (sections.core_events ??= []).push(top[2].trim());
        collecting = 'core_events';
        continue;
      }
      if (absorbCardLine(line, sections)) continue;
    }
    const indented = /^\s+-\s*(.+)$/u.exec(line);
    if (collecting === 'core_events' && indented) {
      (sections.core_events ??= []).push(indented[1].trim());
      continue;
    }
    if (line.trim()) leftover.push(line);
  }
  const next = { ...document, sections };
  // notes 是切點的欄位：keepAsNotes 先收進 sections.notes，再由分邊交給切點那一列。
  return splitOffCardCut(keepAsNotes(next, leftover.join('\n\n').trim()));
}

function structureScenePlan(document, context) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = { ...(document.sections ?? {}) };
  const remainder = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : aliasedKey(SCENE_ALIASES, section.heading);
    const text = sectionText(section);
    if (key === 'scenes') {
      const scenes = [];
      for (const line of bulletLines(section.lines)) {
        const match = /^(.+?)\s*[：:]\s*(.+)$/u.exec(line);
        if (match && context.characters.has(match[1].trim())) {
          scenes.push({ viewpoint_id: 'character:' + match[1].trim(), want: match[2].trim() });
        } else {
          remainder.push(line);
        }
      }
      if (scenes.length) sections.scenes = scenes;
    } else if (key === 'reveal_order') {
      const order = bulletLines(section.lines);
      if (order.length) sections.reveal_order = order;
    } else if (key === 'sound' && text) {
      sections.sound = text;
    } else if (text) {
      remainder.push(section.heading === null ? text : '## ' + section.heading + '\n' + text);
    }
  }
  const next = { ...document, sections };
  return keepAsNotes(next, remainder.join('\n\n').trim());
}

const OUTLINE_FILES = {
  'book-outline': { singleton: true, file: () => 'outline.json' },
  'volume-outline': { file: (id) => 'volume-' + pad(Number(id), 2) + '.json' },
  'chapter-card': { file: (id) => 'chapter-' + pad(Number(id), 3) + '.json' },
  'scene-plan': { file: (id) => 'scene-plan-' + pad(Number(id), 3) + '.json' },
};

const OUTLINE_STRUCTURERS = {
  'book-outline': structureBookOutline,
  'volume-outline': structureVolume,
  'chapter-card': structureChapterCard,
  'scene-plan': structureScenePlan,
};

/** Structure migrated outline JSON documents for the named targets. */
function structureOutline(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const targets = Array.isArray(options.targets) ? options.targets : options.target ? [options.target] : [];
  if (targets.length === 0) throw new UsageError('缺少 --target');
  const context = { characters: characterNames(layout) };
  const rows = [];
  for (const raw of targets) {
    const target = String(raw);
    const colon = target.indexOf(':');
    const kind = colon < 0 ? target : target.slice(0, colon);
    const id = colon < 0 ? null : target.slice(colon + 1);
    const spec = OUTLINE_FILES[kind];
    if (!spec || (!spec.singleton && (id === null || !/^\d+$/u.test(id)))) {
      rows.push({ target, action: 'unsupported' });
      continue;
    }
    const file = path.join(layout.dir('outline'), spec.file(id));
    if (!isFile(file)) {
      rows.push({ target, action: 'missing', path: layout.rel(file) });
      continue;
    }
    let document;
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new OutlineMigrateError('大綱文件不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    if (!isObject(document) || document.kind !== kind) {
      rows.push({ target, action: 'unsupported', path: layout.rel(file) });
      continue;
    }
    const structured = OUTLINE_STRUCTURERS[kind](document, context);
    const chapterCut = kind === 'chapter-card' ? takeChapterCut(structured) : null;
    const text = JSON.stringify(structured, null, 2) + '\n';
    const changed = fs.readFileSync(file, 'utf8') !== text;
    if (options.apply === true && changed) fsSafe.writeAtomic(file, text);
    const row = { target, action: changed ? 'structured' : 'unchanged', path: layout.rel(file) };
    // 章卡被結構化，章級欄位就搬到那一章的切點列；沒有別的道理讓它留在章卡。
    if (kind === 'chapter-card' && changed) {
      const cuts = writeChapterCuts(layout, Number(id), chapterCut, structured.sections?.beats, options);
      if (!cuts.skipped) row.cutFile = cuts.path;
    }
    rows.push(row);
  }
  return rows;
}

function parseArgs(argv) {
  const options = { json: false, help: false, positional: [], values: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === 'json') {
      options.json = true;
      continue;
    }
    if (name === 'help') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      options.values[name] = next;
      index += 1;
    } else {
      options.values[name] = true;
    }
  }
  return options;
}

function requiredOption(options, name) {
  const value = options.values[name];
  if (typeof value !== 'string') throw new UsageError('缺少 --' + name);
  return value;
}

const USAGE = [
  '用法：',
  '  node outline_migrate.js migrate   --book <dir> [--apply] [--force] [--json]',
  '  node outline_migrate.js structure --book <dir> --target <kind:id> [--apply] [--json]',
].join('\n');

/** A migrated chapter card also moves its chapter-level fields onto that chapter's cut row. */
function cutNote(row) {
  return row.cutFile ? '  切點表：' + row.cutFile : '';
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const command = options.positional[0];
  if (!command) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  try {
    if (command === 'migrate') {
      const rows = migrateOutline(requiredOption(options, 'book'), {
        apply: options.values.apply === true,
        force: options.values.force === true,
      });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: SCHEMA, rows }, null, 2) + '\n');
      } else if (!rows.length) {
        process.stdout.write('（沒有可遷移的大綱 Markdown）\n');
      } else {
        for (const row of rows) {
          process.stdout.write(row.action + '  ' + row.kind + (row.id === null ? '' : ':' + row.id) + '  ' + row.to + cutNote(row) + '\n');
        }
      }
      return 0;
    }
    if (command === 'structure') {
      const rows = structureOutline(requiredOption(options, 'book'), {
        target: requiredOption(options, 'target'),
        apply: options.values.apply === true,
      });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: SCHEMA, rows }, null, 2) + '\n');
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.target + (row.path ? '  ' + row.path : '') + cutNote(row) + '\n');
      }
      return 0;
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return error instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  CARD_LEVEL_FIELDS,
  CUT_LEVEL_FIELDS,
  KINDS,
  OutlineMigrateError,
  SCHEMA,
  UsageError,
  main,
  matchKind,
  migrateOutline,
  splitCardSections,
  structureChapterCard,
  structureOutline,
};
