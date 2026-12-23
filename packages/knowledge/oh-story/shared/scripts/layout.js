#!/usr/bin/env node
'use strict';

/**
 * layout.js — the single entry point for the Oh Story on-disk layout.
 *
 * Contract: ../references/artifact-layout.md
 * Rules enforced across the modules it assembles:
 *   1. Structural names are English and fixed; only the book-name folder keeps any script.
 *   2. Reads accept canonical English first, then legacy zh-TW, then legacy zh-CN.
 *   3. Writes always target the canonical name (or the name language set by spec_file_names).
 *   4. Never invent a legacy name when writing.
 *
 * Responsibilities: `layout-shape.js` owns the names, `layout-resolver.js`
 * turns them into paths and config, and this file only wires them together and
 * runs the debug CLI. Zero dependencies; Node.js 18+.
 *
 * CLI (debug aid):
 *   node layout.js --probe <bookDir> [--workspace <dir>]
 *   node layout.js --config <bookDir>
 */

const shape = require('./layout-shape.js');
const resolver = require('./layout-resolver.js');

function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const book = flag('--probe') || flag('--config');
  if (!book) {
    process.stderr.write('usage: node layout.js --probe <bookDir> | --config <bookDir>\n');
    process.exit(2);
  }
  const layout = resolver.resolveBookLayout(book, { workspace: flag('--workspace') });
  if (args.includes('--config')) {
    process.stdout.write(JSON.stringify(layout.config, null, 2) + '\n');
    return;
  }
  const dirs = {};
  for (const [key, value] of Object.entries(layout.dirs)) dirs[key] = layout.rel(value);
  const spec = {};
  for (const kind of Object.keys(shape.SPEC_FILES)) spec[kind] = layout.rel(layout.path(kind));
  process.stdout.write(JSON.stringify({
    root: layout.root,
    workspace: layout.workspace,
    specLanguage: layout.specLanguage,
    specFileNames: layout.specFileNames,
    dirs,
    spec,
    legacyDirs: layout.legacyDirs(),
  }, null, 2) + '\n');
}

if (require.main === module) main(process.argv);

module.exports = {
  ...shape,
  ...resolver,
};
