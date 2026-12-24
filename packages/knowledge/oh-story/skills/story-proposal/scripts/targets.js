'use strict';
/**
 * targets.js - the logical target registry for story-proposal.
 *
 * A target is an identity, not a path: { kind, id } written "kind:id". The
 * registry resolves it through layout.js so the same target survives legacy
 * directory names and spec_file_names changes. Document paths, section
 * derivation and the ledger stay in proposal.js.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const { ProposalError, isDir, pad } = require('./support.js');

function chapterPath(layout, number) {
  const dir = layout.dir('chapters');
  let names = [];
  try {
    names = fs.readdirSync(dir).sort((left, right) => left.localeCompare(right));
  } catch {
    names = [];
  }
  const pattern = /^(?:第)?(\d{1,5})(?:章|[_\-. ]|$)/;
  const hits = names.filter((name) => name.endsWith('.md') && Number(pattern.exec(name)?.[1]) === number);
  const chHits = names.filter((name) => name === 'ch-' + pad(number, 4) + '.md');
  const all = [...new Set([...hits, ...chHits])];
  if (all.length > 1) throw new ProposalError('章節檔重複，先收斂成一個：第' + number + '章（' + all.join('、') + '）');
  return all.length === 1 ? path.join(dir, all[0]) : path.join(dir, '第' + pad(number, 3) + '章.md');
}

/**
 * The volume plan file (the 12-slot event schedule the simulation writes).
 * story-sim.js takes the author's path, so the canonical name is only the
 * default: an existing `volume-{0,}N.events.json` for that volume wins, the same
 * read-existing/write-canonical rule chapterPath follows.
 */
function volumePlanPath(layout, id) {
  const dir = layout.dir('outline');
  const number = Number(id);
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    names = [];
  }
  const matches = names.filter((name) => {
    const digits = /^volume-(0*\d+)\.events\.json$/iu.exec(name);
    return digits !== null && Number(digits[1]) === number;
  });
  if (matches.length) return path.join(dir, matches.sort((left, right) => left.localeCompare(right))[0]);
  return path.join(dir, 'volume-' + pad(number, 3) + '.events.json');
}

/**
 * One entry per target kind. `singleton` targets have no id; `numeric` ids are
 * canonicalised to their integer form; `tracking` targets are owned by
 * tracking_commit.js and can never be written here; `apply: "external"` means
 * the proposal is a decision only and the owning flow performs the action.
 */
const TARGETS = {
  book: { singleton: true, apply: 'external' },
  'book.config': { singleton: true, path: (layout) => path.join(layout.root, '.story', 'config.json') },
  'rules.project': { singleton: true, apply: 'external' },
  premise: {
    singleton: true,
    path: (layout) => layout.path('premise'),
    document: (layout) => path.join(layout.root, 'settings', 'premise.json'),
  },
  synopsis: {
    singleton: true,
    path: (layout) => layout.path('synopsis'),
    document: (layout) => path.join(layout.root, 'settings', 'synopsis.json'),
  },
  'prose-style': {
    singleton: true,
    path: (layout) => layout.path('style'),
    document: (layout) => path.join(layout.root, 'settings', 'style.json'),
  },
  'relationship-map': {
    singleton: true,
    path: (layout) => layout.path('relationships'),
    document: (layout) => path.join(layout.root, 'settings', 'relationships.json'),
  },
  character: {
    path: (layout, id) => path.join(layout.dir('settings.characters'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'characters', id + '.json'),
  },
  faction: {
    path: (layout, id) => path.join(layout.dir('settings.factions'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'factions', id + '.json'),
  },
  world: {
    path: (layout, id) => path.join(layout.dir('settings.world'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'world', id + '.json'),
  },
  'visual-setting': {
    singleton: true,
    path: (layout) => layout.path('visualAssets'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-assets.json'),
  },
  'image-prompt-set': {
    singleton: true,
    path: (layout) => layout.path('visualPrompts'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-prompts.json'),
  },
  'book-outline': {
    singleton: true,
    path: (layout) => layout.path('outline'),
    document: (layout) => path.join(layout.root, 'outline', 'outline.json'),
  },
  'volume-outline': {
    numeric: true,
    path: (layout, id) => layout.path('volume', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'volume-' + pad(Number(id), 2) + '.json'),
  },
  // 卷綱（12 格事件表）是正典大綱產物，不是衍生快取：提案只記決定，
  // 落盤歸 story-sim.js（plan init/regen/edit/apply/accept/reject），
  // 而那個寫入被這裡的已接受提案擋著（volume-plan-gate.js）。
  'volume-plan': {
    numeric: true,
    apply: 'external',
    path: (layout, id) => volumePlanPath(layout, id),
  },
  'plot-event': {
    path(layout, id) {
      const [volume] = id.split('/');
      return layout.path('volume', Number(volume));
    },
  },
  sequence: {
    numeric: true,
    // 場景落差是審查發現，不是 tracking 的活狀態；accept 只記決定，不寫檔。
    apply: 'external',
    path: (layout, id) => path.join(layout.root, 'outline', 'sequence-' + pad(Number(id), 3) + '.json'),
  },
  'chapter-cuts': {
    singleton: true,
    // 切點表是一份全書 singleton，和大綱正本一樣由 owning flow（分鏡投影、
    // project_layers.js／project-storyboard.js）落盤；accept 只記決定，不寫檔。
    apply: 'external',
    path: (layout) => path.join(layout.root, 'outline', 'chapter-cuts.json'),
  },
  'scene-plan': {
    numeric: true,
    // 場景計畫用自己的檔名，不借用 director 的分鏡（outline/storyboard-{NNN}.json）。
    // `document` 保留：有它才走 mergeDocumentThroughReview 的段落合併，不是整份覆寫。
    path: (layout, id) => path.join(layout.root, 'outline', 'scene-plan-' + pad(Number(id), 3) + '.json'),
    document: (layout, id) => path.join(layout.root, 'outline', 'scene-plan-' + pad(Number(id), 3) + '.json'),
  },
  chapter: { numeric: true, path: (layout, id) => chapterPath(layout, Number(id)) },
  'tracking.state': { singleton: true, tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking.timeline': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.timeline'), id + '.json') },
  'tracking.character': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.characters'), id + '.json') },
  'tracking.personal': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking'), 'personal', id + '.json') },
  'tracking.record': { numeric: true, tracking: true, path: (layout, id) => layout.path('record', Number(id)) },
  // 活狀態在條目檔的 kind，位址跟著存储走；其余 tracking-* 仍是主帳的投影。
  // 一律 tracking: true：accept 仍被拒，寫入歸 tracking_commit.js。
  'tracking-event': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.timeline'), id + '.json') },
  'tracking-knowledge': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-secret': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-promise': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking'), 'foreshadow', id + '.json') },
  'tracking-relation': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-character-state': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.characters'), id + '.json') },
  'tracking-open-thread': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-faction': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.factions'), id + '.json') },
  'tracking-world': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.world'), id + '.json') },
  illustration: { apply: 'external' },
  cover: { singleton: true, apply: 'external' },
  'export.epub': { singleton: true, apply: 'external' },
};

const TARGET_KINDS = Object.keys(TARGETS);

const OPS = ['create', 'replace', 'append', 'delete'];

const SLASH_KINDS = new Set(['plot-event', 'illustration', 'tracking-knowledge', 'tracking-relation']);

/** Parse "kind:id" (or "kind" for a singleton) into a logical target. */
function parseTarget(text) {
  if (typeof text !== 'string' || !text.trim()) throw new ProposalError('target 不能是空字串');
  const trimmed = text.trim();
  const colon = trimmed.indexOf(':');
  const kind = colon < 0 ? trimmed : trimmed.slice(0, colon);
  let id = colon < 0 ? null : trimmed.slice(colon + 1);
  const entry = TARGETS[kind];
  if (!entry) throw new ProposalError('未知的 target kind：' + kind + '（可用：' + TARGET_KINDS.join('、') + '）');
  if (entry.singleton) {
    if (id !== null) throw new ProposalError('target ' + kind + ' 不接受 id');
    return { kind, id: null };
  }
  if (id === null || id === '') throw new ProposalError('target ' + kind + ' 缺少 id');
  if (id.includes('\0') || id.includes('\\') || id.split('/').includes('..')) {
    throw new ProposalError('target id 含非法路徑：' + id);
  }
  if (!SLASH_KINDS.has(kind) && id.includes('/')) {
    throw new ProposalError('target id 不可含 /：' + kind + ':' + id);
  }
  if (kind === 'plot-event' && !/^\d+\/[^/]+$/.test(id)) {
    throw new ProposalError('plot-event 的 id 必須是 <卷號>/<slot 或 eventId>：' + id);
  }
  if (entry.numeric) {
    const number = Number(id);
    if (!Number.isInteger(number) || number < 1 || String(number) !== id.replace(/^0+(?=\d)/, '')) {
      throw new ProposalError('target ' + kind + ' 的 id 必須是正整數：' + id);
    }
    id = String(number);
  }
  return { kind, id };
}

function formatTarget(target) {
  return target.id === null || target.id === undefined ? target.kind : target.kind + ':' + target.id;
}

/** Resolve a logical target to its book-relative path through layout.js. */
function resolveTarget(book, target) {
  const root = path.resolve(book);
  if (!isDir(root)) throw new ProposalError('書目錄不存在：' + root);
  const entry = TARGETS[target.kind];
  if (!entry) throw new ProposalError('未知的 target kind：' + target.kind);
  const layout = layoutModule.resolveBookLayout(root);
  const targetPath = entry.path ? entry.path(layout, target.id) : null;
  const relative = targetPath === null ? null : layout.rel(targetPath);
  const documentPath = entry.document ? entry.document(layout, target.id) : null;
  const writePath = documentPath ?? targetPath;
  return {
    target: { kind: target.kind, id: target.id },
    path: targetPath,
    relative,
    documentPath,
    documentRelative: documentPath === null ? null : layout.rel(documentPath),
    writePath,
    writeRelative: writePath === null ? null : layout.rel(writePath),
    tracking: Boolean(entry.tracking),
    apply: entry.tracking ? 'tracking' : entry.apply || 'file',
  };
}

module.exports = {
  OPS,
  TARGETS,
  TARGET_KINDS,
  formatTarget,
  parseTarget,
  resolveTarget,
};
