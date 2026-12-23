'use strict';

/**
 * Benchmark discovery and matching: find the primary benchmark, its style file
 * and guardrails, and score genre slices against it.
 */

const os = require('node:os');
const path = require('node:path');

const layoutCore = require('./layout.js');
const { cleanBulletLines, exists, isDir, isFile, readText, realOrResolve, stripHtmlComments, trimCap } = require('./writer-prompt-utils.js');

const WORKSPACE_MARKERS = ['.active-book', '长篇', '短篇', ...layoutCore.WORKSPACE_DIRS.deconstructions];


function ancestors(dirPath) {
  const list = [];
  let prev = dirPath;
  let cur = path.dirname(dirPath);
  while (cur !== prev) {
    list.push(cur);
    prev = cur;
    cur = path.dirname(cur);
  }
  return list;
}


function authorMemoryDir(root) {
  const base = path.join(root, '.story');
  for (const name of ['author-memory', '作者記憶', '作者记忆']) {
    if (isDir(path.join(base, name))) return path.join(base, name);
  }
  return path.join(base, 'author-memory');
}


function benchmarkNameCandidates(raw) {
  const full = String(raw || '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim()
    .replace(/^《+|》+$/g, '')
    .trim();
  const candidates = [];
  if (full) candidates.push(full);
  const splitFirst = full
    .split(/[、,，/｜|]/)[0]
    .trim()
    .replace(/^《+|》+$/g, '')
    .trim();
  if (splitFirst && splitFirst !== full) candidates.push(splitFirst);
  return candidates;
}


function benchmarkSearchRoots(project) {
  const { workspace } = findWorkspace(project);
  const book = bookLayout(project);
  const workspaceLayout = layoutCore.resolveWorkspaceLayout(workspace);
  const roots = [
    book.dir('benchmarks'),
    ...layoutCore.WORKSPACE_DIRS.deconstructions.map((name) => path.join(path.dirname(project), name)),
  ];
  const workspaceLibrary = workspaceLayout.deconstructions;
  if (!roots.includes(workspaceLibrary)) {
    roots.push(workspaceLibrary);
  }
  return roots;
}


function bookLayout(project) {
  return layoutCore.resolveBookLayout(path.resolve(String(project)));
}


function extractBenchmarkGuardrails(benchDir, styleText) {
  const parts = [];
  let avoidBlock = extractMarkdownSection(styleText, /^不建议模仿/);
  if (!avoidBlock && benchDir) {
    const reportText = layoutCore.DECONSTRUCTION_FILES.report
      .map((name) => readText(path.join(benchDir, name)))
      .find((text) => text !== null) ?? null;
    avoidBlock = extractMarkdownSection(reportText, /^不建议模仿/);
  }
  const cleanOne = (l) => l.replace(/^[-*+\d.)、\s]+/, '').replace(/[；。;]+$/, '').trim();
  const avoidLines = cleanBulletLines(avoidBlock, 3).map(cleanOne).filter(Boolean);
  if (avoidLines.length) {
    parts.push(trimCap(`不建议模仿：${avoidLines.join('；')}`, 220));
  }
  const suggestBlock = extractMarkdownSection(styleText, /^分层模仿建议/);
  const suggestLines = cleanBulletLines(suggestBlock, 3)
    .filter((l) => /基础层|适配层|进阶层/.test(l))
    .map(cleanOne)
    .filter(Boolean);
  if (suggestLines.length) {
    parts.push(trimCap(`分层模仿：${suggestLines.join('；')}`, 260));
  }
  const joined = parts.join('\n').trim();
  return joined || null;
}


function extractBenchmarkPlotRecall(benchDir, chapter, outlineHint) {
  if (!benchDir) return null;
  const out = [];
  const tags = [];
  const emPath = path.join(benchDir, '剧情', '情绪模块.md');
  const emText = readText(emPath);
  if (emText) {
    const cards = [];
    const lines = emText.split(/\r?\n/);
    let cur = null;
    for (const ln of lines) {
      const hm = /^###\s+(EM-\d+[^\n]*)$/.exec(ln.trim());
      if (hm) {
        if (cur) cards.push(cur);
        cur = { title: hm[1].trim(), lines: [] };
        continue;
      }
      if (cur && /^#{1,2}\s+/.test(ln.trim())) {
        cards.push(cur);
        cur = null;
        continue;
      }
      if (cur) cur.lines.push(ln);
    }
    if (cur) cards.push(cur);
    if (cards.length) {
      const start = (Math.max(1, Number(chapter) || 1) - 1) % cards.length;
      const ranked = cards
        .map((c, idx) => ({ c, score: scoreOverlap(`${c.title}\n${c.lines.join('\n')}`, outlineHint), rot: (idx - start + cards.length) % cards.length }))
        .sort((a, b) => (b.score - a.score) || (a.rot - b.rot));
      const best = ranked[0].c;
      const body = best.lines.join('\n');
      const pickField = (label) => {
        const mTable = new RegExp(`^\\|\\s*\\*{0,2}${label}\\*{0,2}\\s*\\|\\s*([^|\\n]+)`, 'm').exec(body);
        if (mTable && !/^\{.*\}$/.test(mTable[1].trim())) return mTable[1].trim();
        const mList = new RegExp(`^[-*+]\\s*\\*{0,2}${label}\\*{0,2}[：:]\\s*(.+)$`, 'm').exec(body);
        if (mList && !/^\{.*\}$/.test(mList[1].trim())) return mList[1].trim();
        return '';
      };
      const fields = [
        ['想看', pickField('读者想看什么')],
        ['情绪链', pickField('情绪链')],
        ['戏剧单元', pickField('戏剧单元')],
        ['禁照搬', pickField('不可照搬')],
      ]
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}：${v}`);
      if (fields.length) {
        out.push(`  情绪模块（${best.title}）：${trimCap(fields.join('｜'), 230)}`);
        tags.push(best.title.split(/\s+/)[0]);
      }
    }
  }
  const rhPath = path.join(benchDir, '剧情', '节奏.md');
  const rhText = readText(rhPath);
  if (rhText) {
    const rows = [];
    for (const ln of rhText.split(/\r?\n/)) {
      const m = /^\|\s*(RH-\d+)\s*\|([^|\n]+)\|([^|\n]+)\|([^|\n]+)\|([^|\n]+)\|([^|\n]+)/.exec(ln.trim());
      if (m) {
        rows.push({
          id: m[1].trim(),
          summary: `铺垫：${m[3].trim()} → 释放：${m[4].trim()} → 反应：${m[5].trim()} → 衔接：${m[6].trim()}`,
        });
      }
    }
    if (rows.length) {
      const start = (Math.max(1, Number(chapter) || 1) - 1) % rows.length;
      const ranked = rows
        .map((r, idx) => ({ r, score: scoreOverlap(r.summary, outlineHint), rot: (idx - start + rows.length) % rows.length }))
        .sort((a, b) => (b.score - a.score) || (a.rot - b.rot));
      const best = ranked[0].r;
      out.push(`  节奏循环（${best.id}）：${trimCap(best.summary, 150)}`);
      tags.push(best.id);
    }
  }
  return out.length ? { text: out.join('\n'), tags } : null;
}


function extractMarkdownSection(text, headingRe) {
  if (!text) return '';
  const lines = text.split(/\r?\n/);
  let start = -1;
  let level = 2;
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(#{1,4})\s+(.+)$/.exec(lines[i]);
    if (m && headingRe.test(m[2].trim())) {
      start = i + 1;
      level = m[1].length;
      break;
    }
  }
  if (start < 0) return '';
  const out = [];
  for (let i = start; i < lines.length; i += 1) {
    const m = /^(#{1,4})\s+/.exec(lines[i]);
    if (m && m[1].length <= level) break;
    out.push(lines[i]);
  }
  return out.join('\n').trim();
}


function findBenchmarkStyleFile(project) {
  const hit = findPrimaryBenchmarkDir(project);
  return hit && hit.file ? { file: hit.file, name: hit.name, dir: hit.dir } : null;
}


function findPrimaryBenchmarkDir(project) {
  const mine = ownNames(project);
  const roots = benchmarkSearchRoots(project);
  for (const raw of rawPrimaryBenchmarkValues(project)) {
    const candidates = benchmarkNameCandidates(raw).filter((name) => name && !mine.has(name));
    for (const name of candidates) {
      for (const root of roots) {
        const dir = path.join(root, name);
        if (isDir(dir)) {
          const styleFile = path.join(dir, '文风.md');
          return { dir, name, file: isFile(styleFile) ? styleFile : null };
        }
      }
    }
  }
  return null;
}


function findPrimaryBenchmarkName(project) {
  const mine = ownNames(project);
  const roots = benchmarkSearchRoots(project);
  let fallbackName = null;
  for (const raw of rawPrimaryBenchmarkValues(project)) {
    const candidates = benchmarkNameCandidates(raw).filter((name) => name && !mine.has(name));
    if (!candidates.length) continue;
    for (const name of candidates) {
      if (roots.some((root) => isDir(path.join(root, name)))) {
        return name;
      }
    }
    if (!fallbackName) fallbackName = candidates[0];
  }
  return fallbackName;
}


function findWorkspace(project) {
  const resolved = realOrResolve(project);
  const chain = [resolved, ...ancestors(resolved)];
  const deployed = chain.find((d) => isFile(path.join(d, '.story-deployed')));
  if (deployed) return { workspace: deployed, recognised: true };
  const parent = path.dirname(resolved);
  if (parent !== resolved && ['长篇', '短篇'].includes(path.basename(parent))) {
    return { workspace: path.dirname(parent), recognised: true };
  }
  if (memoryStateKind(resolved) === 'project' || hasBookLevelMemory(resolved)) {
    return { workspace: resolved, recognised: true };
  }
  let home = null;
  try {
    home = realOrResolve(os.homedir());
  } catch {
    home = null;
  }
  for (const ancestor of ancestors(resolved)) {
    if (home && ancestor === home) break;
    if (
      WORKSPACE_MARKERS.some((marker) => exists(path.join(ancestor, marker))) ||
      memoryStateKind(ancestor) === 'project'
    ) {
      return { workspace: ancestor, recognised: true };
    }
  }
  return { workspace: resolved, recognised: false };
}


function hasBookLevelMemory(root) {
  const dir = authorMemoryDir(root);
  return ['book-level', '书级', '書級'].some((name) => isDir(path.join(dir, name)));
}


function memoryStateKind(directory) {
  const text = readText(path.join(authorMemoryDir(directory), '_author-memory-state.json'));
  if (!text) return null;
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    return null;
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) return null;
  return typeof document.book === 'string' && document.book.trim() ? 'book' : 'project';
}


function ownNames(project) {
  const names = new Set([path.basename(project)]);
  const text = stripHtmlComments(readText(premisePath(project)));
  const match = /^[ \t]*[-*+]?[ \t]*\**书名\**[ \t]*[：:][ \t]*(.+)$/m.exec(text);
  if (match && !match[1].includes('{')) {
    const cleaned = match[1].replace(/[（(][^）)]*[）)]/g, '').trim().replace(/^《+|》+$/g, '');
    if (cleaned) names.add(cleaned);
  }
  return new Set([...names].filter(Boolean));
}


function rawPrimaryBenchmarkValues(project) {
  const text = stripHtmlComments(readText(premisePath(project)));
  const explicit = /^[ \t>]*(?:[-*+][ \t]*)?\**主对标书\**[ \t]*[：:][ \t]*(.*)$/m.exec(text);
  if (explicit) {
    const v = explicit[1].trim();
    if (/^(无|不对标|都不用|没有)/.test(v)) {
      return [];
    }
    if (v && !v.startsWith('{') && !v.startsWith('｛')) {
      return [v];
    }
  }
  const values = [];
  const secMatch = /^##[ \t]*对标登记[^\n]*\n([\s\S]*?)(?=^##[ \t]|$(?![\r\n]))/m.exec(text);
  if (secMatch) {
    let strengthCol = -1;
    let sawHeader = false;
    for (const line of secMatch[1].split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('|')) continue;
      const cells = trimmed.replace(/^\|+|\|+$/g, '').split('|').map((c) => c.trim());
      if (!cells.length || !cells[0] || /^[-:\s]+$/.test(cells[0])) continue;
      if (!sawHeader && (cells[0] === '书名' || cells.some((c) => /强度/.test(c)))) {
        sawHeader = true;
        strengthCol = cells.findIndex((c) => /强度/.test(c));
        continue;
      }
      if (cells[0] === '书名' || cells[0].startsWith('{')) continue;
      if (strengthCol >= 0) {
        const strength = cells[strengthCol] || '';
        if (!/^(?:主|高)/.test(strength)) continue;
      } else if (cells.length >= 3) {
        const fallbackStrength = cells[2] || '';
        if (/^(?:辅|副|参考)/.test(fallbackStrength)) continue;
      }
      values.push(cells[0]);
    }
  }
  return values;
}


function scoreOverlap(text, hint) {
  if (!text || !hint) return 0;
  const hay = String(text).toLowerCase();
  const rawTokens = [...new Set(String(hint).toLowerCase().split(/[\s/／、,，+＋|｜:：→\-—（）()【】\[\]。！？!?"'“”‘’]+/).filter((t) => t.length >= 2))];
  let score = 0;
  for (const tok of rawTokens) {
    if (hay.includes(tok)) score += 3;
    if (/^[\u4e00-\u9fff]{4,}$/.test(tok)) {
      for (let i = 0; i <= tok.length - 2; i += 2) {
        const sub = tok.slice(i, i + 2);
        if (hay.includes(sub)) score += 1;
      }
    }
  }
  return score;
}


function scoreSliceForGenre(title, body, genreHint) {
  if (!genreHint) return 0;
  const hint = String(genreHint).toLowerCase();
  const titleLower = title.toLowerCase();
  const text = `${title}\n${body.slice(0, 120)}`.toLowerCase();
  let score = 0;
  // 正向子类词命中（2–4 字中文词/英文词；4 字纯中文复合词同步拆双字子词，避免「商战职场」「实业崛起」全 0 分）
  const tokens = [...new Set(hint.split(/[\s/／、,，+＋|｜:：（）()【】\[\]]+/).filter((t) => t.length >= 2))];
  const subTokens = new Set();
  for (const tok of tokens) {
    if (titleLower.includes(tok)) score += 6;
    else if (text.includes(tok)) score += 2;
    if (/^[\u4e00-\u9fff]{4}$/.test(tok)) {
      subTokens.add(tok.slice(0, 2));
      subTokens.add(tok.slice(2, 4));
    }
  }
  for (const sub of subTokens) {
    if (tokens.includes(sub)) continue;
    if (titleLower.includes(sub)) score += 3;
    else if (text.includes(sub)) score += 1;
  }
  // 高频防串台加减分（抗战谍战 vs 古代权谋；无CP vs 恋爱；退宗仙侠 vs 烤红薯迪化；星际向哨 vs 现代丧尸；实业商战 vs 官场）
  if (/无cp|无感情线|搞事业|纯破案/.test(hint)) {
    if (/无cp|破案|查案|直播|事业|算账|兽语|刑侦/.test(text)) score += 5;
    if (/恋爱|暧昧|甜宠|霸总|追妻|吻|心动|告白|婚/.test(title)) score -= 6;
  }
  if (/谍战|抗战|民国|特工|军统/.test(hint)) {
    if (/谍战|抗战|民国|电台|特工|暗杀|密电/.test(text)) score += 6;
    if (/古代|退婚|金銮|朝堂|王爷|皇帝|嫡女/.test(title)) score -= 6;
  }
  if (/退宗|宗门|修仙|剑修|长生/.test(hint)) {
    if (/退宗|宗门|修仙|剑|筑基|灵根|长老/.test(text)) score += 4;
    if (/烤红薯|种田|美食|摆摊/.test(text)) score -= 4;
  }
  if (/星际|向哨|哨兵|向导|精神海|荒星/.test(hint)) {
    if (/星际|向哨|哨兵|向导|精神海|精神体|抑制剂|荒星|星舰|污染/.test(text)) score += 6;
    if (/丧尸|房车|防盗门|小区|亲戚/.test(title)) score -= 2;
  }
  if (/商战|实业|职场|技改|工厂|国企|制造业|机床|重工|市场部|策划/.test(hint)) {
    if (/实业|技改|工厂|机床|母机|专利|商战|收购|产线|报价|车间|订单|股权|职场|市场部|策划|方案|博弈/.test(text)) score += 6;
    if (/官场|仕途|县长|政绩|纪委/.test(title) && !/官场|仕途/.test(hint)) score -= 2;
  }
  if (/神仙婆婆|大院互助|婆母/.test(hint)) {
    if (/婆婆|婆母|大院|小姑子|护短|政治处/.test(text)) score += 4;
  }
  return score;
}


function premisePath(project) {
  return bookLayout(project).path('premise');
}

module.exports = { ancestors, authorMemoryDir, benchmarkNameCandidates, benchmarkSearchRoots, bookLayout, extractBenchmarkGuardrails, extractBenchmarkPlotRecall, extractMarkdownSection, findBenchmarkStyleFile, findPrimaryBenchmarkDir, findPrimaryBenchmarkName, findWorkspace, hasBookLevelMemory, memoryStateKind, ownNames, rawPrimaryBenchmarkValues, scoreOverlap, scoreSliceForGenre, premisePath };
