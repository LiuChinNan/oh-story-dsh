#!/usr/bin/env node
'use strict';
/**
 * migration_audit.js - list every Markdown book artifact without a JSON sibling.
 *
 * Covers the three migrated layers:
 *   settings  characters/ factions/ world/ plus the singleton spec files
 *   outline   book outline, volume outlines, chapter cards, scene plans
 *   tracking  context, foreshadow, records, character states, timelines
 *
 * Read-only. Exit 1 when at least one Markdown artifact has no JSON sibling.
 *
 * CLI:
 *   node migration_audit.js --book <dir> [--json]
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const outline = require('./outline_migrate.js');
const tracking = require('./tracking_migrate.js');

const SCHEMA = 'story-migration-audit/v1';
const MIGRATION_MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'migration-map.json'), 'utf8'));
const SETTING_GROUPS = [['characters', 'character'], ['factions', 'faction'], ['world', 'world']];
const SINGLETONS = [
  ['premise', 'premise'],
  ['synopsis', 'synopsis'],
  ['style', 'prose-style'],
  ['relationships', 'relationship-map'],
  ['visualAssets', 'visual-setting'],
  ['visualPrompts', 'image-prompt-set'],
];

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function unique(values) {
  return [...new Set(values)];
}

/** Sections this kind declares in the shared migration map. */
function declaredSections(kind) {
  const settings = MIGRATION_MAP.settings?.[kind];
  if (settings) {
    return Array.isArray(settings.sections) ? settings.sections : unique(Object.values(settings.headings ?? {}));
  }
  const outline = MIGRATION_MAP.outline?.[kind];
  if (outline) {
    return Array.isArray(outline.sections) ? outline.sections : unique(Object.values(outline.headings ?? {}));
  }
  const tracking = MIGRATION_MAP.tracking?.[kind];
  if (tracking) {
    if (Array.isArray(tracking.sections)) return tracking.sections;
    return unique([...Object.values(tracking.fields ?? {}), ...Object.values(tracking.lists ?? {})]);
  }
  return [];
}

/** One row per Markdown artifact, with its JSON sibling's status and section coverage. */
function audit(book) {
  const root = path.resolve(book);
  if (!isDir(root)) throw new Error('書目錄不存在：' + root);
  const layout = layoutModule.resolveBookLayout(root);
  const rows = [];
  const add = (layer, kind, id, file) => {
    const json = file.slice(0, -3) + '.json';
    const mapping = MIGRATION_MAP.settings?.[kind] ?? MIGRATION_MAP.outline?.[kind] ?? MIGRATION_MAP.tracking?.[kind];
    const declared = declaredSections(kind);
    const required = Array.isArray(mapping?.required) ? mapping.required : [];
    const undecided = Object.keys(mapping?.undecided ?? {});
    let structure = 'none';
    let filled = 0;
    let unfilled = [];
    let optionalUnfilled = [];
    let filledSet = new Set();
    let documentSections = new Set();
    let body = { bytes: 0, reason: null };
    if (isFile(json)) {
      let document = null;
      try {
        document = JSON.parse(fs.readFileSync(json, 'utf8'));
      } catch {
        document = null;
      }
      if (document === null) {
        structure = 'invalid';
      } else {
        documentSections = new Set(Object.keys(document.sections ?? {}));
        const rawBody = typeof document.body === 'string' ? document.body : '';
        body = { bytes: Buffer.byteLength(rawBody), reason: typeof mapping?.body === 'string' ? mapping.body : null };
        if (declared.length > 0) {
          filledSet = new Set(declared.filter((name) => document.sections?.[name] !== undefined));
          filled = filledSet.size;
          unfilled = required.filter((name) => !filledSet.has(name) && !undecided.includes(name));
          optionalUnfilled = declared.filter((name) => !required.includes(name) && !filledSet.has(name) && !undecided.includes(name));
          if (required.length === 0) structure = filled > 0 ? 'full' : 'optional';
          else structure = unfilled.length === required.length ? 'empty' : unfilled.length > 0 ? 'partial' : 'full';
        }
      }
    }
    rows.push({
      layer,
      kind,
      id,
      markdown: layout.rel(file),
      json: layout.rel(json),
      status: isFile(json) ? 'migrated' : 'missing',
      structure,
      sections: { declared: declared.length, filled, required: required.length, unfilled, optional_unfilled: optionalUnfilled },
      undecided: Object.entries(mapping?.undecided ?? {})
        .filter(([section]) => !documentSections.has(section))
        .map(([section, reason]) => ({ section, reason })),
      body,
    });
  };

  for (const [group, kind] of SETTING_GROUPS) {
    const dir = layout.dir('settings.' + group);
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((name) => name.endsWith('.md') && !name.startsWith('_')).sort()) {
      add('settings', kind, name.slice(0, -3), path.join(dir, name));
    }
  }
  for (const [logical, kind] of SINGLETONS) {
    const file = layout.path(logical);
    if (isFile(file) && file.endsWith('.md')) add('settings', kind, null, file);
  }

  const outlineDir = layout.dir('outline');
  if (isDir(outlineDir)) {
    for (const name of fs.readdirSync(outlineDir).filter((name) => name.endsWith('.md')).sort()) {
      const match = outline.matchKind(name);
      if (match) add('outline', match.kind, match.id, path.join(outlineDir, name));
    }
  }

  const trackingDir = layout.dir('tracking');
  if (isDir(trackingDir)) {
    const owned = tracking.hasTrackingLedger(root);
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) {
          const match = tracking.matchView(layout.rel(full));
          if (!match) continue;
          if (owned && match.kind !== 'tracking-record') continue;
          add('tracking', match.kind, match.id, full);
        }
      }
    };
    walk(trackingDir);
  }
  return rows;
}

function summary(rows) {
  return {
    markdown: rows.length,
    migrated: rows.filter((row) => row.status === 'migrated').length,
    missing: rows.filter((row) => row.status === 'missing').length,
    unstructured: rows.filter((row) => row.structure === 'empty').length,
    unresolved: rows.filter((row) => (row.sections?.unfilled?.length ?? 0) > 0).length,
    body_unaccounted: rows.filter((row) => (row.body?.bytes ?? 0) > 0 && row.body.reason === null).length,
  };
}

/** Per kind, the optional sections that no document filled, with document counts. */
function optionalSummary(rows) {
  const out = {};
  for (const row of rows) {
    for (const name of row.sections?.optional_unfilled ?? []) {
      out[row.kind] ??= {};
      out[row.kind][name] = (out[row.kind][name] ?? 0) + 1;
    }
  }
  return out;
}

function main(argv) {
  const json = argv.includes('--json');
  const index = argv.indexOf('--book');
  const book = index >= 0 ? argv[index + 1] : undefined;
  if (!book || book.startsWith('--')) {
    process.stderr.write('用法：node migration_audit.js --book <dir> [--json]\n');
    return 2;
  }
  try {
    const rows = audit(book);
    const counts = summary(rows);
    if (json) {
      process.stdout.write(JSON.stringify({ schema: SCHEMA, summary: counts, optional_unfilled: optionalSummary(rows), rows }, null, 2) + '\n');
    } else {
      for (const row of rows.filter((entry) => entry.status === 'missing')) {
        process.stdout.write('missing  ' + row.layer + '  ' + row.kind + (row.id === null ? '' : ':' + row.id) + '  ' + row.markdown + '\n');
      }
      for (const row of rows.filter((entry) => entry.structure === 'empty')) {
        process.stdout.write('unstructured  ' + row.layer + '  ' + row.kind + (row.id === null ? '' : ':' + row.id) + '  ' + row.json + '\n');
      }
      for (const [kind, sections] of Object.entries(optionalSummary(rows))) {
        for (const [name, count] of Object.entries(sections)) {
          process.stdout.write('optional  ' + kind + '  ' + name + '  x' + count + '\n');
        }
      }
      const bodies = {};
      for (const row of rows) {
        if ((row.body?.bytes ?? 0) === 0) continue;
        bodies[row.kind] ??= { docs: 0, bytes: 0, reason: row.body.reason };
        bodies[row.kind].docs += 1;
        bodies[row.kind].bytes += row.body.bytes;
      }
      for (const [kind, info] of Object.entries(bodies)) {
        process.stdout.write('body  ' + kind + '  ' + info.docs + ' docs  ' + info.bytes + ' bytes  ' + (info.reason ?? 'UNACCOUNTED') + '\n');
      }
      const undecidedByKind = {};
      for (const row of rows) {
        for (const entry of row.undecided ?? []) {
          undecidedByKind[row.kind] ??= new Map();
          undecidedByKind[row.kind].set(entry.section, entry.reason);
        }
      }
      for (const [kind, entries] of Object.entries(undecidedByKind)) {
        for (const [section, reason] of entries) {
          process.stdout.write('undecided  ' + kind + '  ' + section + '  ' + reason + '\n');
        }
      }
      process.stdout.write('markdown ' + counts.markdown + '  migrated ' + counts.migrated + '  missing ' + counts.missing
        + '  unstructured ' + counts.unstructured + '  unresolved ' + counts.unresolved
        + '  body_unaccounted ' + counts.body_unaccounted + '\n');
    }
    return counts.missing === 0 && counts.unstructured === 0 && counts.unresolved === 0 && counts.body_unaccounted === 0 ? 0 : 1;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { SCHEMA, audit, declaredSections, main, optionalSummary, summary };
