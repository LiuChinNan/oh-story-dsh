'use strict';
/**
 * support.js - shared errors and small guards for the story-proposal scripts.
 *
 * Kept dependency-free so targets.js, similarity.js and proposal.js can all
 * use the same error class and canonical JSON without a cycle.
 */

const fs = require('node:fs');

class ProposalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProposalError';
  }
}

class UsageError extends ProposalError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function pad(value, width) {
  return String(value).padStart(width, '0');
}

/** Key-sorted JSON so equal values always hash the same. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** Shared `--name value` / `--flag` parser for the CLI scripts in this skill. */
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

module.exports = {
  ProposalError,
  UsageError,
  canonical,
  isDir,
  isFile,
  isObject,
  pad,
  parseArgs,
  requiredOption,
};
