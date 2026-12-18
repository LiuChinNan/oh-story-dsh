#!/usr/bin/env node
'use strict';

/** Book-lint entry point: run the CLI and keep the public surface for callers. */

const { RULE_IDS, SCHEMA, main, parseArgs } = require('./book-lint-cli.js');
const { parseFrontmatter, parseVolumeRange } = require('./book-lint-utils.js');
const { summarize } = require('./book-lint-report.js');

if (require.main === module) process.exitCode = main();

module.exports = { RULE_IDS, SCHEMA, main, parseArgs, parseFrontmatter, parseVolumeRange, summarize };
