'use strict';

/** J rules: the tracking ledger, its context, personal states, derived views and config. */

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const SCRIPT_DIR = __dirname;

const { isDir, isFile, isPlainObject, readJson, rel } = require('./book-lint-utils.js');
const { SPEC_LANGUAGES } = require('./layout.js');

const TRACKING_COMMIT = path.join(SCRIPT_DIR, 'tracking_commit.js');
const STORY_SIM = path.join(SCRIPT_DIR, 'story-sim.js');
const TRACKING_ROOT_REQUIRED = [
  'schema_version', 'book_title', 'last_committed_chapter', 'imported_through_chapter',
  'state_revision', 'context',
];
const TRACKING_ROOT_ALLOWED = new Set([
  ...TRACKING_ROOT_REQUIRED, 'wordcount_records', 'skipped_chapters', 'manifest', 'trigger_position',
]);
const CONTEXT_REQUIRED = ['position', 'long_term_constraints', 'active_character_names', 'continuity_risks'];
const CONTEXT_ALLOWED = new Set([...CONTEXT_REQUIRED, 'recent_chapters', 'next_chapter_commitments']);
const POSITION_KEYS = ['volume', 'volume_start_chapter', 'story_time', 'scene'];


function trackingStatePath(root, layout) {
  const dir = layout.dirs.tracking;
  if (!dir) return undefined;
  const file = path.join(dir, '_tracking-state.json');
  return isFile(file) ? file : undefined;
}


function checkTrackingState(root, statePath, findings) {
  const parsed = readJson(statePath);
  if (!parsed.ok) {
    findings.add('J001', 'error', rel(root, statePath), `_tracking-state.json 不是合法 JSON：${parsed.error.message}`);
    return undefined;
  }
  const state = parsed.value;
  if (!isPlainObject(state)) {
    findings.add('J001', 'error', rel(root, statePath), 'tracking state 必須是物件');
    return undefined;
  }
  const keys = Object.keys(state);
  const missing = TRACKING_ROOT_REQUIRED.filter((key) => !keys.includes(key));
  const unknown = keys.filter((key) => !TRACKING_ROOT_ALLOWED.has(key));
  if (missing.length) findings.add('J001', 'error', rel(root, statePath), `tracking state 缺少 root 鍵：${missing.join('、')}`, { missing });
  if (unknown.length) findings.add('J001', 'error', rel(root, statePath), `tracking state 有未知 root 鍵：${unknown.join('、')}`, { unknown });

  const context = state.context;
  if (!isPlainObject(context)) {
    findings.add('J002', 'error', rel(root, statePath), 'context 必須是物件');
  } else {
    const contextKeys = Object.keys(context);
    const contextMissing = CONTEXT_REQUIRED.filter((key) => !contextKeys.includes(key));
    const contextUnknown = contextKeys.filter((key) => !CONTEXT_ALLOWED.has(key));
    if (contextMissing.length) findings.add('J002', 'error', rel(root, statePath), `context 缺少必填鍵：${contextMissing.join('、')}`);
    if (contextUnknown.length) findings.add('J002', 'error', rel(root, statePath), `context 有未知鍵：${contextUnknown.join('、')}`);
    const position = context.position;
    if (!isPlainObject(position)) {
      findings.add('J003', 'error', rel(root, statePath), 'context.position 必須是物件');
    } else {
      const positionKeys = Object.keys(position);
      const positionMissing = POSITION_KEYS.filter((key) => !positionKeys.includes(key));
      const positionUnknown = positionKeys.filter((key) => !POSITION_KEYS.includes(key));
      if (positionMissing.length) findings.add('J003', 'error', rel(root, statePath), `context.position 缺少必填鍵：${positionMissing.join('、')}`);
      if (positionUnknown.length) findings.add('J003', 'error', rel(root, statePath), `context.position 有未知鍵：${positionUnknown.join('、')}`);
    }
  }

  if (state.wordcount_records !== undefined && !isPlainObject(state.wordcount_records)) {
    findings.add('J004', 'error', rel(root, statePath), 'wordcount_records 必須是物件');
  }
  return state;
}


function checkConfig(root, findings) {
  const file = path.join(root, '.story', 'config.json');
  if (!isFile(file)) return;
  const parsed = readJson(file);
  if (!parsed.ok) {
    findings.add('J005', 'error', rel(root, file), `config.json 不是合法 JSON：${parsed.error.message}`);
    return;
  }
  const config = parsed.value;
  if (!isPlainObject(config)) {
    findings.add('J005', 'error', rel(root, file), 'config.json 必須是物件');
    return;
  }
  const allowed = new Set(['schema_version', 'layout', 'spec_language', 'spec_file_names']);
  const unknown = Object.keys(config).filter((key) => !allowed.has(key));
  if (unknown.length) findings.add('J005', 'error', rel(root, file), `config.json 有未知鍵：${unknown.join('、')}`);
  if (config.layout !== undefined && config.layout !== 'en') {
    findings.add('J005', 'error', rel(root, file), `config.json layout 不合法：${String(config.layout)}`);
  }
  for (const key of ['spec_language', 'spec_file_names']) {
    if (config[key] !== undefined && !SPEC_LANGUAGES.includes(config[key])) {
      findings.add('J005', 'error', rel(root, file), `config.json ${key} 不合法：${String(config[key])}`);
    }
  }
}


function runScript(script, args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 30000 });
  return {
    status: result.status,
    output: `${result.stdout || ''}${result.stderr || ''}`.trim(),
    error: result.error,
  };
}


function checkPersonalStates(root, layout, findings) {
  const tracking = layout.dirs.tracking;
  if (!tracking) return;
  const personal = path.join(tracking, 'personal');
  if (!isDir(personal)) return;
  if (!isFile(STORY_SIM)) return; // deployed without story-sim.js: nothing to delegate to
  const result = runScript(STORY_SIM, ['check-state', personal, '--json'], root);
  if (result.status !== 0) {
    findings.add('J006', 'error', rel(root, personal), 'tracking/personal 的個人狀態未通過 story-sim 驗證', {
      output: result.output.slice(0, 1200),
    });
  }
}


function checkDerivedViews(root, statePath, findings) {
  if (!statePath) return;
  if (!isFile(TRACKING_COMMIT)) return;
  const result = runScript(TRACKING_COMMIT, ['check', '--project', root, '--strict'], root);
  if (result.status !== 0) {
    findings.add('J007', 'error', rel(root, statePath), '派生視圖與 _tracking-state.json 不同步（tracking_commit check --strict）', {
      output: result.output.slice(0, 1600),
    });
  }
}

module.exports = { trackingStatePath, checkTrackingState, checkConfig, runScript, checkPersonalStates, checkDerivedViews };
