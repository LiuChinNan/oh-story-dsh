'use strict';

/** Filesystem and text helpers shared by the writer-prompt modules. */

const fs = require('fs');
const path = require('path');


function cleanBulletLines(block, maxItems = 4) {
  if (!block) return [];
  return block
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln && !ln.startsWith('>') && !ln.startsWith('<!--') && !/^\s*[-*+]?\s*\{.*\}\s*$/.test(ln) && !/^(?:无|暂无|可空)$/.test(ln.replace(/^[-*+\d.)、\s]+/, '')))
    .slice(0, maxItems);
}


function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}


function exists(p) {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
}


function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}


function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}


function pad3(n) {
  return String(n).padStart(3, '0');
}


function readText(filePath) {
  try {
    const raw = fs.readFileSync(filePath);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    return text.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  } catch {
    return null;
  }
}


function realOrResolve(p) {
  const abs = path.resolve(String(p));
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}


function stripHtmlComments(text) {
  const src = text || '';
  let out = '';
  let cursor = 0;
  while (cursor < src.length) {
    const start = src.indexOf('<!--', cursor);
    if (start === -1) {
      out += src.slice(cursor);
      break;
    }
    out += src.slice(cursor, start);
    const end = src.indexOf('-->', start + 4);
    if (end === -1) {
      out += src.slice(start);
      break;
    }
    cursor = end + 3;
  }
  return out;
}


function substantive(text) {
  if (!text) return false;
  let body = text.replace(/^#{1,6}[^\n]*/gm, '');
  body = body.replace(/待补充|待办|待定|暂无|TODO|TBD/gi, '');
  return Boolean(body.replace(/[\s_#*\[\]【】{}。，；:：-]/g, ''));
}


function trimCap(text, maxChars) {
  const arr = Array.from(String(text || '').trim());
  if (arr.length <= maxChars) return arr.join('');
  return `${arr.slice(0, maxChars).join('').replace(/[，。；、\s]+$/, '')}……`;
}


function truncateChars(text, maxChars) {
  const chars = Array.from(String(text || '').trim().replace(/\s+/g, ' '));
  if (chars.length <= maxChars) return chars.join('');
  return maxChars > 1 ? `${chars.slice(0, maxChars - 1).join('')}…` : chars.slice(0, maxChars).join('');
}

module.exports = { cleanBulletLines, escapeRegExp, exists, isDir, isFile, pad3, readText, realOrResolve, stripHtmlComments, substantive, trimCap, truncateChars };
