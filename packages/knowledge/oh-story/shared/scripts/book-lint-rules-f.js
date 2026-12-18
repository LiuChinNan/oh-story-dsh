'use strict';

/** F rules: setting frontmatter against the declared schemas. */

const fs = require('node:fs');
const path = require('node:path');

const { isDir, isFile, isPlainObject, matchesType, parseFrontmatter, readJson, readText, rel } = require('./book-lint-utils.js');


function loadFrontmatterSchemas() {
  const dir = path.join(__dirname, '..', 'references', 'data', 'frontmatter');
  if (!isDir(dir)) return [];
  const schemas = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    const parsed = readJson(path.join(dir, name));
    if (parsed.ok && isPlainObject(parsed.value)) schemas.push({ file: name, ...parsed.value });
  }
  return schemas;
}


function resolveSchemaTargets(root, layout, schema) {
  if (schema.dir) {
    const dir = layout.dir(schema.dir);
    if (!dir || !isDir(dir)) return [];
    return fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => path.join(dir, name));
  }
  if (schema.file) {
    const file = layout.path(schema.file);
    return file && isFile(file) ? [file] : [];
  }
  return [];
}


function checkFrontmatter(root, layout, findings) {
  const schemas = loadFrontmatterSchemas();
  if (!schemas.length) return;
  const properties = (schema) => (isPlainObject(schema.properties) ? schema.properties : {});
  for (const schema of schemas) {
    const allowed = new Set(schema.allowed || []);
    const required = schema.required || [];
    for (const file of resolveSchemaTargets(root, layout, schema)) {
      const frontmatter = parseFrontmatter(readText(file));
      for (const key of new Set(frontmatter.duplicates)) {
        findings.add('F004', 'error', rel(root, file), `frontmatter 重複鍵：${key}`);
      }
      if (!frontmatter.present) {
        if (required.length) findings.add('F001', 'error', rel(root, file), `缺少 frontmatter 必填鍵：${required.join('、')}`, { missing: required });
        continue;
      }
      const keys = frontmatter.pairs.map((pair) => pair.key);
      const missing = required.filter((key) => !keys.includes(key));
      if (missing.length) findings.add('F001', 'error', rel(root, file), `缺少 frontmatter 必填鍵：${missing.join('、')}`, { missing });
      for (const pair of frontmatter.pairs) {
        if (allowed.size && !allowed.has(pair.key)) {
          findings.add('F002', 'warning', rel(root, file), `未知 frontmatter 鍵：${pair.key}`);
          continue;
        }
        const expected = properties(schema)[pair.key];
        if (expected && !matchesType(pair.value, expected)) {
          findings.add('F003', 'error', rel(root, file), `frontmatter ${pair.key} 型別或 enum 不符（期望 ${expected}）`, { value: pair.value });
        }
      }
    }
  }
}

module.exports = { loadFrontmatterSchemas, resolveSchemaTargets, checkFrontmatter };
