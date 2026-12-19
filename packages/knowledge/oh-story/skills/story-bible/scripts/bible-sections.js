'use strict';

/**
 * Setting sections: read a Markdown setting body into the sections its kind
 * declares, and keep the linked review ledger in step.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const jsonSchema = require('./json-schema.js');
const fsSafe = require('./fs-safe.js');
const { mintXTag } = require('./x-tag.js');
const { BibleError, UsageError, isFile, isObject, requireBook } = require('./bible-utils.js');
const { SCHEMA_REFS } = require('./bible-schema.js');
const { firstLine } = require('./bible-index.js');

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
  const sections = {};
  const fieldMap = MIGRATION_MAP.settings?.character?.fields ?? {};
  const notes = [];
  for (const section of splitMarkdownSections(document.md_body)) {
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


/** Structure migrated JSON documents for the named targets. */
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
    if (options.apply === true && changed) fsSafe.writeAtomic(file, text);
    if (options.apply === true && linked !== null) writeReviewLedger(layout, linked);
    rows.push({ target, action: changed ? 'structured' : 'unchanged', path: layout.rel(file) });
  }
  return rows;
}


/** 帳本必須是 Review.Document；不合格的檔只報錯，絕不改寫。 */
function assertReviewLedger(ledger, rel) {
  const schema = SCHEMA_REFS['oh-story/module/review/v1'];
  try {
    jsonSchema.assertValid(schema.$defs['Review.Document'], ledger, 'review 帳本 ' + rel, schema, SCHEMA_REFS);
  } catch (error) {
    throw new BibleError('review 帳本不符合 Review.Document：' + rel + '（' + error.message + '）');
  }
}


/** 在文件上放 sections.review_id = review:<帳本 id>；不帶該欄位的 kind 回傳 null。 */
function attachReviewRef(document) {
  if (!REVIEW_LINKED_KINDS.includes(document.kind)) return null;
  if (typeof document.id !== 'string' || document.id === '') return null;
  const linked = { id: mintLedgerId(document.kind, document.id), subject: document.kind + ':' + document.id };
  document.sections = { ...(document.sections ?? {}), review_id: 'review:' + linked.id };
  return linked;
}


/**
 * 帳本 id 一律另鑄 x-tag，不沿用設定文件的 id：world 文件的 id 可能是中文檔名，
 * 而 Review.Document.id 是 Slug。mintXTag 的輸出是 16 位小寫十六進位，必然合於 Slug。
 * subject 仍指向文件本身（<kind>:<document.id>），檔名與 review_id 用鑄出的帳本 id。
 */
function mintLedgerId(kind, documentId) {
  return mintXTag('reviews.id', kind + ':' + documentId);
}


/** 設定文件的審核帳本：以鑄出的帳本 id 為檔名，位置是 .story/reviews/<id>.json。 */
function reviewLedgerFile(layout, ledgerId) {
  return path.join(layout.dir('story.reviews'), ledgerId + '.json');
}


/** 已存在的帳本先驗證、再核對它指向同一份文件；三份清單是作者的決定，只核對、不改寫。 */
function verifyReviewLedger(layout, linked) {
  const file = reviewLedgerFile(layout, linked.id);
  if (!isFile(file)) return;
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new BibleError('review 帳本不是合法 JSON：' + layout.rel(file));
  }
  const rel = layout.rel(file);
  assertReviewLedger(ledger, rel);
  if (ledger.id !== linked.id || ledger.subject !== linked.subject) {
    throw new BibleError('review 帳本與設定文件不符，拒絕繼續：' + rel
      + ' 應為 id「' + linked.id + '」subject「' + linked.subject + '」');
  }
}


/** 缺的帳本先驗證再寫入，內容是空的 core $defs.Review.Document；已存在的從不改寫。冪等。 */
function writeReviewLedger(layout, linked) {
  const file = reviewLedgerFile(layout, linked.id);
  if (isFile(file)) return;
  const ledger = {
    schema_version: 1,
    kind: 'review',
    id: linked.id,
    subject: linked.subject,
    raw_inputs: [],
    candidates: [],
    accepted: [],
    rejected: [],
  };
  assertReviewLedger(ledger, layout.rel(file));
  fsSafe.writeAtomic(file, JSON.stringify(ledger, null, 2) + '\n');
}

module.exports = { headingKey, sectionKey, splitMarkdownSections, sectionText, parseArcLines, parseFourStates, assignField, structureCharacter, bulletLines, tableRows, lookup, structureFaction, structureWorld, structurePremise, structureProseStyle, structureRelationshipMap, structureSynopsis, structureVisualSetting, structureImagePromptSet, structureDocument, structureSettings, assertReviewLedger, attachReviewRef, mintLedgerId, reviewLedgerFile, verifyReviewLedger, writeReviewLedger, MIGRATION_MAP, REVIEW_LINKED_KINDS, SECTION_ALIASES, STRUCTURE_BY_KIND };
