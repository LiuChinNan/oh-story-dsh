'use strict';

/**
 * The read-only consistency check for one book's settings: missing or stale
 * index, name mismatch, duplicate entries and the linked review ledger.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const adultContract = require('./adult.js');
const { isFile, requireBook } = require('./bible-utils.js');
const { buildIndex, findDuplicates, indexPath, personalState, readEntries, stable } = require('./bible-index.js');
const { reviewLedgerFile } = require('./bible-sections.js');


function checkBible(book) {
  const root = requireBook(book);
  const entries = readEntries(root);
  const findings = [];
  for (const entry of entries.formal) {
    const stem = path.basename(entry.path, path.extname(entry.path));
    if (entry.name !== stem) {
      findings.push({ rule: 'name-mismatch', severity: 'error', path: entry.path, message: 'frontmatter name「' + entry.name + '」與檔名「' + stem + '」不一致' });
    }
    if (entry.path.endsWith('.json')) {
      let document = null;
      try {
        document = JSON.parse(fs.readFileSync(path.join(root, entry.path), 'utf8'));
      } catch {
        document = null;
      }
      const identityAge = document?.sections?.identity?.age;
      const slug = document?.sections?.identity?.slug ?? stem;
      // 個人狀態記的是當前章節的年齡；時間跳躍後可以大於 identity.age 的起點。
      const state = personalState(root, slug);
      const sexual = document?.sections?.sexual;
      if (sexual !== undefined) {
        const check = adultContract.adultAgeFindings(identityAge, state?.age);
        for (const item of check.findings) {
          findings.push({ rule: item.rule, severity: 'error', path: entry.path, message: item.message });
        }
      }
      // 設定是作者宣告的基線，個人狀態是當前值；兩邊都有同一個量測時必須一致。
      const body = document?.sections?.body;
      if (body !== undefined) {
        const stateBody = state?.body;
        if (stateBody !== undefined) {
          for (const [key, value] of Object.entries(body)) {
            if (!Number.isInteger(value) || !Number.isInteger(stateBody[key])) continue;
            if (stateBody[key] !== value) {
              findings.push({ rule: 'adult-body-mismatch', severity: 'error', path: entry.path, message: `body.${key} 與個人狀態 body.${key} 不一致（${value} != ${stateBody[key]}）` });
            }
          }
        }
        const gated = ['bust_cm', 'waist_cm', 'hip_cm', 'bust_cup'].filter((key) => body[key] !== undefined);
        if (gated.length) {
          const check = adultContract.adultAgeFindings(identityAge, state?.age);
          for (const item of check.findings) {
            findings.push({ rule: 'adult-minor', severity: 'error', path: entry.path, message: 'body.' + gated.join('/') + '：' + item.message });
          }
        }
      }
    }
  }
  const edgeIds = new Set();
  const characterRelations = [];
  const layout = layoutModule.resolveBookLayout(root);
  const jsonPaths = entries.formal.filter((entry) => entry.path.endsWith('.json')).map((entry) => entry.path);
  for (const name of ['premise.json', 'synopsis.json', 'style.json', 'relationships.json', 'visual-assets.json', 'visual-prompts.json']) {
    const rel = layout.rel(path.join(layout.dir('settings'), name));
    if (isFile(path.join(root, rel))) jsonPaths.push(rel);
  }
  for (const rel of jsonPaths) {
    let document = null;
    try {
      document = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    } catch {
      document = null;
    }
    if (document?.kind === 'relationship-map') {
      for (const edge of document.sections?.edges ?? []) {
        if (typeof edge.id === 'string') edgeIds.add(edge.id);
      }
    }
    if (document?.kind === 'character' && Array.isArray(document.sections?.relations)) {
      for (const id of document.sections.relations) characterRelations.push({ path: rel, id });
    }
    // 帶 review_id 的文件必須找得到它自己的帳本：帳本 id 取自 review_id（review:<帳本 id>），
    // 帳本的 id 要與之相同，subject 要等於文件自己的 <kind>:<document.id>。
    const reviewRef = document?.sections?.review_id;
    if (document !== null && typeof reviewRef === 'string' && reviewRef !== '') {
      const subject = document.kind + ':' + (typeof document.id === 'string' ? document.id : '');
      const ledgerId = reviewRef.startsWith('review:') ? reviewRef.slice('review:'.length) : '';
      const ledgerFile = reviewLedgerFile(layout, ledgerId);
      if (ledgerId === '' || !isFile(ledgerFile)) {
        findings.push({ rule: 'review-ledger-missing', severity: 'error', path: rel, message: 'sections.review_id「' + reviewRef + '」的帳本不存在：' + layout.rel(ledgerFile) });
      } else {
        let ledger = null;
        try {
          ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
        } catch {
          ledger = null;
        }
        if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger) || ledger.id !== ledgerId || ledger.subject !== subject) {
          findings.push({ rule: 'review-ledger-mismatch', severity: 'error', path: rel, message: 'review 帳本與設定文件不符：' + layout.rel(ledgerFile) + ' 應為 id「' + ledgerId + '」subject「' + subject + '」' });
        }
      }
    }
  }
  for (const relation of characterRelations) {
    if (!edgeIds.has(relation.id)) {
      findings.push({ rule: 'relation-edge-missing', severity: 'error', path: relation.path, message: '關係 id 不存在於 relationship-map：' + relation.id });
    }
  }
  for (const group of findDuplicates(entries.formal)) {
    findings.push({
      rule: 'duplicate-name',
      severity: 'warning',
      path: group.members.map((member) => member.path).join(','),
      message: (group.loose ? '近似重複：' : '重複名稱：') + group.members.map((member) => member.name).join('、'),
    });
  }
  const file = indexPath(root);
  if (!isFile(file)) {
    findings.push({ rule: 'index-missing', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '尚未建立設定索引' });
  } else {
    let current;
    try {
      current = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      current = undefined;
    }
    if (current === undefined || stable(current) !== stable(buildIndex(root))) {
      findings.push({ rule: 'index-stale', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '設定索引已過時，請重建' });
    }
  }
  return findings;
}

module.exports = { checkBible };
