'use strict';

/**
 * Genre-pack reading: strip frontmatter, slice a genre pack by chapter, and
 * collect the prose techniques and slices the writer prompt embeds.
 */

const { scoreOverlap, scoreSliceForGenre } = require('./writer-prompt-benchmark.js');


function collectProseSlices(text, { allowUnheadedFence = true } = {}) {
  if (!text) return [];
  const lines = text.split('\n');
  const slices = [];
  let i = 0;
  while (i < lines.length) {
    const h = /^###\s+(.+)$/.exec(lines[i]);
    if (h && /(?:切片|片段|原文|锚点)/.test(h[1])) {
      const title = h[1].trim();
      let j = i + 1;
      const fencedLines = [];
      const plainLines = [];
      let inFence = false;
      let sawFence = false;
      while (j < lines.length && (inFence || !/^#{1,3}\s+/.test(lines[j]))) {
        const ln = lines[j];
        if (/^\s*```/.test(ln)) {
          inFence = !inFence;
          sawFence = true;
          j += 1;
          continue;
        }
        if (inFence) {
          fencedLines.push(ln);
        } else if (!sawFence) {
          plainLines.push(ln);
        }
        j += 1;
      }
      const rawLines = sawFence
        ? fencedLines
        : plainLines.filter((ln) => !/^\s*\*{0,2}(?:出处|示范点|来源|基调)\*{0,2}\s*[：:]/.test(ln));
      const cleaned = rawLines
        .map((ln) => ln.replace(/^>\s?/, ''))
        .join('\n')
        .trim();
      if (cleaned) {
        slices.push({ title, body: cleaned });
      }
      i = j;
      continue;
    }
    i += 1;
  }
  if (!slices.length) {
    // 兼容导入书/本书 settings/style.md 使用 `## 原文语感锚点切片` + ```text 代码块
    let k = 0;
    while (k < lines.length) {
      const h2 = /^##\s+(.+)$/.exec(lines[k]);
      if (h2 && /(?:切片|片段|原文|锚点|示例)/.test(h2[1])) {
        const title = h2[1].trim();
        let j = k + 1;
        let inFence = false;
        let current = [];
        let blockIdx = 0;
        while (j < lines.length && (inFence || !/^##\s+/.test(lines[j]))) {
          const ln = lines[j];
          if (/^\s*```/.test(ln)) {
            if (inFence) {
              const cleaned = current.map((x) => x.replace(/^>\s?/, '')).join('\n').trim();
              if (cleaned) {
                blockIdx += 1;
                slices.push({ title: blockIdx === 1 ? title : `${title}（${blockIdx}）`, body: cleaned });
              }
              current = [];
            }
            inFence = !inFence;
          } else if (inFence) {
            current.push(ln);
          }
          j += 1;
        }
        k = j;
        continue;
      }
      k += 1;
    }
  }
  if (!slices.length && allowUnheadedFence) {
    // 兼容无二级/三级切片小节头、直接放 ```text 代码块的 settings/style.md
    let inFence = false;
    let current = [];
    let blockIdx = 0;
    for (let j = 0; j < lines.length; j += 1) {
      const ln = lines[j];
      if (/^\s*```/.test(ln)) {
        if (inFence) {
          const cleaned = current.map((x) => x.replace(/^>\s?/, '')).join('\n').trim();
          if (cleaned) {
            blockIdx += 1;
            slices.push({ title: `原文语感切片${blockIdx}`, body: cleaned });
          }
          current = [];
        }
        inFence = !inFence;
      } else if (inFence) {
        current.push(ln);
      }
    }
  }
  return slices;
}


function extractGenreProseTechniques(rawText) {
  const res = sliceGenrePack(rawText, [4], { includeHeader: false });
  if (!res.sliced) return null;
  const lines = res.text.split('\n');
  const body = /^##\s+4\.\s*正文技巧/.test(lines[0] || '') ? lines.slice(1).join('\n').trim() : res.text.trim();
  return body || null;
}


function extractProseSlices(text, chapter = 1, maxSlices = 2, genreHint = '', opts = {}) {
  const slices = collectProseSlices(text, opts);
  if (!slices.length) return null;
  const toneHint = opts.toneHint || '';
  let picked;
  if (slices.length <= maxSlices) {
    picked = slices;
  } else if (genreHint || toneHint) {
    const start = (Math.max(1, Number(chapter) || 1) - 1) % slices.length;
    const ranked = slices
      .map((s, idx) => ({
        s,
        score:
          (toneHint ? scoreOverlap(s.title, toneHint) * 3 + scoreOverlap(s.body.slice(0, 120), toneHint) : 0) +
          (genreHint ? scoreSliceForGenre(s.title, s.body, genreHint) : 0),
        rot: (idx - start + slices.length) % slices.length,
      }))
      .sort((a, b) => (b.score - a.score) || (a.rot - b.rot));
    picked = ranked.slice(0, maxSlices).map((x) => x.s);
  } else {
    const start = (Math.max(1, Number(chapter) || 1) - 1) % slices.length;
    picked = [];
    for (let k = 0; k < maxSlices; k += 1) {
      picked.push(slices[(start + k) % slices.length]);
    }
  }
  return picked.map((s) => `【${s.title}】\n${s.body}`).join('\n\n');
}


/**
 * 按 5 段标准题材包结构（## 1. 故事线设计 … ## 5. 案例片段）精准切片：
 * - 保留 YAML 后的 # 标题与 > 导语，以及编号在 wantedNums 中的 ## 节；
 * - 若遇非标准/旧自定义包（不含 `## 1. 故事线设计`），优雅回退全文（sliced: false）。
 */
function sliceGenrePack(rawText, wantedNums = [1, 2, 3], options = {}) {
  const src = String(rawText || '').replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const includeHeader = options.includeHeader !== false;
  const body = stripLeadingYamlFrontmatter(src);
  const lines = body.split('\n');
  let fence = null;
  const h2Marks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    const mFence = /^\s{0,3}(`{3,}|~{3,})/.exec(ln);
    if (mFence) {
      if (fence === null) fence = mFence[1];
      else if (mFence[1][0] === fence[0] && mFence[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    const mH2 = /^##\s+(.*\S)\s*$/.exec(ln);
    if (mH2) {
      const title = mH2[1].trim();
      const mNum = /^(\d+)\.\s*(.*)$/.exec(title);
      h2Marks.push({ index: i, title, num: mNum ? Number(mNum[1]) : null });
    }
  }
  const isStandardV5 = h2Marks.some((h) => /^1\.\s*故事线设计$/.test(h.title));
  if (!isStandardV5) {
    return { text: src, sliced: false };
  }
  const wanted = new Set(wantedNums);
  const parts = [];
  if (includeHeader && h2Marks.length) {
    const preamble = lines.slice(0, h2Marks[0].index).join('\n').trim();
    if (preamble) parts.push(preamble);
  }
  for (let idx = 0; idx < h2Marks.length; idx += 1) {
    const mark = h2Marks[idx];
    if (!wanted.has(mark.num)) continue;
    const end = idx + 1 < h2Marks.length ? h2Marks[idx + 1].index : lines.length;
    const chunk = lines.slice(mark.index, end).join('\n').trim();
    if (chunk) parts.push(chunk);
  }
  if (!parts.length) {
    return { text: src, sliced: false };
  }
  return { text: parts.join('\n\n'), sliced: true };
}


function stripLeadingYamlFrontmatter(text) {
  const src = String(text || '').replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) return src;
  const end = src.indexOf('\n---\n', 4);
  if (end === -1) return src;
  return src.slice(end + 5);
}

module.exports = { collectProseSlices, extractGenreProseTechniques, extractProseSlices, sliceGenrePack, stripLeadingYamlFrontmatter };
