'use strict';

/**
 * Author-memory stores: where the project-level and book-level stores live,
 * how a workspace resolves to them, and the Store read/write surface.
 */

const fs = require('node:fs');
const path = require('node:path');

const { STATE_SCHEMA_VERSION, STORE_PREFIX, MEMORY_DIR_NAMES, BOOK_LEVEL_NAMES, AuthorMemoryError } = require('./author-memory-contract.js');
const { exists, isPlainObject, readJson, requireCondition } = require('./author-memory-utils.js');
const { cleanText, isDir, isFile, optionalText, sleepMs, validateState, writeSnapshot } = require('./author-memory-model.js');


function withStoreWriteLock(store, fn, { timeoutSeconds = 10.0 } = {}) {
  fs.mkdirSync(store.root, { recursive: true });
  const lockPath = path.join(store.root, '.author-memory.lock');
  const deadline = performance.now() + timeoutSeconds * 1000;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o644);
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        if (performance.now() >= deadline) {
          throw new AuthorMemoryError(
            `author memory lock is busy or stale; retry, or remove ${lockPath} after confirming no write is running`
          );
        }
        sleepMs(50);
        continue;
      }
      throw err;
    }
  }
  try {
    fs.writeSync(fd, Buffer.from(`pid=${process.pid}\n`, 'ascii'));
    fs.fsyncSync(fd);
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(lockPath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        // ignore
      }
    }
  }
}


class Store {
  constructor(kind, root, book) {
    this.kind = kind;
    this.root = root;
    this.book = book;
  }

  get prefix() {
    return STORE_PREFIX[this.kind];
  }

  get statePath() {
    return path.join(this.root, '_author-memory-state.json');
  }

  get label() {
    return this.kind === 'project' ? '项目级' : `书级（${this.book}）`;
  }
}


function realOrResolve(p) {
  const abs = path.resolve(String(p));
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}


function authorMemoryRoot(root) {
  const base = path.join(realOrResolve(root), '.story');
  for (const name of MEMORY_DIR_NAMES) {
    if (exists(path.join(base, name))) return path.join(base, name);
  }
  return path.join(base, 'author-memory');
}


function bookLevelDir(memoryRoot) {
  for (const name of BOOK_LEVEL_NAMES) {
    if (exists(path.join(memoryRoot, name))) return path.join(memoryRoot, name);
  }
  return path.join(memoryRoot, 'book-level');
}


function projectStore(workspace) {
  return new Store('project', authorMemoryRoot(workspace), null);
}


function peekBookName(statePath) {
  if (!exists(statePath)) return null;
  const document = readJson(statePath);
  const name = isPlainObject(document) ? document.book : null;
  return typeof name === 'string' && name.trim() ? name : null;
}


function enclosingWorkspace(workspace) {
  const resolved = realOrResolve(workspace);
  const parentDir = path.dirname(resolved);
  if (parentDir !== resolved && ['长篇', '短篇'].includes(path.basename(parentDir))) {
    return path.dirname(parentDir);
  }
  const own = projectStore(resolved).statePath;
  const ownsProjectStore = exists(own) && peekBookName(own) === null;
  let prev = resolved;
  let ancestor = path.dirname(resolved);
  while (ancestor !== prev) {
    if (exists(path.join(ancestor, '.active-book'))) {
      return ancestor;
    }
    if (!ownsProjectStore) {
      const statePath = projectStore(ancestor).statePath;
      let document = null;
      if (isFile(statePath)) {
        try {
          document = readJson(statePath);
        } catch {
          document = null;
        }
      }
      if (isPlainObject(document) && !Object.prototype.hasOwnProperty.call(document, 'book')) {
        return ancestor;
      }
    }
    prev = ancestor;
    ancestor = path.dirname(ancestor);
  }
  return null;
}


function sameDirectory(first, second) {
  if (exists(first) && exists(second)) {
    try {
      const s1 = fs.statSync(first, { bigint: true });
      const s2 = fs.statSync(second, { bigint: true });
      if (s1.ino !== 0n && s2.ino !== 0n) {
        return s1.dev === s2.dev && s1.ino === s2.ino;
      }
    } catch {
      // fall through
    }
  }
  return realOrResolve(first).toLowerCase() === realOrResolve(second).toLowerCase() &&
    (process.platform === 'win32' || process.platform === 'darwin'
      ? realOrResolve(first).toLowerCase() === realOrResolve(second).toLowerCase()
      : realOrResolve(first) === realOrResolve(second));
}


function isSingleRoot(workspace, bookRoot) {
  if (!bookRoot || !sameDirectory(bookRoot, workspace)) {
    return false;
  }
  const outer = enclosingWorkspace(workspace);
  requireCondition(
    outer === null,
    `${workspace} 是创作工作区 ${outer} 里的一本书，不是单书工作区：--workspace 应传 ${outer}，这个目录放 --book-root`
  );
  return true;
}


function bookMemoryRoot(workspace, bookRoot) {
  const root = authorMemoryRoot(bookRoot);
  return isSingleRoot(workspace, bookRoot) ? bookLevelDir(root) : root;
}


function soleLegacyBookName(project) {
  if (!exists(project.statePath)) return null;
  const document = readJson(project.statePath);
  const items = isPlainObject(document) ? document.items : null;
  const names = new Map();
  if (isPlainObject(items)) {
    for (const item of Object.values(items)) {
      const scope = isPlainObject(item) ? item.scope : null;
      if (
        isPlainObject(scope) &&
        scope.level === 'book' &&
        typeof scope.value === 'string' &&
        scope.value.trim() &&
        ['active', 'pending', 'conflict'].includes(item.status)
      ) {
        const key = scope.value.toLowerCase();
        if (!names.has(key)) names.set(key, scope.value);
      }
    }
  }
  return names.size === 1 ? [...names.values()][0] : null;
}


function bookStore(workspace, bookRoot, book) {
  requireCondition(isDir(bookRoot), `book root does not exist: ${bookRoot}`);
  const resolved = realOrResolve(bookRoot);
  const root = bookMemoryRoot(workspace, bookRoot);
  let name = optionalText(book, 'book', { maxBytes: 180 });
  const stored = peekBookName(path.join(root, '_author-memory-state.json'));
  if (name === null) {
    name = stored;
  } else if (stored !== null) {
    requireCondition(
      name.toLowerCase() === stored.toLowerCase(),
      `--book「${name}」与 ${root} 里记录的书「${stored}」不一致`
    );
  }
  if (name === null && isSingleRoot(workspace, bookRoot)) {
    name = soleLegacyBookName(projectStore(workspace));
  }
  if (name === null) {
    name = cleanText(path.basename(resolved), 'book root name', { maxBytes: 180 });
  }
  return new Store('book', root, name);
}


function relocateMisplacedBookState(workspace, bookRoot) {
  if (!isSingleRoot(workspace, bookRoot)) return;
  const project = projectStore(workspace);
  const misplaced = peekBookName(project.statePath);
  if (misplaced === null) return;
  const target = new Store('book', bookMemoryRoot(workspace, bookRoot), misplaced);
  requireCondition(
    !exists(target.statePath),
    `${project.statePath} 与 ${target.statePath} 都是书级 state，无法自动归位；` +
      `保留修订较新的一份移到 ${target.statePath}，另一份备份后移走再重跑`
  );
  const state = validateState(readJson(project.statePath), { store: target });
  fs.mkdirSync(target.root, { recursive: true });
  fs.renameSync(project.statePath, target.statePath);
  writeSnapshot(target, state);
  writeSnapshot(project, emptyState());
}


function resolveTargetStore(kind, workspace, bookRoot, book) {
  if (kind === 'project') {
    return projectStore(workspace);
  }
  requireCondition(
    bookRoot !== null && bookRoot !== undefined,
    'book 级条目须传 --book-root {书目录}——记忆随书存放在 {书}/.story/author-memory/，不再写进工作区的项目级 store'
  );
  return bookStore(workspace, bookRoot, book);
}


function emptyState(book = null) {
  const state = {
    schema_version: STATE_SCHEMA_VERSION,
    state_revision: 0,
    next_item_number: 1,
    items: {},
    journal: [],
    applied_transactions: {},
  };
  if (book !== null) {
    state.book = book;
  }
  return state;
}

module.exports = { withStoreWriteLock, Store, realOrResolve, authorMemoryRoot, bookLevelDir, projectStore, peekBookName, enclosingWorkspace, sameDirectory, isSingleRoot, bookMemoryRoot, soleLegacyBookName, bookStore, relocateMisplacedBookState, resolveTargetStore, emptyState };
