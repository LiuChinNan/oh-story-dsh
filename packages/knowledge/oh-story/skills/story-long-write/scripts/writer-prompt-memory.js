'use strict';

/**
 * Author-memory lookup: which memory entries the author already decided, the
 * scoped values for one chapter, and the heading forms learned from them.
 */

const fs = require('node:fs');
const path = require('node:path');

const { isDir, isFile, readText, stripHtmlComments } = require('./writer-prompt-utils.js');
const { authorMemoryDir, bookLayout, findWorkspace, memoryStateKind, premisePath } = require('./writer-prompt-benchmark.js');

const AUTHOR_DECIDED_CHARS = 600;
const MEMORY_KINDS = ['prose_style', 'story_design'];
const IMPORTANCE_RANK = { low: 1, medium: 2, high: 3 };
const LONG_WRITE_WORKFLOWS = new Set([
  '长篇', '长篇写作', '写长篇', '长篇连载', '长篇网文', '长篇正文', 'story-long-write',
]);


function authorDecided(project) {
  const text = stripHtmlComments(readText(premisePath(project)));
  const match = /^##[ \t]*作者已定[^\n]*\n([\s\S]*?)(?=^#{1,2}[ \t]|$(?![\r\n]))/m.exec(text);
  if (!match) return { decided: null, cut: false };
  const lines = match[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.trim() && !/^\s*[-*+]?\s*\{.*\}\s*$/.test(line));
  const kept = [];
  let used = 0;
  let cut = false;
  for (const line of lines) {
    const size = Array.from(line.replace(/\s/g, '')).length;
    if (used + size > AUTHOR_DECIDED_CHARS) {
      cut = true;
      break;
    }
    kept.push(line);
    used += size;
  }
  return { decided: kept.join('\n'), cut };
}


function bookGenres(project) {
  return new Set(
    genreLine(project)
      .split(/[^\p{L}\p{N}]+|[丨×]+/u)
      .filter(Boolean)
      .map((w) => w.toLowerCase())
  );
}


function genreLine(project) {
  const text = stripHtmlComments(readText(premisePath(project)));
  const labels = ['题材参考包', '题材类型', '流派', '题材', '主类型', '子类型'];
  const parts = [];
  for (const label of labels) {
    const re = new RegExp(`^[ \\t]*[-*+]?[ \\t]*\\**${label}\\**[ \\t]*[：:](.*)$`, 'gm');
    let m;
    while ((m = re.exec(text)) !== null) {
      const val = m[1].trim();
      if (val && !val.includes('{') && !val.includes('｛') && !parts.includes(val)) {
        parts.push(val);
      }
    }
  }
  return parts.join(' / ');
}


function learnHeadingForm(project, chapter, title) {
  const body = bookLayout(project).dir('chapters');
  if (!isDir(body)) {
    return {
      headingLine: null,
      how: chapter === 1 ? '首章尚无前文标题参照，按默认格式写' : 'chapters/ 目录不存在',
    };
  }
  const pattern = /^(#*)([ \t　]*)第(0*\d+)章([ \t　]*)(.*)$/;
  let best = null;
  for (const name of fs.readdirSync(body).filter((n) => n.endsWith('.md')).sort()) {
    const num = /^第(\d+)章/.exec(name);
    if (!num || Number(num[1]) === chapter) continue;
    const chNum = Number(num[1]);
    const content = (readText(path.join(body, name)) || '').trimStart();
    const firstLine = content ? content.split(/\r?\n/)[0].trim() : '';
    const hit = firstLine ? pattern.exec(firstLine) : null;
    if (hit && chNum < chapter && (best === null || chNum > best[0])) {
      best = [chNum, hit];
    }
  }
  if (best === null) {
    return { headingLine: null, how: 'chapters/ 下没有可解析标题行的既有章，写手按自身规则处理' };
  }
  const hit = best[1];
  const [, level, gap1, digits, gap2] = hit;
  const padded = digits.startsWith('0');
  const number = padded ? String(chapter).padStart(digits.length, '0') : String(chapter);
  const how = padded ? `${digits.length} 位补零` : '不补零';
  const levelPrefix = level ? `${level}${gap1}` : '';
  const levelLabel = level || '无 #';
  return {
    headingLine: `${levelPrefix}第${number}章${gap2 || ' '}${title}`,
    how: `照既有章形态（${levelLabel} ＋ 章号${how}）`,
  };
}


function queryAuthorMemory(project) {
  const { workspace, recognised } = findWorkspace(project);
  const scriptPath = path.join(__dirname, 'author_memory_commit.js');
  if (!isFile(scriptPath)) {
    return { lines: null, missed: [], skipped: {}, error: 'author_memory_commit.js 缺失' };
  }
  if (!recognised && memoryStateKind(project) === 'book') {
    return {
      lines: null,
      missed: [],
      skipped: {},
      error:
        '认不出创作工作区（书目录及祖先都没有 .active-book、长篇/、短篇/、deconstructions/ 或项目级作者记忆），' +
        '书目录里却是本书的记忆；先按 author-memory.md「存放与路由」定好 --workspace',
    };
  }
  let authorMemory;
  try {
    authorMemory = require(scriptPath);
  } catch (err) {
    return { lines: null, missed: [], skipped: {}, error: err.message || 'query 失败' };
  }
  const scoped = scopedMemoryValues(workspace);
  const book = bookGenres(project);
  const matchedGenres = [...scoped.genre].filter((v) => book.has(v.toLowerCase())).sort();
  const genres = matchedGenres.length ? matchedGenres : [null];
  const longLower = new Set([...LONG_WRITE_WORKFLOWS].map((w) => w.toLowerCase()));
  const workflows = [...scoped.workflow].filter((v) => longLower.has(v.toLowerCase())).sort();
  const skipped = {
    genre: [...scoped.genre].filter((v) => !genres.includes(v)).sort(),
    workflow: [...scoped.workflow].filter((v) => !workflows.includes(v)).sort(),
  };
  const lines = [];
  const omitted = [];
  const summaries = {};
  const importance = {};
  const seen = new Set();
  for (const genre of genres) {
    for (const workflow of workflows.length ? workflows : [null]) {
      let result;
      try {
        result = authorMemory.commandQuery(workspace, project, MEMORY_KINDS, null, genre, workflow);
      } catch (err) {
        return { lines: null, missed: [], skipped: {}, error: err.message || 'query 失败' };
      }
      if (!result || !result.ok) {
        return { lines: null, missed: [], skipped: {}, error: (result && result.error) || 'query 失败' };
      }
      const items = result.items || [];
      const rendered = result.lines || [];
      if (items.length !== rendered.length) {
        return {
          lines: null,
          missed: [],
          skipped: {},
          error: 'query 输出缺 lines（作者记忆脚本与组装脚本版本不一致）',
        };
      }
      for (let i = 0; i < items.length; i += 1) {
        const id = items[i].id;
        if (!seen.has(id)) {
          seen.add(id);
          lines.push(rendered[i]);
        }
      }
      for (const id of result.omitted_ids || []) {
        if (!omitted.includes(id)) omitted.push(id);
      }
      Object.assign(summaries, result.omitted_summaries || {});
      Object.assign(importance, result.omitted_importance || {});
    }
  }
  const omittedFiltered = omitted.filter((id) => !seen.has(id));
  const ranked = [...omittedFiltered].sort((a, b) => {
    const rankDiff = (IMPORTANCE_RANK[importance[b]] || 0) - (IMPORTANCE_RANK[importance[a]] || 0);
    if (rankDiff !== 0) return rankDiff;
    return omitted.indexOf(a) - omitted.indexOf(b);
  });
  const nonEmptySkipped = {};
  for (const [k, v] of Object.entries(skipped)) {
    if (v.length) nonEmptySkipped[k] = v;
  }
  return {
    lines,
    missed: ranked.map((id) => [id, summaries[id] || '']),
    skipped: nonEmptySkipped,
    error: null,
  };
}


function scopedMemoryValues(workspace) {
  const values = { genre: new Set(), workflow: new Set() };
  const state = readText(path.join(authorMemoryDir(workspace), '_author-memory-state.json'));
  let items = [];
  try {
    const parsed = state ? JSON.parse(state) : {};
    if (parsed && typeof parsed === 'object' && parsed.items && typeof parsed.items === 'object') {
      items = Object.values(parsed.items);
    }
  } catch {
    return values;
  }
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const scope = item.scope && typeof item.scope === 'object' ? item.scope : {};
    if (
      item.status === 'active' &&
      MEMORY_KINDS.includes(item.kind) &&
      Object.prototype.hasOwnProperty.call(values, scope.level) &&
      scope.value
    ) {
      values[scope.level].add(scope.value);
    }
  }
  return values;
}

module.exports = { authorDecided, bookGenres, genreLine, learnHeadingForm, queryAuthorMemory, scopedMemoryValues };
