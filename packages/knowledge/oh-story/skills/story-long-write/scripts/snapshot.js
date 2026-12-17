#!/usr/bin/env node
'use strict';
/**
 * snapshot.js - project a Character.State into the generic Snapshot document.
 *
 * `Character.State`（core `$defs.Character.State`）是角色追蹤的主帳；
 * `Snapshot`（`oh-story/snapshot/v1`，references/data/snapshot.schema.json 的複製在
 * story-proposal 那份）是卷邊界的讀取模型：`subject` 決定是誰，`state` 是一串帶型別的
 * 事實（`Snapshot.StateEntry { class_name, value }`）。World／Faction／Character 用的是
 * 同一個 Snapshot 型別，差別只在 subject，所以這段只做投影，不新增任何契約。
 *
 * The library part reads no file and writes none; only the CLI reads a file.
 *
 * Mapping（只列有值的段落，空的陣列或缺的段落不產生條目）:
 *   static_traits[]   -> Character.StaticTrait   （逐字）
 *   dynamic_traits[]  -> Character.DynamicTrait  （逐字）
 *   relations[]       -> Relation.Edge           （需要補形狀，見下）
 *   history[]         -> Character.HistoryEntry  （逐字）
 *   wishes[]          -> Character.Wish          （逐字）
 *   secrets[]         -> Character.HoldingSecret （需要補形狀，見下）
 *   abilities         -> Abilities               （一條，逐字）
 *   body              -> Character.Body          （一條，逐字）
 *   sexual            -> Character.Sexual        （一條，逐字）
 *   純量段落           -> Character.State         （合成一條，只放有值的鍵）
 *
 * Three sections carry a narrower shape than the class their entry names, and those
 * three are the only places this projection adds a key:
 *   - `relations[]` stores only the other end (`target_character_slug`). A
 *     `Relation.Edge` needs both ends and an id, so the edge gets
 *     `from = character:<這份狀態的 id>`, `to = character:<target_character_id>`
 *     and an `id` derived from its position in the list (`rel-0001`). 其餘鍵逐字保留。
 *   - `secrets[]` are plain strings, while `Character.HoldingSecret` is an object whose
 *     required key is `fact_id`, so the string becomes `fact_id`.
 *   - `history[]` is copied verbatim on purpose: core's `Character.HistoryEntry` names
 *     the event `event_id`, while a State history entry records `event_slug`. Keeping
 *     the source key is the honest choice; renaming it would claim a different id type.
 *     That divergence belongs to the contracts, not to this projection.
 *
 * `story_date` is never written: a State records chapter numbers, not story dates, and
 * the Snapshot contract says an unknown date stays missing.
 *
 * Every `class_name` is checked against core `$defs` before it is written, so an entry
 * can never name a type that does not exist.
 *
 * CLI:
 *   node snapshot.js project --file <state.json> --volume <N> [--chapter <N>] [--json]
 *
 * Exit codes: 0 ok, 1 read or input error, 2 usage error.
 *
 * Export:
 *   projectCharacterSnapshot(state, options) -> a Snapshot document
 *   CLASS_NAMES                              -> 段落 -> class_name 的對照表
 *   SCALAR_FIELDS                            -> 合成進 Character.State 條目的純量欄位
 *   parseArgs                                -> CLI 參數解析
 */

const fs = require('node:fs');
const path = require('node:path');

const { readJsonFile } = require('./fs-safe.js');
const { loadSchemaDirectory, validate } = require('./json-schema.js');
const layoutLib = require('./layout.js');
const simCore = require('./sim-core.js');
const triggerLog = require('./trigger_log.js');
const trackingCommit = require('./tracking_commit.js');

const CORE = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8')
);


/** The named points on the snapshot timeline. */
const PHASES = [
  'volume-start', 'volume-end',
  'sequence-start', 'sequence-end',
  'chapter-start', 'chapter-entered', 'during', 'chapter-end',
]

function requirePhase(value) {
  if (!PHASES.includes(value)) {
    throw new TypeError('phase 不是已知的點：' + describe(value) + '（可用：' + PHASES.join('、') + '）')
  }
  return value
}

function requirePointId(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError('options.' + name + ' 必須是非空字串，收到：' + describe(value))
  }
  return value.trim()
}

/** Optional point fields, shared by every projection. */
function pointFields(options) {
  const fields = {}
  if (options.phase !== undefined) fields.phase = requirePhase(options.phase)
  if (options.sequence_id !== undefined) fields.sequence_id = requirePointId(options.sequence_id, 'sequence_id')
  if (options.beat_id !== undefined) fields.beat_id = requirePointId(options.beat_id, 'beat_id')
  return fields
}

const CLASS_NAMES = {  staticTrait: 'Character.StaticTrait',
  dynamicTrait: 'Character.DynamicTrait',
  relation: 'Relation.Edge',
  history: 'Character.HistoryEntry',
  wish: 'Character.Wish',
  secret: 'Character.HoldingSecret',
  abilities: 'Abilities',
  body: 'Character.Body',
  sexual: 'Character.Sexual',
  scalars: 'Character.State',
  review: 'Review',
};

/** 這些欄位不是物件或清單，所以合成成一條 Character.State，value 只放有值的鍵。 */
const SCALAR_FIELDS = [
  'age',
  'name',
  'species_slug',
  'health',
  'stress',
  'life_state',
  'life_changed_at',
  'through_chapter',
  'profile_revision',
];

/** State 裡是清單的段落，順序就是 Snapshot 裡條目的順序。 */
const LIST_SECTIONS = [
  ['static_traits', CLASS_NAMES.staticTrait],
  ['dynamic_traits', CLASS_NAMES.dynamicTrait],
  ['relations', CLASS_NAMES.relation],
  ['history', CLASS_NAMES.history],
  ['wishes', CLASS_NAMES.wish],
  ['secrets', CLASS_NAMES.secret],
]
/** State 裡是單一物件的段落，各產生一條。 */
const OBJECT_SECTIONS = [
  ['abilities', CLASS_NAMES.abilities],
  ['body', CLASS_NAMES.body],
  ['sexual', CLASS_NAMES.sexual],
]

const KNOWN_CLASSES = new Set(
  Object.values(loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')))
    .flatMap((document) => Object.keys(document.$defs ?? {}))
);

function assertKnownClass(className) {
  if (!KNOWN_CLASSES.has(className)) {
    throw new TypeError('class_name「' + className + '」不存在於 module $defs：Snapshot 的條目只能指向真實的型別全名。')
  }
  return className
}

function entry(className, value) {
  return { class_name: assertKnownClass(className), value }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requirePlainObject(value, where) {
  if (!isPlainObject(value)) throw new TypeError(where + ' 必須是一個物件，收到：' + describe(value))
  return value
}

function describe(value) {
  if (value === undefined) return '（缺）'
  try {
    return JSON.stringify(value)
  } catch {
    return typeof value
  }
}

function requirePositiveInteger(value, where) {
  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError(where + ' 必須是從 1 起算的整數，收到：' + describe(value))
  }
  return value
}

function requireRevision(value, where) {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(where + ' 必須是 0 或更大的整數，收到：' + describe(value))
  }
  return value
}

/** 缺的段落當成空清單：不產生條目，也不報錯。放錯形狀就報錯，不猜。 */
function sectionList(state, section) {
  const value = state[section]
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    throw new TypeError('state.' + section + ' 要嘛不存在，要嘛是陣列，收到：' + describe(value))
  }
  return value
}

/**
 * State 只存關係的另一端，而 Relation.Edge 要有兩端與 id，所以兩端由這份狀態自己與
 * target_character_id 湊出，id 用这一份清單裡的位置生成（`rel-0001`）。
 * 這條边的真正身分是兩個角色的 x-tag；id 只是 Edge 契約要求的穩定標籤。
 */
function edgeOf(subjectId, relation, index) {
  const where = 'state.relations[' + String(index) + ']'
  requirePlainObject(relation, where)
  const target = relation.target_character_id
  if (typeof target !== 'string' || target === '') {
    throw new TypeError(where + ' 缺少 target_character_id：沒有另一端就畫不出這條邊。')
  }
  const edge = {
    id: 'rel-' + String(index + 1).padStart(4, '0'),
    from: 'character:' + subjectId,
    to: 'character:' + target,
  }
  for (const [key, value] of Object.entries(relation)) {
    if (key === 'target_character_id') continue
    edge[key] = value
  }
  return edge
}

/** State 的 secrets 是字串；Character.HoldingSecret 要的是物件，必填欄位就是 fact_id。 */
function secretOf(secret, index) {
  const where = 'state.secrets[' + String(index) + ']'
  if (typeof secret === 'string' && secret !== '') return { fact_id: secret }
  if (isPlainObject(secret) && typeof secret.fact_id === 'string' && secret.fact_id !== '') return secret
  throw new TypeError(where + ' 必須是一段秘密文字，或已經帶 fact_id 的物件，收到：' + describe(secret))
}

function objectSection(value, section) {
  if (value === undefined || value === null) return null
  return requirePlainObject(value, 'state.' + section)
}

function scalarsOf(state) {
  const scalars = {}
  for (const field of SCALAR_FIELDS) {
    if (state[field] === undefined || state[field] === null) continue
    scalars[field] = state[field]
  }
  return Object.keys(scalars).length > 0 ? scalars : null
}

/**
 * Project one Character.State into a Snapshot at a volume boundary.
 * options: { volume: 1.., chapter?: ChapterNumber, revision?: 0.. }
 * chapter 省略時沿用 state.through_chapter：那份狀態本來就記了自己重播到第幾章。
 */
function projectCharacterSnapshot(state, options = {}) {
  requirePlainObject(state, 'state')
  requirePlainObject(options, 'options')
  const id = state.character_id
  if (typeof id !== 'string' || id === '') {
    throw new TypeError('state.character_id 必須是非空字串：沒有它就湊不出 subject。')
  }
  const volume = requirePositiveInteger(options.volume, 'options.volume')
  const chapter = options.chapter === undefined
    ? requirePositiveInteger(state.through_chapter, 'state.through_chapter（options.chapter 沒給時要用它當 chapter）')
    : requirePositiveInteger(options.chapter, 'options.chapter')
  const revision = options.revision === undefined ? 0 : requireRevision(options.revision, 'options.revision')

  const entries = []
  for (const [section, className] of LIST_SECTIONS) {
    sectionList(state, section).forEach((item, index) => {
      const where = 'state.' + section + '[' + String(index) + ']'
      if (section === 'relations') {
        entries.push(entry(className, edgeOf(id, item, index)))
        return
      }
      if (section === 'secrets') {
        entries.push(entry(className, secretOf(item, index)))
        return
      }
      // 這些段落的每一筆本來就是那個 class 的形狀，逐字放進去。
      entries.push(entry(className, requirePlainObject(item, where)))
    })
  }
  for (const [section, className] of OBJECT_SECTIONS) {
    const value = objectSection(state[section], section)
    if (value !== null) entries.push(entry(className, value))
  }

  const scalars = scalarsOf(state)
  if (scalars !== null) entries.push(entry(CLASS_NAMES.scalars, scalars))

  // 審核帳本是獨立主帳；快照只留一份唯讀副本，寫入權仍在 Review.Document。
  if (options.review !== undefined && options.review !== null) {
    entries.push(entry(CLASS_NAMES.review, requirePlainObject(options.review, 'options.review')))
  }

  return {
    schema_version: 1,
    kind: 'snapshot',
    subject: 'character:' + id,
    volume,
    chapter,
    ...pointFields(options),
    revision,
    state: entries,
  }
}

/** Entry kinds with a Snapshot projection, and the core class their sections form. */
const SUBJECT_CLASSES = {
  'tracking-character': { subject: 'character', className: 'Character.Current' },
  'tracking-faction': { subject: 'faction', className: 'Faction.State' },
  'tracking-world': { subject: 'world', className: 'World.State' },
}

function subjectMetaOf(document) {
  if (!isPlainObject(document)) return null
  return SUBJECT_CLASSES[document.kind] ?? null
}

/** Living sections only: header and notes are view metadata, not state. */
function livingSectionsOf(document) {
  const sections = isPlainObject(document.sections) ? { ...document.sections } : {}
  delete sections.header
  delete sections.notes
  return sections
}

/**
 * Project a tracking-faction or tracking-world entry into the generic Snapshot.
 * options: { volume: 1.., chapter?: ChapterNumber, revision?: 0.. }
 * chapter/revision default to the entry header when it carries them.
 */
function projectSubjectSnapshot(document, options = {}) {
  const meta = subjectMetaOf(document)
  if (meta === null) {
    throw new TypeError('不支援的文件種類：' + (document && document.kind ? String(document.kind) : describe(document)))
  }
  if (typeof document.id !== 'string' || document.id === '') {
    throw new TypeError('document.id 必須是非空字串：沒有它就湊不出 subject。')
  }
  const header = isPlainObject(document.sections) && isPlainObject(document.sections.header)
    ? document.sections.header
    : {}
  const volume = requirePositiveInteger(options.volume, 'options.volume')
  const chapter = options.chapter === undefined
    ? requirePositiveInteger(header.through_chapter, 'sections.header.through_chapter（options.chapter 沒給時要用它當 chapter）')
    : requirePositiveInteger(options.chapter, 'options.chapter')
  const revision = options.revision === undefined
    ? (Number.isInteger(header.state_revision) && header.state_revision >= 0 ? header.state_revision : 0)
    : requireRevision(options.revision, 'options.revision')
  return {
    schema_version: 1,
    kind: 'snapshot',
    subject: meta.subject + ':' + document.id,
    volume,
    chapter,
    ...pointFields(options),
    revision,
    state: [entry(meta.className, livingSectionsOf(document))],
  }
}

/** One safe file component for a subject, sequence or beat id. */
function safeSegment(value) {
  const cleaned = String(value).replace(/[^A-Za-z0-9._-]+/gu, '-').replace(/^-+|-+$/gu, '')
  return cleaned === '' ? 'x' : cleaned
}

/**
 * Where a snapshot lives: a derived cache under .story/work/snapshots, keyed
 * by subject and point. It is rebuildable and never hand-edited.
 */
function snapshotPath(project, snapshot) {
  if (!isPlainObject(snapshot) || typeof snapshot.subject !== 'string' || snapshot.subject === '') {
    throw new TypeError('snapshot.subject 必須是非空字串')
  }
  if (snapshot.phase === undefined) throw new TypeError('snapshot.phase 必須存在才能落盤')
  requirePhase(snapshot.phase)
  requirePositiveInteger(snapshot.volume, 'snapshot.volume')
  requirePositiveInteger(snapshot.chapter, 'snapshot.chapter')
  const subject = safeSegment(snapshot.subject.replace(':', '-'))
  const stem = [
    'v' + String(snapshot.volume).padStart(3, '0'),
    snapshot.phase,
    'ch' + String(snapshot.chapter).padStart(3, '0'),
    snapshot.sequence_id === undefined ? null : 'seq-' + safeSegment(snapshot.sequence_id),
    snapshot.beat_id === undefined ? null : 'beat-' + safeSegment(snapshot.beat_id),
  ].filter((part) => part !== null).join('-')
  return path.join(path.resolve(String(project)), '.story', 'work', 'snapshots', subject, stem + '.json')
}

/** Write a snapshot to its derived-cache path and return the file. */
function writeSnapshot(project, snapshot) {
  const file = snapshotPath(project, snapshot)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = file + '.tmp-' + String(process.pid) + '-' + String(Date.now())
  try {
    fs.writeFileSync(temp, JSON.stringify(snapshot, null, 2) + '\n', 'utf8')
    fs.renameSync(temp, file)
  } catch (error) {
    try {
      fs.unlinkSync(temp)
    } catch {
      // Nothing to clean up.
    }
    throw error
  }
  return file
}

/** Envelope for one faction or world living-state row. */
function subjectDocument(kind, id, sections) {
  return { schema_version: 1, kind, id, sections }
}

/** Faction and world snapshots from a tracking state at one point. */
function snapshotsForState(state, options = {}) {
  if (!isPlainObject(state)) throw new TypeError('state 必須是物件')
  const documents = []
  for (const [kind, key] of [['tracking-faction', 'factions'], ['tracking-world', 'world']]) {
    const rows = isPlainObject(state[key]) ? state[key] : {}
    for (const id of Object.keys(rows).sort()) {
      documents.push(projectSubjectSnapshot(subjectDocument(kind, id, isPlainObject(rows[id]) ? rows[id] : {}), options))
    }
  }
  return documents
}

/** A point must name the container its phase lives in. */
function validatePoint({ phase, sequence_id, beat_id } = {}) {
  requirePhase(phase)
  if (phase === 'during' && beat_id === undefined) throw new TypeError('during 的點需要 beat_id')
  if (phase !== 'during' && beat_id !== undefined) throw new TypeError('只有 during 的點可以帶 beat_id')
  if ((phase === 'sequence-start' || phase === 'sequence-end') && sequence_id === undefined) {
    throw new TypeError(phase + ' 的點需要 sequence_id')
  }
  return true
}

/**
 * Build every subject snapshot at one point, write them to the work cache and
 * return their rows. Characters come from tracking/personal; factions and
 * world from the checkpoint plus entry files.
 */
/** Every subject snapshot document for one point, without touching disk. */
function snapshotDocuments(project, options = {}) {
  validatePoint(options)
  const layout = layoutLib.resolveBookLayout(project)
  const state = trackingCommit.loadState(project)
  if (options.phase === 'sequence-start' || options.phase === 'sequence-end') {
    return sequenceSnapshotDocuments(project, options, state, layout)
  }
  const chapter = options.chapter === undefined ? state.last_committed_chapter : options.chapter
  if (!Number.isInteger(chapter) || chapter < 1) throw new TypeError('chapter 必須是 >= 1 的整數（還沒有已提交的章就沒有快照）')
  const point = { ...options, chapter }
  const documents = snapshotsForState(state, point)
  const personalDir = path.join(layout.dir('tracking'), 'personal')
  if (fs.existsSync(personalDir)) {
    for (const name of fs.readdirSync(personalDir).filter((file) => file.endsWith('.json')).sort()) {
      const person = JSON.parse(fs.readFileSync(path.join(personalDir, name), 'utf8'))
      documents.push(projectCharacterSnapshot(person, point))
    }
  }
  return documents
}

/** Find a sequence document by id in the outline directory; null when absent. */
function resolveSequence(project, sequenceId) {
  if (typeof sequenceId !== 'string' || sequenceId.trim() === '') return null
  const dir = layoutLib.resolveBookLayout(project).dir('outline')
  if (!fs.existsSync(dir)) return null
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.toLowerCase().endsWith('.json')) continue
    let document
    try {
      document = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
    } catch {
      continue // 壞檔不擋別序列；找不到就是找不到。
    }
    if (isPlainObject(document) && document.kind === 'sequence' && document.id === sequenceId) return document
  }
  return null
}

/**
 * The exact state frame at one sequence boundary, computed from the frozen
 * trigger log（Approach A：checkpoint 是最終狀態，沿著日誌精確回退）。
 * Returns { sequence, chapter, target, values }.
 * chapter: min scene chapter for start, max for end; an explicit
 * options.chapter must fall inside that range. target: just before the first
 * record whose point falls inside the sequence's beats/scenes（進場邊界的
 * chapter-enter／首景 scene-enter 屬於邊界本身，含在起點框架內），or ordinal
 * 0 of the min chapter when nothing lands inside; end: the last record
 * touching the sequence, or the max ordinal found. A missing or empty log
 * inside the range is an explicit error, not a guess.
 */
function sequenceFrame(project, options = {}, state = undefined) {
  const sequenceId = options.sequence_id
  if (typeof sequenceId !== 'string' || sequenceId.trim() === '') {
    throw new TypeError('sequence-start／sequence-end 需要 sequence_id')
  }
  const sequence = resolveSequence(project, sequenceId)
  if (sequence === null) {
    throw new Error('找不到序列「' + sequenceId + '」：outline/ 下沒有 kind=sequence、id 相符的文件；序列邊界不猜。')
  }
  const scenes = Array.isArray(sequence.scenes) ? sequence.scenes.filter(isPlainObject) : []
  const chapters = scenes.map((scene) => scene.chapter).filter((c) => Number.isInteger(c) && c >= 1)
  if (chapters.length === 0) {
    throw new Error('序列「' + sequenceId + '」沒有帶有效章節的場景：無法決定快照章號。')
  }
  const firstChapter = Math.min(...chapters)
  const lastChapter = Math.max(...chapters)
  const chapter = options.phase === 'sequence-start' ? firstChapter : lastChapter
  if (options.chapter !== undefined) {
    if (!Number.isInteger(options.chapter) || options.chapter < firstChapter || options.chapter > lastChapter) {
      throw new Error('--chapter ' + describe(options.chapter) + ' 不在序列「' + sequenceId + '」的章節範圍（第'
        + firstChapter + '–' + lastChapter + '章）。')
    }
  }
  const checkpoint = state === undefined ? trackingCommit.loadState(project) : state
  const throughChapter = Number.isInteger(checkpoint.last_committed_chapter)
    ? Math.max(lastChapter, checkpoint.last_committed_chapter)
    : lastChapter
  const records = []
  for (let chapterNumber = firstChapter; chapterNumber <= throughChapter; chapterNumber += 1) {
    for (const row of triggerLog.readTriggerLog(project, chapterNumber)) {
      if (!isPlainObject(row)) continue
      records.push({ ...row, chapter: Number.isInteger(row.chapter) ? row.chapter : chapterNumber })
    }
  }
  if (!records.some((record) => record.chapter <= lastChapter)) {
    throw new Error('第' + firstChapter + '–' + lastChapter + '章沒有觸發日誌（或日誌是空的）：序列「' + sequenceId
      + '」的歷史框架無法從日誌重建。')
  }
  const sceneIds = new Set(scenes.map((scene) => scene.id).filter((id) => typeof id === 'string' && id))
  const beatIds = new Set(scenes.flatMap((scene) => (Array.isArray(scene.beat_ids) ? scene.beat_ids : []))
    .filter((id) => typeof id === 'string' && id))
  const pointOf = (record) => (isPlainObject(record.point) ? record.point : {})
  const touchesSequence = (record) => {
    const point = pointOf(record)
    return ((point.where === 'scene-enter' || point.where === 'scene-leave') && sceneIds.has(point.id))
      || (point.where === 'beat' && beatIds.has(point.id))
  }
  const insideSequence = (record) => {
    const point = pointOf(record)
    return (point.where === 'scene-leave' && sceneIds.has(point.id)) || (point.where === 'beat' && beatIds.has(point.id))
  }
  const byPoint = (left, right) => (left.chapter - right.chapter)
    || ((Number.isInteger(left.ordinal) ? left.ordinal : 0) - (Number.isInteger(right.ordinal) ? right.ordinal : 0))
  let target
  if (options.phase === 'sequence-start') {
    const inner = records.filter(insideSequence).sort(byPoint)
    target = inner.length > 0
      ? { chapter: inner[0].chapter, ordinal: (Number.isInteger(inner[0].ordinal) ? inner[0].ordinal : 1) - 1 }
      : { chapter: firstChapter, ordinal: 0 }
  } else {
    const touched = records.filter(touchesSequence).sort(byPoint)
    if (touched.length > 0) {
      const last = touched[touched.length - 1]
      target = { chapter: last.chapter, ordinal: Number.isInteger(last.ordinal) ? last.ordinal : 0 }
    } else {
      const maxOrdinal = records.filter((record) => record.chapter === lastChapter)
        .reduce((max, record) => Math.max(max, Number.isInteger(record.ordinal) ? record.ordinal : 0), 0)
      target = { chapter: lastChapter, ordinal: maxOrdinal }
    }
  }
  // Checkpoint 就是最終狀態：角色以 character_slug 為鍵，派系與世界用活狀態。
  const checkpointValues = {
    characters: {},
    factions: isPlainObject(checkpoint.factions) ? checkpoint.factions : {},
    world: isPlainObject(checkpoint.world) ? checkpoint.world : {},
  }
  const personalDir = path.join(layoutLib.resolveBookLayout(project).dir('tracking'), 'personal')
  if (fs.existsSync(personalDir)) {
    for (const name of fs.readdirSync(personalDir).filter((file) => file.endsWith('.json')).sort()) {
      let person
      try {
        person = JSON.parse(fs.readFileSync(path.join(personalDir, name), 'utf8'))
      } catch {
        continue
      }
      if (isPlainObject(person) && typeof person.character_slug === 'string' && person.character_slug !== '') {
        checkpointValues.characters[person.character_slug] = person
      }
    }
  }
  const values = simCore.frameAt(
    {
      values: checkpointValues,
      chapter: Number.isInteger(checkpoint.last_committed_chapter) ? checkpoint.last_committed_chapter : lastChapter,
      // checkpoint 代表的觸發位置由 tracking_commit 寫入；缺了就不是可回放的歷史。
      trigger_position: checkpoint.trigger_position,
    },
    records,
    target
  )
  return { sequence, chapter, target, values }
}

/** Subject snapshots at one sequence boundary, projected from the rewound frame. */
function sequenceSnapshotDocuments(project, options, state, layout) {
  const frame = sequenceFrame(project, options, state)
  const point = { ...options, chapter: frame.chapter }
  const documents = snapshotsForState(
    {
      factions: isPlainObject(frame.values.factions) ? frame.values.factions : {},
      world: isPlainObject(frame.values.world) ? frame.values.world : {},
    },
    point
  )
  const personalDir = path.join(layout.dir('tracking'), 'personal')
  if (fs.existsSync(personalDir)) {
    for (const name of fs.readdirSync(personalDir).filter((file) => file.endsWith('.json')).sort()) {
      const person = JSON.parse(fs.readFileSync(path.join(personalDir, name), 'utf8'))
      const rewound = isPlainObject(frame.values.characters) && typeof person.character_slug === 'string'
        ? frame.values.characters[person.character_slug]
        : undefined
      documents.push(projectCharacterSnapshot(isPlainObject(rewound) ? rewound : person, point))
    }
  }
  return documents
}

/** Build and write every snapshot of one point. */
function buildSnapshots(project, options = {}) {
  return snapshotDocuments(project, options)
    .map((document) => ({ subject: document.subject, phase: document.phase, path: writeSnapshot(project, document) }))
}

/**
 * Compare the would-be snapshots with the work cache. Read-only:
 * action is create, update or unchanged, so a stale cache is visible.
 */
function planSnapshots(project, options = {}) {
  return snapshotDocuments(project, options).map((document) => {
    const file = snapshotPath(project, document)
    const text = JSON.stringify(document, null, 2) + '\n'
    let action = 'create'
    try {
      action = fs.readFileSync(file, 'utf8') === text ? 'unchanged' : 'update'
    } catch {
      // absent -> create
    }
    return { subject: document.subject, phase: document.phase, path: file, action }
  })
}

// --- CLI -------------------------------------------------------------------------
const USAGE = [
  '用法：node snapshot.js project --file <state.json> --volume <N> [--chapter <N>] [--phase <point>] [--sequence <id>] [--beat <id>] [--review <ledger.json>] [--json]',
  '      node snapshot.js build --book <dir> --volume <N> --phase <point> [--chapter <N>] [--sequence <id>] [--beat <id>] [--json]',
  '      node snapshot.js check --book <dir> --volume <N> --phase <point> [--chapter <N>] [--sequence <id>] [--beat <id>] [--json]',
  '',
  'build：從追蹤 checkpoint 與條目檔建立本點的所有 subject 快照，寫入 .story/work/snapshots（可重建的快取）。',
  '  --book      書目錄（必填）',
  '  --volume    卷號，從 1 起算（必填）',
  '  --phase     volume-start／volume-end／sequence-start／sequence-end／chapter-start／chapter-entered／during／chapter-end（必填）',
  '  --chapter   快照截至第幾章；省略時用 checkpoint 的 last_committed_chapter',
  '  --sequence  序列 id；sequence-start／sequence-end 必填',
  '  --beat      beat id；during 必填，其餘不得給',
  '',
  'project：把一份狀態投影成 Snapshot，只讀不寫檔。角色狀態（core $defs.Character.State）、或 tracking-faction／tracking-world 條目檔。',
  '  --file      狀態檔（tracking/personal/<x-tag>.json，或 tracking/factions|world/<id>.json）（必填）',
  '  --volume    這是第幾卷的邊界，從 1 起算（必填）',
  '  --chapter   快照截至第幾章；省略時用狀態裡的 through_chapter',
  '  --phase     volume-start／volume-end／chapter-start／chapter-entered／during／chapter-end；章首與進章後不同',
  '  --sequence  序列 id（序列範圍的點才填）',
  '  --beat      beat id（during 的點才填）',
  '  --review    review 主帳檔（只適用角色狀態）；省略且狀態有 review_id 時讀 .story/reviews/<id>.json',
  '  --json      印出完整的 Snapshot；文字模式印出每個 class_name 的筆數',
  '結束碼：0 成功，1 讀取或輸入錯誤，2 參數錯誤。',
].join('\n')

const COMMANDS = ['project', 'build', 'check']
const VALUE_FLAGS = ['book', 'file', 'volume', 'chapter', 'review', 'phase', 'sequence', 'beat']

/**
 * The Review fragment to embed, or undefined. Reads the ledger only in the CLI layer;
 * the library stays file-free. A review_id that points nowhere is an error, not silence.
 */
function reviewFragmentOf(state, options) {
  let file = options.review
  if (file === undefined && state.review_id !== undefined && state.review_id !== null) {
    const ref = String(state.review_id)
    if (!ref.startsWith('review:')) throw new TypeError('state.review_id 必須是 review:<id>，收到：' + ref)
    file = path.join('.story', 'reviews', ref.slice('review:'.length) + '.json')
  }
  if (file === undefined) return undefined
  const ledger = readJsonFile(file, 'review 帳本')
  const refs = loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data'))
  const review = refs['oh-story/module/review/v1']
  const found = validate(review.$defs['Review.Document'], ledger, review, '$', refs)
  if (found.length > 0) throw new Error('review 帳本 ' + file + ' 不符合 Review.Document：' + found.join('；'))
  return { candidates: ledger.candidates, accepted: ledger.accepted, rejected: ledger.rejected }
}

function usageFailure(problems) {
  process.stderr.write(problems.join('\n') + '\n' + USAGE + '\n')
  return 2
}

function parseArgs(argv) {
  const options = { command: null, file: undefined, volume: undefined, chapter: undefined, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--help' || token === '-h') {
      options.help = true
      continue
    }
    if (token === '--json') {
      options.json = true
      continue
    }
    if (token.startsWith('--')) {
      const name = token.slice(2)
      if (!VALUE_FLAGS.includes(name)) throw new TypeError('不認識的參數：' + token)
      const value = argv[i + 1]
      if (value === undefined) throw new TypeError('--' + name + ' 需要一個值')
      options[name] = value
      i += 1
      continue
    }
    if (options.command === null) {
      options.command = token
      continue
    }
    throw new TypeError('多餘的位置參數：' + token)
  }
  return options
}

function missingRequired(options) {
  const problems = []
  if (options.command === 'build' || options.command === 'check') {
    for (const name of ['book', 'volume', 'phase']) {
      if (!options[name]) problems.push('必填參數缺失：--' + name)
    }
  } else {
    for (const name of ['file', 'volume']) {
      if (!options[name]) problems.push('必填參數缺失：--' + name)
    }
  }
  if (options.command !== null && !COMMANDS.includes(options.command)) {
    problems.push('不認識的子命令：' + options.command + '，這個工具只有 ' + COMMANDS.join('/'))
  }
  return problems
}

function integerFlag(value, name) {
  if (!/^\d+$/.test(String(value))) throw new TypeError('--' + name + ' 必須是整數，收到：' + value)
  return Number(value)
}

function main(argv) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    return usageFailure([error.message])
  }
  if (options.help || options.command === null) {
    const problems = options.command === null && !options.help ? ['缺少子命令：' + COMMANDS.join('/')] : []
    process.stderr.write((problems.length ? problems.join('\n') + '\n' + USAGE : USAGE) + '\n')
    return options.help ? 0 : 2
  }
  const problems = missingRequired(options)
  if (problems.length > 0) return usageFailure(problems)

  if (options.command === 'build') {
    let rows
    try {
      rows = buildSnapshots(options.book, {
        volume: integerFlag(options.volume, 'volume'),
        phase: options.phase,
        chapter: options.chapter === undefined ? undefined : integerFlag(options.chapter, 'chapter'),
        sequence_id: options.sequence,
        beat_id: options.beat,
      })
    } catch (error) {
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n')
      return 1
    }
    if (options.json) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n')
    } else {
      for (const row of rows) process.stdout.write(row.subject + '  ' + row.phase + '  ' + row.path + '\n')
    }
    return 0
  }

  if (options.command === 'check') {
    let rows
    try {
      rows = planSnapshots(options.book, {
        volume: integerFlag(options.volume, 'volume'),
        phase: options.phase,
        chapter: options.chapter === undefined ? undefined : integerFlag(options.chapter, 'chapter'),
        sequence_id: options.sequence,
        beat_id: options.beat,
      })
    } catch (error) {
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n')
      return 1
    }
    if (options.json) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n')
    } else {
      for (const row of rows) process.stdout.write(row.action + '  ' + row.subject + '  ' + row.phase + '  ' + row.path + '\n')
    }
    return rows.some((row) => row.action !== 'unchanged') ? 1 : 0
  }

  let state
  try {
    state = readJsonFile(options.file, '狀態檔')
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n')
    return 1
  }

  let snapshot
  try {
    const meta = subjectMetaOf(state)
    if (meta === null) {
      snapshot = projectCharacterSnapshot(state, {
        volume: integerFlag(options.volume, 'volume'),
        chapter: options.chapter === undefined ? undefined : integerFlag(options.chapter, 'chapter'),
        review: reviewFragmentOf(state, options),
        phase: options.phase,
        sequence_id: options.sequence,
        beat_id: options.beat,
      })
    } else {
      if (options.review !== undefined) throw new TypeError('--review 只適用於角色狀態')
      snapshot = projectSubjectSnapshot(state, {
        volume: integerFlag(options.volume, 'volume'),
        chapter: options.chapter === undefined ? undefined : integerFlag(options.chapter, 'chapter'),
        phase: options.phase,
        sequence_id: options.sequence,
        beat_id: options.beat,
      })
    }
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n')
    return 1
  }

  if (options.json) {
    process.stdout.write(JSON.stringify(snapshot, null, 2) + '\n')
    return 0
  }
  process.stdout.write(snapshot.subject + ' 第 ' + String(snapshot.volume) + ' 卷 第 ' + String(snapshot.chapter) + ' 章邊界（修訂 ' + String(snapshot.revision) + '）\n')
  const counts = new Map()
  for (const item of snapshot.state) counts.set(item.class_name, (counts.get(item.class_name) ?? 0) + 1)
  for (const [className, count] of counts) process.stdout.write('  ' + className + ' ' + String(count) + ' 筆\n')
  return 0
}

if (require.main === module) process.exit(main(process.argv.slice(2)))

module.exports = {
  CLASS_NAMES,
  PHASES,
  SCALAR_FIELDS,
  buildSnapshots,
  parseArgs,
  planSnapshots,
  projectCharacterSnapshot,
  projectSubjectSnapshot,
  resolveSequence,
  sequenceFrame,
  snapshotsForState,
  snapshotDocuments,
  snapshotPath,
  validatePoint,
  writeSnapshot,
}
