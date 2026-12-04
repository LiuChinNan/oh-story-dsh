import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const skills = path.join(repoRoot, 'packages/knowledge/oh-story/skills');
const analyzeScripts = path.join(skills, 'story-long-analyze/scripts');
const layoutPath = path.join(analyzeScripts, 'layout.js');
const inspectScript = path.join(analyzeScripts, 'inspect_existing_assets.js');

function tmpDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'decon-' + name + '-'));
}

function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, 'utf8');
}

function englishTree(root) {
  write(path.join(root, 'source/原文.txt'), '第一章 雨夜');
  write(path.join(root, 'chapters/第001章_摘要.md'), '# 摘要\n開局。');
  write(path.join(root, 'plot/情绪模块.md'), '# 情绪模块');
  write(path.join(root, 'plot/节奏.md'), '# 节奏');
  write(path.join(root, 'plot/故事线.md'), '# 故事线');
  write(path.join(root, 'characters/甲.md'), '# 甲');
  write(path.join(root, 'characters/角色关系.md'), '# 关系');
  write(path.join(root, 'settings/world/天地.md'), '# 天地');
  write(path.join(root, 'report.md'), '# 拆文报告\n共 1 章');
  write(path.join(root, 'style.md'), '# 文风');
  write(path.join(root, 'chapter_index.csv'), [
    'chapter,title,start_line,end_line,char_count,source_locator,chapter_sha256,status',
    '1,開局,1,2,10,原文.txt:1-2,' + '0'.repeat(64) + ',ok',
  ].join('\n'));
}

function legacyTree(root) {
  write(path.join(root, '原文/原文.txt'), '第一章 雨夜');
  write(path.join(root, '章節/第001章_摘要.md'), '# 摘要');
  write(path.join(root, '劇情/情緒模組.md'), '# 情緒模組');
  write(path.join(root, '角色/甲.md'), '# 甲');
  write(path.join(root, '設定/世界觀/天地.md'), '# 天地');
  write(path.join(root, '拆文報告.md'), '# 拆文報告');
  write(path.join(root, '文風.md'), '# 文風');
  write(path.join(root, '人物關係圖/關係.md'), '# 關係');
}

test('resolveDeconstructionLayout exposes the English tree', () => {
  const { resolveDeconstructionLayout } = require_layout();
  const root = tmpDir('en');
  englishTree(root);
  const layout = resolveDeconstructionLayout(root);
  assert.equal(layout.rel(layout.dir('source')), 'source');
  assert.equal(layout.rel(layout.dir('chapters')), 'chapters');
  assert.equal(layout.rel(layout.dir('plot')), 'plot');
  assert.equal(layout.rel(layout.dir('characters')), 'characters');
  assert.equal(layout.rel(layout.dir('settings')), 'settings');
  assert.equal(layout.rel(layout.dir('relations')), 'relations');
  assert.equal(layout.rel(layout.path('report')), 'report.md');
  assert.equal(layout.rel(layout.path('summary')), 'summary.md');
  assert.equal(layout.rel(layout.path('preview')), 'preview.md');
  assert.equal(layout.rel(layout.path('style')), 'style.md');
});

test('legacy zh-TW tree is readable but writes stay canonical', () => {
  const { resolveDeconstructionLayout } = require_layout();
  const root = tmpDir('tw');
  legacyTree(root);
  const layout = resolveDeconstructionLayout(root);
  assert.equal(layout.rel(layout.path('report')), '拆文報告.md');
  assert.equal(layout.rel(layout.path('style')), '文風.md');
  assert.equal(layout.rel(layout.dir('chapters')), '章節');
  assert.equal(layout.rel(layout.dir('plot')), '劇情');
  assert.equal(layout.rel(layout.dir('settings')), '設定');
  assert.equal(layout.rel(layout.dir('relations')), '人物關係圖');
  assert.equal(layout.rel(layout.writePath('report')), 'report.md');
  assert.equal(layout.rel(layout.writeDir('plot')), 'plot');
});

test('resolveBenchmarkLayout maps a copied benchmark tree', () => {
  const { resolveBenchmarkLayout } = require_layout();
  const root = tmpDir('bench');
  write(path.join(root, 'chapters/第001章_摘要.md'), '# 摘要');
  write(path.join(root, 'plot/节奏.md'), '# 节奏');
  write(path.join(root, 'characters/甲.md'), '# 甲');
  write(path.join(root, 'settings/世界觀/天地.md'), '# 天地');
  write(path.join(root, 'style.md'), '# 文风');
  write(path.join(root, 'report.md'), '# 报告');
  const layout = resolveBenchmarkLayout(root);
  assert.equal(layout.rel(layout.dir('chapters')), 'chapters');
  assert.equal(layout.rel(layout.dir('plot')), 'plot');
  assert.equal(layout.rel(layout.dir('characters')), 'characters');
  assert.equal(layout.rel(layout.dir('settings')), 'settings');
  assert.equal(layout.rel(layout.path('style')), 'style.md');
  assert.equal(layout.rel(layout.path('report')), 'report.md');
});

test('inspect_existing_assets recognises the English deconstruction tree', () => {
  const root = tmpDir('inspect');
  englishTree(root);
  const result = spawnSync(process.execPath, [inspectScript, '--root', root, '--expected-chapters', '1', '--compact'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.reusable_assets.report, true);
  assert.equal(payload.reusable_assets.style, true);
  assert.equal(payload.reusable_assets.storyline, true);
  assert.equal(payload.reusable_assets.characters, true);
  assert.equal(payload.reusable_assets.settings, true);
  assert.equal(payload.reusable_assets.chapter_index, true);
  assert.equal(payload.primary_artifacts.emotion_module, true);
  assert.equal(payload.primary_artifacts.rhythm, true);
  assert.equal(payload.chapter_sources.upstream_summary.count, 1);
});

test('manage_analysis_run plans on the English tree', () => {
  const root = tmpDir('plan');
  englishTree(root);
  const result = spawnSync(process.execPath, [path.join(analyzeScripts, 'manage_analysis_run.js'), 'plan', '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
});

test('manage_analysis_run plans on a legacy tree too', () => {
  const root = tmpDir('planlegacy');
  legacyTree(root);
  write(path.join(root, 'chapter_index.csv'), [
    'chapter,title,start_line,end_line,char_count,source_locator,chapter_sha256,status',
    '1,開局,1,2,10,原文.txt:1-2,' + '0'.repeat(64) + ',ok',
  ].join('\n'));
  write(path.join(root, '原文/原文.txt'), '第一章 雨夜。\n');
  const result = spawnSync(process.execPath, [path.join(analyzeScripts, 'manage_analysis_run.js'), 'plan', '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
});

test('analyze scripts contain no legacy directory joins', () => {
  const legacy = /(?:path\.join|path\.resolve)\([^)]*["'](章节|章節|剧情|劇情|角色|设定|設定|人物关系图|人物關係圖|原文)["']/u;
  const offenders = [];
  for (const name of fs.readdirSync(analyzeScripts)) {
    if (!name.endsWith('.js')) continue;
    const text = fs.readFileSync(path.join(analyzeScripts, name), 'utf8');
    if (legacy.test(text)) offenders.push(name);
  }
  assert.deepEqual(offenders, []);
});

function require_layout() {
  if (!fs.existsSync(layoutPath)) {
    assert.fail('missing ' + layoutPath + ' (expected a shared layout module in story-long-analyze/scripts)');
  }
  return createRequire(import.meta.url)(layoutPath);
}