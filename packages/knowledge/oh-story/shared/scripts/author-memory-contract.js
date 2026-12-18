'use strict';

/** Constants and the error type shared by the author-memory modules. */

const INPUT_SCHEMA_VERSION = 1;

const STATE_SCHEMA_VERSION = 1;

const STATE_MAX_BYTES = 2 * 1024 * 1024;

const VIEW_HARD_CAP_BYTES = 65536;

const PROFILE_MAX_BYTES = 12288;

const JOURNAL_MAX_BYTES = 24576;

const QUERY_MAX_BYTES = 2048;

const ASSERTION_MAX_BYTES = 120;

const LEGACY_ASSERTION_MAX_BYTES = 768;

const QUERY_COMBOS = {
  '正文初稿/续写': ['prose_style', 'story_design'],
  '去AI味/改写': ['prose_style'],
  '设定/大纲': ['story_design', 'workflow', 'interaction'],
  审稿: ['delivery', 'interaction', 'prose_style'],
};

const KINDS = ['prose_style', 'story_design', 'workflow', 'delivery', 'interaction'];

const KIND_TITLES = {
  prose_style: '文风与表达',
  story_design: '故事设计',
  workflow: '创作流程',
  delivery: '交付格式',
  interaction: '协作方式',
};

const SCOPE_LEVELS = ['global', 'genre', 'book', 'workflow'];

const STATUSES = ['active', 'pending', 'conflict', 'rejected', 'superseded'];

const LEGACY_LIVE_STATUSES = ['pending', 'conflict'];

const LEGACY_PENDING_VIEW = '待确认.md';

const CONFIDENCE_LEVELS = ['low', 'medium', 'high'];

const IMPORTANCE_LEVELS = ['low', 'medium', 'high'];

const SOURCES = [
  'explicit_user',
  'accepted_suggestion',
  'repeated_correction',
  'inferred_pattern',
  'manual',
];

const WRITE_SOURCES = ['explicit_user', 'accepted_suggestion', 'manual'];

const RANK = { low: 0, medium: 1, high: 2 };

const STORE_PREFIX = { project: 'AP', book: 'BP' };

const ID_PREFIXES = Object.values(STORE_PREFIX);

const SINGLE_ROOT_BOOK_DIR = 'book-level';

const MEMORY_DIR_NAMES = ['author-memory', '作者記憶', '作者记忆'];

const BOOK_LEVEL_NAMES = ['book-level', '书级', '書級'];

const MIGRATE_PREFIX = 'migrate:';

const NO_CANDIDATES =
  '作者记忆只记作者确认过的习惯，不再记待确认或冲突候选：范围或说法含糊时先问作者一句，' +
  '确认了再记；与已有习惯相反时用 replace 换掉旧条；拿不准就只照做、不记';

const SCOPE_RANK = { book: 0, genre: 1, workflow: 2, global: 3 };

class AuthorMemoryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthorMemoryError';
  }
}

module.exports = { INPUT_SCHEMA_VERSION, STATE_SCHEMA_VERSION, STATE_MAX_BYTES, VIEW_HARD_CAP_BYTES, PROFILE_MAX_BYTES, JOURNAL_MAX_BYTES, QUERY_MAX_BYTES, ASSERTION_MAX_BYTES, LEGACY_ASSERTION_MAX_BYTES, QUERY_COMBOS, KINDS, KIND_TITLES, SCOPE_LEVELS, STATUSES, LEGACY_LIVE_STATUSES, LEGACY_PENDING_VIEW, CONFIDENCE_LEVELS, IMPORTANCE_LEVELS, SOURCES, WRITE_SOURCES, RANK, STORE_PREFIX, ID_PREFIXES, SINGLE_ROOT_BOOK_DIR, MEMORY_DIR_NAMES, BOOK_LEVEL_NAMES, MIGRATE_PREFIX, NO_CANDIDATES, SCOPE_RANK, AuthorMemoryError };
