'use strict';

/**
 * Setting sections: read a Markdown setting body into the sections its kind
 * declares, and keep the linked review ledger in step.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const fsSafe = require('./fs-safe.js');
const reviewLedger = require('./review-ledger.js');
const { mintXTag } = require('./x-tag.js');
const { BibleError, UsageError, isFile, isObject, requireBook } = require('./bible-utils.js');
const { SCHEMA_REFS } = require('./bible-schema.js');
const { firstLine, parseFrontmatter } = require('./bible-index.js');

const REVIEW_LINKED_KINDS = ['character', 'world', 'faction', 'premise', 'synopsis', 'prose-style', 'visual-setting', 'image-prompt-set'];
const MIGRATION_MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'migration-map.json'), 'utf8'));
const SECTION_ALIASES = Object.fromEntries(Object.entries(MIGRATION_MAP.settings ?? {}).map(([kind, spec]) => {
  const aliases = {};
  for (const [source, target] of Object.entries(spec.headings ?? {})) (aliases[target] ??= []).push(source);
  return [kind, aliases];
}));
const STRUCTURE_BY_KIND = {
  character: structureCharacter,
  faction: structureFaction,
  world: structureWorld,
  premise: structurePremise,
  'prose-style': structureProseStyle,
  'relationship-map': structureRelationshipMap,
  synopsis: structureSynopsis,
  'visual-setting': structureVisualSetting,
  'image-prompt-set': structureImagePromptSet,
};


function headingKey(heading) {
  return String(heading)
    .replace(/^[一二三四五六七八九十百]+[、.．]\s*/u, '')
    .replace(/^\d+[、.．]\s*/u, '')
    .replace(/[（(].*$/u, '')
    .replace(/[：:]\s*$/u, '')
    .trim()
    .toLowerCase();
}


function sectionKey(kind, heading) {
  const key = headingKey(heading);
  for (const [id, names] of Object.entries(SECTION_ALIASES[kind] ?? {})) {
    if (names.some((name) => name.toLowerCase() === key)) return id;
  }
  return null;
}


/** Split a Markdown body by ATX headings; the prelude has heading null. */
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


function parseArcLines(lines) {
  const arc = [];
  for (const line of lines) {
    const bullet = /^\s*[-*]\s*(.+)$/u.exec(line);
    if (!bullet) continue;
    let text = bullet[1].trim();
    let chapter;
    const withChapter = /^第\s*(\d+)\s*章\s*[：:｜|]\s*(.+)$/u.exec(text);
    const afterChapter = /^(.+?)\s*[（(]第\s*(\d+)\s*章[）)]\s*$/u.exec(text);
    if (withChapter !== null) {
      chapter = Number(withChapter[1]);
      text = withChapter[2].trim();
    } else if (afterChapter !== null) {
      text = afterChapter[1].trim();
      chapter = Number(afterChapter[2]);
    }
    const parts = text.split(/\s*(?:→|->|⇒)\s*/u);
    const beat = parts[0].trim();
    const change = parts.length > 1 ? parts.slice(1).join(' → ').trim() : undefined;
    if (!beat) continue;
    arc.push({ beat, ...(chapter === undefined ? {} : { chapter }), ...(change === undefined ? {} : { change }) });
  }
  return arc;
}


/** Move a character document's body into its declared sections; unmapped text stays in notes. */
function parseFourStates(text) {
  const states = {};
  const names = { 體面: 'composed', 体面: 'composed', 裂縫: 'crack', 裂缝: 'crack', 失守: 'collapse', 事後: 'after', 事后: 'after' };
  for (const part of String(text).split(/[；;\n]/u)) {
    const match = /(體面|体面|裂縫|裂缝|失守|事後|事后)\s*[＝=：:]\s*(.+)/u.exec(part);
    if (match) states[names[match[1]]] = match[2].trim();
  }
  return states;
}


function assignField(sections, target, value) {
  const dot = target.indexOf('.');
  const section = dot < 0 ? target : target.slice(0, dot);
  const field = dot < 0 ? null : target.slice(dot + 1);
  if (field === null) {
    sections[section] = sections[section] ? sections[section] + '\n' + value : value;
    return;
  }
  if (field === 'four_states') {
    sections[section] = { ...(sections[section] ?? {}), four_states: parseFourStates(value) };
    return;
  }
  const current = sections[section];
  sections[section] = {
    ...(current !== null && typeof current === 'object' && !Array.isArray(current) ? current : {}),
    [field]: value,
  };
}


function structureCharacter(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  // Frontmatter 是身分，不是正文：先取出契約有的欄位，再從 body 拆段落。
  let mdBody = document.md_body;
  const identity = {};
  if (mdBody.startsWith('---')) {
    const parsed = parseFrontmatter(mdBody);
    mdBody = parsed.body;
    for (const key of ['name', 'origin', 'slug', 'species', 'gender']) {
      const value = parsed.data[key];
      if (typeof value === 'string' && value.trim()) identity[key] = value.trim();
    }
    if (parsed.data.age !== undefined && String(parsed.data.age).trim() !== '') {
      const age = Number(parsed.data.age);
      identity.age = Number.isFinite(age) ? age : String(parsed.data.age).trim();
    }
  }
  const sections = {};
  const fieldMap = MIGRATION_MAP.settings?.character?.fields ?? {};
  const notes = [];
  for (const section of splitMarkdownSections(mdBody)) {
    const key = section.heading === null ? null : sectionKey('character', section.heading);
    const text = sectionText(section);
    if (key === 'appearance') {
      sections.body = { summary: text };
    } else if (key === 'psyche') {
      const kept = [];
      const blocks = [];
      let current = null;
      for (const line of section.lines) {
        const labelled = /^\s*(?:[-*]\s*)?\*\*(.+?)\*\*\s*[：:]?\s*(.*)$/u.exec(line);
        if (labelled) {
          if (current) blocks.push(current);
          current = { label: labelled[1], lines: labelled[2] ? [labelled[2]] : [] };
        } else if (current) {
          current.lines.push(line);
        } else {
          blocks.push({ label: null, lines: [line] });
        }
      }
      if (current) blocks.push(current);
      for (const block of blocks) {
        const value = block.lines.join('\n').trim();
        const target = block.label === null ? null : lookup(fieldMap, headingKey(block.label));
        if (target !== null && value) assignField(sections, target, value);
        else kept.push(...(block.label === null ? block.lines : ['**' + block.label + '**', ...block.lines]));
      }
      sections.psyche = { ...(sections.psyche ?? {}), summary: kept.join('\n').trim() };
    } else if (key === 'voice') {
      sections.voice = { register: text };
    } else if (key === 'relations') {
      const ids = [...new Set(section.lines.flatMap((line) => [...line.matchAll(/\brel-\d{4}\b/gu)].map((match) => match[0])))];
      if (ids.length) sections.relations = ids;
      const rest = section.lines.filter((line) => line.trim() && !/\brel-\d{4}\b/u.test(line));
      if (rest.length) notes.push('## 關係（未解析）\n' + rest.join('\n'));
    } else if (key !== null && key.startsWith('dramaturgy_')) {
      const field = key.slice('dramaturgy_'.length);
      if (['want', 'need', 'obstacle', 'stakes', 'secret', 'wound'].includes(field)) {
        sections.dramaturgy = { ...(sections.dramaturgy ?? {}), [field]: text };
      } else {
        notes.push('## ' + section.heading + '\n' + text);
      }
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      const rest = [];
      for (const line of section.lines) {
        const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
        const field = pair === null ? null : lookup(fieldMap, headingKey(pair[1].replace(/\*\*/gu, '')));
        if (field !== null) assignField(sections, field, pair[2].trim());
        else if (line.trim()) rest.push(line);
      }
      if (rest.length) notes.push((section.heading === null ? '' : '## ' + section.heading + '\n') + rest.join('\n'));
    }
  }
  if (Object.keys(identity).length > 0) sections.identity = { ...identity, ...(sections.identity ?? {}) };
  if (sections.identity !== undefined && sections.identity.name === undefined) sections.identity.name = sections.identity.slug ?? document.id;
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


function bulletLines(lines) {
  return lines.map((line) => /^\s*[-*]\s*(.+)$/u.exec(line)?.[1].trim()).filter(Boolean);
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


function lookup(map, key) {
  for (const [source, target] of Object.entries(map ?? {})) {
    if (headingKey(source) === key) return target;
  }
  return null;
}


/** Move a faction document's body into its sections. */
function structureFaction(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('faction', section.heading);
    const text = sectionText(section);
    const list = bulletLines(section.lines);
    if (key === 'logline') {
      sections.logline = { text: firstLine(text) || text };
    } else if (key === 'identity') {
      sections.identity = { name: document.id };
      if (text) notes.push('## 身分（未解析）\n' + text);
    } else if (key === 'goals') {
      sections.goals = (list.length ? list : [text]).filter(Boolean).map((goal) => ({ goal }));
    } else if (key === 'norms') {
      // core $defs.Norm：文件內穩定 id（norm-001 起，依原文順序）加逐字 statement；同名段落相接。
      const entries = (list.length ? list : [text]).filter(Boolean);
      if (entries.length) {
        const previous = sections.norms ?? [];
        sections.norms = [...previous, ...entries.map((statement, index) => ({
          id: 'norm-' + String(previous.length + index + 1).padStart(3, '0'),
          statement,
        }))];
      }
    } else if (key === 'stance') {
      sections.stance = { reason: text };
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a world document's body into its sections. */
function structureWorld(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  let law = null;
  const ensureLaw = () => (law ??= { id: mintXTag('world.laws.id', document.id + ':law-' + ((sections.laws?.length ?? 0) + 1)), statement: '', effects: [] });
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('world', section.heading);
    const text = sectionText(section);
    const list = bulletLines(section.lines);
    if (key === 'logline') {
      sections.logline = { text: firstLine(text) || text };
    } else if (key === 'laws') {
      const laws = (list.length ? list : [text]).filter(Boolean).map((statement, index) => ({ id: mintXTag('world.laws.id', document.id + ':law-' + (index + 1)), statement }));
      if (laws.length) sections.laws = laws;
    } else if (key === 'law_statement') {
      if (text) ensureLaw().statement = text;
    } else if (key === 'law_active') {
      if (text) ensureLaw().active_from = text;
    } else if (key === 'law_expire') {
      if (text) ensureLaw().active_until = text;
    } else if (key === 'law_effect') {
      if (text) ensureLaw().effects.push(text);
    } else if (key === 'cost') {
      sections.cost = { price: text };
    } else if (key === 'reveal') {
      sections.reveal = { method: text };
    } else if (key === 'dramatic_role') {
      sections.dramatic_role = { function: text };
    } else if (key === 'mechanics') {
      if (text) (sections.mechanics ??= []).push({ id: mintXTag('world.mechanics.id', document.id + ':mechanic-' + ((sections.mechanics?.length ?? 0) + 1)), heading: section.heading ?? '', text });
    } else if (key === 'notes') {
      notes.push('## 備註\n' + text);
    } else {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (law !== null) {
    if (!law.statement) {
      law.statement = firstLine([law.active_from, law.active_until, ...law.effects].filter(Boolean).join(' ')) || document.id;
    }
    sections.laws = [...(sections.laws ?? []), law];
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a premise document's body into its sections. */
function structurePremise(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) {
    const notesText = document.sections?.notes?.text ?? '';
    if (/無外部對標|无外部对标/u.test(notesText) && document.sections?.benchmarks === undefined) {
      return { ...document, sections: { ...document.sections, benchmarks: [] } };
    }
    return document;
  }
  const sections = {};
  const notes = [];
  const fields = { '題材類型': 'genre', '题材类型': 'genre', '核心梗': 'tone', '基調': 'tone', '基调': 'tone' };
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('premise', section.heading);
    const text = sectionText(section);
    if (key === 'direction') {
      for (const line of section.lines) {
        const pair = /^\s*[-*]\s*([^：:]+)[：:]\s*(.+)$/u.exec(line);
        const field = pair === null ? null : fields[pair[1].trim()];
        if (field) sections.direction = { ...(sections.direction ?? {}), [field]: pair[2].trim() };
        else if (line.trim()) notes.push(line);
      }
    } else if (key === 'selling_points') {
      const points = bulletLines(section.lines).map((line) => ({ point: line }));
      if (points.length) sections.selling_points = points;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (key === 'benchmarks') {
      const items = bulletLines(section.lines).map((line) => {
        const pair = /^(.+?)[：:]\s*(.+)$/u.exec(line);
        return pair ? { work_id: pair[1].trim(), why: pair[2].trim() } : { work_id: line };
      });
      if (items.length) sections.benchmarks = items;
      else if (/無外部對標|无外部对标/u.test(text)) sections.benchmarks = [];
      if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (text) {
      if (/無外部對標|无外部对标/u.test(text) && sections.benchmarks === undefined) sections.benchmarks = [];
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a prose-style document's body into its sections. */
function structureProseStyle(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) {
    const notesText = document.sections?.notes?.text ?? '';
    const dash = /每千字[^。；\n]*?(\d+(?:\.\d+)?)\s*處/u.exec(notesText);
    if (dash && document.sections?.rhythm?.dash_per_1k === undefined) {
      return {
        ...document,
        sections: {
          ...document.sections,
          rhythm: { ...(document.sections?.rhythm ?? {}), dash_per_1k: Number(dash[1]) },
        },
      };
    }
    return document;
  }
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('prose-style', section.heading);
    const text = sectionText(section);
    const dash = /每千字[^。；\n]*?(\d+(?:\.\d+)?)\s*處/u.exec(text);
    if (dash) sections.rhythm = { ...(sections.rhythm ?? {}), dash_per_1k: Number(dash[1]) };
    if (key === 'voice' && text) {
      const voice = { register: text };
      if (text.includes('第三人稱') || text.includes('第三人称')) voice.person = 'third';
      else if (text.includes('第一人稱') || text.includes('第一人称')) voice.person = 'first';
      sections.voice = voice;
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a relationship-map document's body into its sections. */
function structureRelationshipMap(document) {
  const columns = MIGRATION_MAP.settings?.['relationship-map']?.columns ?? {};
  const sections = { ...(document.sections ?? {}) };
  if (Array.isArray(sections.edges)) {
    sections.edges = sections.edges.map((edge, index) => (typeof edge.id === 'string' && edge.id
      ? edge
      : { id: 'rel-' + String(index + 1).padStart(4, '0'), ...edge }));
  }
  const withoutBody = () => (JSON.stringify(sections) === JSON.stringify(document.sections)
    ? document
    : { ...document, sections });
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return withoutBody();
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('relationship-map', section.heading);
    const text = sectionText(section);
    if (key === 'edges') {
      const rows = tableRows(section.lines);
      if (rows.length >= 2) {
        const header = rows[0].map((cell) => lookup(columns, headingKey(cell)));
        for (const row of rows.slice(1)) {
          const raw = {};
          row.forEach((cell, index) => {
            const field = header[index];
            if (field) raw[field] = cell;
          });
          const from = raw.from?.trim();
          const to = raw.to?.trim();
          if (!from || !to) {
            notes.push(row.join('｜'));
            continue;
          }
          (sections.edges ??= []).push({
            id: 'rel-' + String((sections.edges?.length ?? 0) + 1).padStart(4, '0'),
            from: 'character:' + from,
            to: 'character:' + to,
            kind: raw.kind ?? '',
            note: [raw.tendency, raw.state, raw.since, raw.change].filter(Boolean).join('；'),
          });
        }
      } else if (text) {
        notes.push(text);
      }
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a synopsis document's body into its sections. */
function structureSynopsis(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('synopsis', section.heading);
    const text = sectionText(section);
    if (key === 'arc') {
      const arc = bulletLines(section.lines).map((line, index) => {
        const [act, turn] = line.split(/[：:]/u).map((part) => part.trim());
        return { id: 'A' + String(index + 1).padStart(2, '0'), act: act || line, turn: turn ?? '' };
      });
      if (arc.length) sections.arc = arc;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (key === 'ending' && text) {
      sections.ending = { text };
    } else if (key === 'threads') {
      const threads = bulletLines(section.lines).map((line, index) => {
        const idMatch = /^([A-Za-z]\d+)\s*[：:]\s*(.+)$/u.exec(line);
        const rest = idMatch ? idMatch[2] : line;
        const [promise, payoff] = rest.split(/[｜|]/u).map((part) => part.trim());
        return { id: idMatch ? idMatch[1] : 'P' + String(index + 1).padStart(2, '0'), promise, payoff };
      }).filter((thread) => thread.promise);
      if (threads.length) sections.threads = threads;
      else if (text) notes.push('## ' + section.heading + '\n' + text);
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move a visual-setting document's body into its sections, one entry per bullet. */
function structureVisualSetting(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('visual-setting', section.heading);
    const text = sectionText(section);
    if (key !== null && key !== 'notes') {
      for (const line of bulletLines(section.lines)) {
        const pair = /^(.+?)[：:]\s*(.+)$/u.exec(line);
        const name = pair ? pair[1].trim() : line;
        (sections[key] ??= []).push({ id: name, name, description: pair ? pair[2].trim() : '' });
      }
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


/** Move an image-prompt set's body into its sections. */
function structureImagePromptSet(document) {
  if (typeof document.md_body !== 'string' || !document.md_body.trim()) return document;
  const sections = {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
    const key = section.heading === null ? null : sectionKey('image-prompt-set', section.heading);
    const text = sectionText(section);
    if (key === 'entries') {
      for (const line of bulletLines(section.lines)) {
        const match = /^(IMG-\d+(?:_v\d+)?)\s*[：:]\s*(.+)$/u.exec(line);
        if (match) (sections.entries ??= []).push({ serial_id: match[1], prompt: match[2].trim() });
        else notes.push(line);
      }
    } else if (key === 'style' && text) {
      sections.style = { summary: text };
    } else if (text) {
      notes.push('## ' + (section.heading ?? '前言') + '\n' + text);
    }
  }
  if (notes.length) sections.notes = { text: notes.join('\n\n').trim() };
  const next = { ...document, sections };
  delete next.md_body;
  return next;
}


function structureDocument(document) {
  const structure = STRUCTURE_BY_KIND[document.kind];
  return structure === undefined ? document : structure(document);
}


/* ---------------------------------------------------------------------------
 * The proposal gate for writing settings.
 *
 * `structure --apply` rewrites a canonical settings file (the JSON the rest of
 * the toolchain reads). Like the volume plan (volume-plan-gate.js) and the
 * storyboard projection (project_layers.js), a write that changes its bytes is a
 * decision about the book, so it needs an accepted proposal item covering that
 * logical target. The gate reuses story-proposal's own readers — the established
 * sibling-skill pattern: proposal-ledger.js listProposalFiles/readProposalFile
 * plus targets.js parseTarget/formatTarget. The require is lazy: a dry run never
 * loads the ledger module.
 *
 * The match rule is the same one: the canonical target strings agree,
 * `item_status` is 'accepted', and the op writes the target (create/replace/
 * append; a delete op does not open the gate).
 *
 * Not gated: a target whose bytes already match what would be written, a target
 * that is missing or unsupported, and every dry run.
 * ------------------------------------------------------------------------- */

const WRITING_OPS = ['create', 'replace', 'append'];

/** The story-proposal scripts ship in the same bundle; reach them by sibling path. */
function siblingScript(skill, name) {
  const file = path.resolve(__dirname, '..', '..', skill, 'scripts', name);
  if (!fs.existsSync(file)) {
    throw new BibleError(`找不到 ${skill}/scripts/${name}：${file}（這些技能必須一起部署）`);
  }
  return require(file);
}

/**
 * Canonical "kind:id" (or kind) for a target given as a string or a {kind,id}
 * object, or null when malformed. The registry is the only normaliser: the same
 * call turns sequence:001 into sequence:1, so an item and a CLI target agree.
 */
function canonicalTarget(registry, target) {
  try {
    const text = typeof target === 'string' ? target : registry.formatTarget(target);
    return registry.formatTarget(registry.parseTarget(text));
  } catch {
    return null // an unparseable target can match nothing
  }
}

/** Canonical target strings covered by accepted, writing proposal items. */
function acceptedWriteTargets(book) {
  const covered = new Set();
  const ledger = siblingScript('story-proposal', 'proposal-ledger.js');
  const registry = siblingScript('story-proposal', 'targets.js');
  for (const file of ledger.listProposalFiles(book, 'accepted')) {
    let record;
    try {
      record = ledger.readProposalFile(file);
    } catch {
      continue // a record the ledger's own reader rejects is not a decision
    }
    for (const item of record.items) {
      if (item === null || typeof item !== 'object') continue;
      if (item.item_status !== 'accepted' || !WRITING_OPS.includes(item.op)) continue;
      const canonical = canonicalTarget(registry, item.target);
      if (canonical !== null) covered.add(canonical);
    }
  }
  return covered;
}

/** Which of the targets that would change bytes have no accepted writing proposal; [] opens the gate. */
function missingProposalTargets(book, targets) {
  if (targets.length === 0) return [];
  const registry = siblingScript('story-proposal', 'targets.js');
  const covered = acceptedWriteTargets(book);
  const missing = [];
  for (const raw of targets) {
    const canonical = canonicalTarget(registry, raw);
    if (canonical === null) missing.push(String(raw)); // an unaddressable target can be covered by nothing
    else if (!covered.has(canonical)) missing.push(canonical);
  }
  return missing;
}

/** The exact next step, named in the refusal so the flow can continue without guessing. */
function proposalGateMessage(book, missing) {
  const root = path.resolve(book);
  return `未寫入設定：缺少已接受的提案：${missing.join('、')}。`
    + '下一步：把這些 target 寫成提案 items（op replace；角色／勢力／世界觀用 node opening.settings，premise／synopsis 用 opening.core）→ '
    + 'node {story-proposal 根}/scripts/proposal.js create --book ' + root + ' --input {提案.json}'
    + '（提案在 ' + path.join(root, '.story', 'proposals') + '/）→ '
    + 'node {story-proposal 根}/scripts/proposal.js accept --book ' + root + ' --id {id} --all'
    + ' → 重跑原本的 structure --apply 指令。';
}


/**
 * Structure migrated JSON documents for the named targets. Dry-run by default;
 * `apply: true` writes, and a write that changes a settings file's bytes needs an
 * accepted proposal for that logical target (see the gate above). A refusal writes
 * nothing at all, settings files and Review ledgers alike.
 */
function structureSettings(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const targets = Array.isArray(options.targets) ? options.targets : options.target ? [options.target] : [];
  if (targets.length === 0) throw new UsageError('缺少 --target');
  const groups = { character: 'characters', faction: 'factions', world: 'world' };
  const singletons = {
    premise: 'premise.json',
    synopsis: 'synopsis.json',
    'prose-style': 'style.json',
    'relationship-map': 'relationships.json',
    'visual-setting': 'visual-assets.json',
    'image-prompt-set': 'visual-prompts.json',
  };
  const rows = [];
  const planned = []; // the settings files whose bytes would change, in target order
  const linkedDocs = []; // the Review ledgers this run would create, in target order
  for (const raw of targets) {
    const target = String(raw);
    const colon = target.indexOf(':');
    const kind = colon < 0 ? target : target.slice(0, colon);
    const id = colon < 0 ? null : target.slice(colon + 1);
    const group = groups[kind];
    const singleton = singletons[kind];
    if ((group === undefined && singleton === undefined) || (group !== undefined && !id) || (singleton !== undefined && id !== null)) {
      rows.push({ target, action: 'unsupported' });
      continue;
    }
    const file = group !== undefined
      ? path.join(layout.dir('settings.' + group), id + '.json')
      : path.join(layout.dir('settings'), singleton);
    if (!isFile(file)) {
      rows.push({ target, action: 'missing', path: layout.rel(file) });
      continue;
    }
    let document;
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new BibleError('設定文件不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    if (!isObject(document) || document.kind !== kind) {
      rows.push({ target, action: 'unsupported', path: layout.rel(file) });
      continue;
    }
    const structured = structureDocument(document);
    const linked = attachReviewRef(structured);
    if (linked !== null) verifyReviewLedger(layout, linked);
    const text = JSON.stringify(structured, null, 2) + '\n';
    const changed = fs.readFileSync(file, 'utf8') !== text;
    if (options.apply === true) {
      if (changed) planned.push({ target, file, text });
      if (linked !== null) linkedDocs.push(linked);
    }
    rows.push({ target, action: changed ? 'structured' : 'unchanged', path: layout.rel(file) });
  }
  // The gate runs before any side effect: a refusal leaves every settings file and
  // every Review ledger exactly as it was, even when an earlier target was covered.
  // Only a file whose bytes would change needs a decision; a missing ledger is a
  // bookkeeping write, so an all-unchanged run stays allowed.
  if (options.apply === true) {
    if (planned.length > 0) {
      const missing = missingProposalTargets(root, planned.map((entry) => entry.target));
      if (missing.length > 0) throw new BibleError(proposalGateMessage(root, missing));
      for (const entry of planned) fsSafe.writeAtomic(entry.file, entry.text);
    }
    for (const linked of linkedDocs) writeReviewLedger(layout, linked);
  }
  return rows;
}


/** 帳本必須是 Review.Document；不合格的檔只報錯，絕不改寫。 */
function assertReviewLedger(ledger, rel) {
  return reviewLedger.assertReviewLedger(ledger, rel, SCHEMA_REFS, BibleError);
}


/** 在文件上放 sections.review_id = review:<帳本 id>；不帶該欄位的 kind 回傳 null。 */
function attachReviewRef(document) {
  return reviewLedger.attachReviewRef(document, { kinds: REVIEW_LINKED_KINDS });
}


/** 帳本 id 一律另鑄 x-tag，不沿用設定文件的 id。 */
function mintLedgerId(kind, documentId) {
  return reviewLedger.mintLedgerId(kind, documentId);
}


/** 設定文件的審核帳本：按 kind 分層，位置是 .story/reviews/<kind>/<id>.json。 */
function reviewLedgerFile(layout, ledgerId, kind) {
  return reviewLedger.reviewLedgerFile(layout, ledgerId, kind);
}


/** 已存在的帳本先驗證、再核對它指向同一份文件。 */
function verifyReviewLedger(layout, linked) {
  return reviewLedger.verifyReviewLedger(layout, linked, SCHEMA_REFS, BibleError);
}


/** 缺的帳本先驗證再寫入；已存在的從不改寫。冪等。 */
function writeReviewLedger(layout, linked) {
  return reviewLedger.writeReviewLedger(layout, linked, SCHEMA_REFS, BibleError);
}

module.exports = { headingKey, sectionKey, splitMarkdownSections, sectionText, parseArcLines, parseFourStates, assignField, structureCharacter, bulletLines, tableRows, lookup, structureFaction, structureWorld, structurePremise, structureProseStyle, structureRelationshipMap, structureSynopsis, structureVisualSetting, structureImagePromptSet, structureDocument, structureSettings, acceptedWriteTargets, missingProposalTargets, proposalGateMessage, WRITING_OPS, assertReviewLedger, attachReviewRef, mintLedgerId, reviewLedgerFile, verifyReviewLedger, writeReviewLedger, MIGRATION_MAP, REVIEW_LINKED_KINDS, SECTION_ALIASES, STRUCTURE_BY_KIND };
