'use strict';

/** Constants and the error type shared by the tracking_commit modules. */

const INPUT_SCHEMA_VERSION = 1;

const TRACKING_SCHEMA_VERSION = 4;

const VIEW_HARD_CAP_BYTES = 65536;

const DELTA_TARGET_BYTES = 2048;

const DELTA_MAX_BYTES = 3584;

const CONTEXT_TARGET_BYTES = 8192;

const CONTEXT_MAX_BYTES = 12288;

const SNAPSHOT_TARGET_BYTES = 16384;

const SNAPSHOT_MAX_BYTES = VIEW_HARD_CAP_BYTES;

const SNAPSHOT_ITEM_MAX_BYTES = 600;

const DRAFT_INLINE_SNAPSHOTS_MAX_BYTES = 16384;

const ACTIVE_CHARACTER_MAX = 20;

const CONTEXT_HEADINGS = [
  '## 当前位置',
  '## 长期约束',
  '## 核心角色状态',
  '## 活跃伏笔',
  '## 近三章速记',
  '## 下一章承诺',
  '## 连贯性风险',
];

const FORESHADOW_STATUSES = ['已埋', '已回收', '已过期', '放弃'];

const FORESHADOW_IMPORTANCE = ['高', '中', '低'];

const REVEAL_STATUSES = ['未揭示', '部分揭示', '已揭示'];

const ACTION_ALIASES = {
  add: 'upsert', new: 'upsert', create: 'upsert', update: 'upsert', plant: 'upsert',
  advance: 'upsert', resolve: 'upsert', insert: 'upsert',
  新增: 'upsert', 埋设: 'upsert', 更新: 'upsert', 推进: 'upsert', 回收: 'upsert',
  remove: 'delete', 删除: 'delete',
};

const FORESHADOW_ACTION_STATUS = {
  resolve: '已回收', 回收: '已回收',
  advance: '已埋', 推进: '已埋',
};

const FORESHADOW_KEY_ALIASES = {
  planned_resolution_chapter: 'planned_at_chapter',
  planted_chapter: 'opened_at_chapter',
  planned_chapter: 'planned_at_chapter',
  planned_payoff_chapter: 'planned_at_chapter',
  payoff_chapter: 'planned_at_chapter',
  resolution_chapter: 'planned_at_chapter',
  resolve_chapter: 'planned_at_chapter',
  plant_chapter: 'opened_at_chapter',
  planted: 'opened_at_chapter',
  description: 'summary',
  content: 'summary',
};

const TIMELINE_KEY_ALIASES = {
  time: 'story_time',
  fact: 'objective_fact',
  reveal: 'reveal_status',
};

const INVALID_FILE_CHARS = /[<>:"/\\|?*\x00-\x1f]/;

const FORESHADOW_ID = /^F\d{3,}$/;

const SNAPSHOT_TEXT_FIELDS = ['identity', 'location', 'goal', 'state'];

const SNAPSHOT_LIST_FIELDS = ['abilities_resources', 'relationships', 'open_threads'];

const FACTION_SECTION_KEYS = new Set([
  'stance', 'influence', 'resources', 'claims', 'members', 'relations', 'open_threads', 'secrets', 'header', 'notes',
]);

const WORLD_SECTION_KEYS = new Set(['facts', 'institutions', 'places', 'costs', 'open_threads', 'header', 'notes']);

const FACT_KEYS = new Set(['id', 'fact_id', 'statement']);

const NOTES_KEYS = new Set(['text']);

const EVENT_ID = /^E\d{3,}$/;

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

// Markdown was the prose format; tracking state is data, so its views are
// retired rather than kept as a second serialization. sync-views removes them.
const RETIRED_VIEW_FILES = [
  'context.md',
  '上下文.md',
  'foreshadow.md',
  '伏笔.md',
  '伏筆.md',
  'timeline/author-truth.md',
  'timeline/reader-known.md',
  '时间线/作者真相.md',
  '时间线/读者已知.md',
  '時間線/作者真相.md',
  '時間線/讀者已知.md',
];

const RETIRED_TRACKING_PATHS = [
  '_tracking-meta.json',
  '阶段摘要.md',
  '角色状态.md',
  '时间线.md',
  '摘要',
  '时间线/事件库.json',
  'timeline/events.json',
  ...RETIRED_VIEW_FILES,
];

const RETIRED_ARCHIVE_DIRS = ['_retired-archive', '_旧追踪存档', '_舊追蹤存檔'];

const RETIRED_ARCHIVE_DIR = RETIRED_ARCHIVE_DIRS[0];

const RECOUNT_HINT =
  '修订请用 story-long-write 的 storyctl.js chapter commit（带外用 chapter accept-current-length）' +
  '提交同一份事务，它会重新计数并清理本章工作目录';

const DRAFT_LIMITS = {
  'delta.result': 160,
  'character_changes[].change': 120,
  'foreshadow_changes[].summary': 120,
  'timeline_events[].objective_fact / reader_note': 160,
  'context.position.story_time / scene': 80,
  'character_snapshots.*.identity / location': 80,
  'character_snapshots.*.goal / state': 100,
  'character_snapshots.*.四个列表单项': 200,
  角色快照单文件: 21500,
  逐章记录目标字数: 682,
  逐章记录总量: 1194,
};

const RECORD_SECTIONS = {
  角色变化: 'character_changes',
  伏笔变化: 'foreshadow_changes',
  时间与揭示: 'timeline_events',
  连贯性约束: 'constraints',
  亲密记录: 'intimate',
  本章退役登记: 'retired',
};

const VIEW_LEGACY = Object.freeze({
  'context.md': ['上下文.md'],
  'foreshadow.md': ['伏笔.md', '伏筆.md'],
  'timeline/author-truth.md': ['时间线/作者真相.md', '時間線/作者真相.md'],
  'timeline/reader-known.md': ['时间线/读者已知.md', '時間線/讀者已知.md'],
});

const MANAGED_EMPTY_SUBDIRS = new Set([
  'records', 'characters', 'timeline', 'factions', 'world',
  '逐章记录', '逐章記錄', '角色状态', '角色狀態', '时间线', '時間線', '势力', '勢力', '世界观', '世界觀',
]);

const PROMISE_STATUS = { 已埋: 'planted', 已回收: 'paid', 已过期: 'abandoned', 放弃: 'abandoned' };

const PROMISE_STATUS_BACK = { planted: '已埋', advanced: '已埋', paid: '已回收', abandoned: '放弃' };

const REVEAL_STATUS = { 未揭示: 'hidden', 部分揭示: 'partial', 已揭示: 'revealed' };


class TrackingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TrackingError';
  }
}

module.exports = { INPUT_SCHEMA_VERSION, TRACKING_SCHEMA_VERSION, VIEW_HARD_CAP_BYTES, DELTA_TARGET_BYTES, DELTA_MAX_BYTES, CONTEXT_TARGET_BYTES, CONTEXT_MAX_BYTES, SNAPSHOT_TARGET_BYTES, SNAPSHOT_MAX_BYTES, SNAPSHOT_ITEM_MAX_BYTES, DRAFT_INLINE_SNAPSHOTS_MAX_BYTES, ACTIVE_CHARACTER_MAX, CONTEXT_HEADINGS, FORESHADOW_STATUSES, FORESHADOW_IMPORTANCE, REVEAL_STATUSES, ACTION_ALIASES, FORESHADOW_ACTION_STATUS, FORESHADOW_KEY_ALIASES, TIMELINE_KEY_ALIASES, INVALID_FILE_CHARS, FORESHADOW_ID, SNAPSHOT_TEXT_FIELDS, SNAPSHOT_LIST_FIELDS, FACTION_SECTION_KEYS, WORLD_SECTION_KEYS, FACT_KEYS, NOTES_KEYS, EVENT_ID, WINDOWS_RESERVED_NAMES, RETIRED_TRACKING_PATHS, RETIRED_VIEW_FILES, RETIRED_ARCHIVE_DIRS, RETIRED_ARCHIVE_DIR, RECOUNT_HINT, DRAFT_LIMITS, RECORD_SECTIONS, VIEW_LEGACY, MANAGED_EMPTY_SUBDIRS, PROMISE_STATUS, PROMISE_STATUS_BACK, REVEAL_STATUS, TrackingError };
