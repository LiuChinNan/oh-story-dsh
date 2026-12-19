#!/usr/bin/env node
/**
 * Deterministic 分鏡 → 正本(Sequence) → 切點(chapter-cuts) projection verifier for story-long-write.
 *
 * Usage:
 *   node scripts/check-storyboard-projection.js --book <书目录> --chapter <N> [--json] [--strict]
 *   node scripts/check-storyboard-projection.js --book <书目录> [--json] [--strict]
 * Exit: 0 = pass, 1 = blocking failures, 2 = invalid invocation.
 *
 * The 分鏡 is the source, the 正本 is where its scenes are written, and a 切點 is the chapter view
 * over those scenes (references/flow-storyboard.md). A 分鏡 carries `id` and `revision`; a
 * `Sequence.Scene` and a `ChapterCut` carry the stamp they were projected with in
 * `storyboard { storyboard_slug, revision }`. This checker asks whether the three are the same
 * document at the same revision:
 *   - a 分鏡 exists but the chapter has no `Sequence.Scene`: the 分鏡 was never written into the 正本;
 *   - a scene of that chapter with no stamp: that 場 did not come from any 分鏡;
 *   - the two ids differ: the 正本 was not projected from this 分鏡;
 *   - the two revisions differ: the 正本 is older than its own 分鏡, so re-project from the 分鏡;
 *   - scenes exist but `chapter-cuts.json` has no cut for the chapter: the chapter view is missing;
 *   - the cut's stamp is a different 分鏡 or an older revision;
 *   - a stamp that points at a 分鏡 file which is not there: the projection names a source that is gone;
 *   - the cut's `cast` is not exactly the roster built from those scenes.
 *   Nothing at all for the chapter is a skip, not an error (a book without 分鏡 keeps writing 正本 directly).
 *
 * The roster rule is the projection rule in references/flow-storyboard.md（出场顺序＝各場 present_ids
 * 按場序去重）: a name the cut lists that no scene puts on stage, and a name some scene puts on
 * stage that the cut left out, are both blocking. The same people in a different order is a 提醒 in
 * `warnings` only: warnings never change `errors`, `ok` or the exit code, and --strict keeps
 * meaning one extra blocking check (a chapter whose scenes exist with no 分鏡 source).
 *
 * Both sides of the roster are core `Ref` strings (`character:<id>`), so one string is one person
 * and the two lists can be compared by value.
 *
 * Path logic comes from layout.js and is never built here: a 分鏡 has three dialect names, the
 * outline directory may be a legacy one, and a chapter is found inside the 正本's `scenes[].chapter`
 * (`layout.sequenceFile(chapter)`), not in a file name. The projector (project-storyboard.js) uses
 * the same two resolvers, so the checker and the writer agree on which files are which.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutModule = require('./layout.js')

const USAGE = '用法: node scripts/check-storyboard-projection.js --book <书目录> [--chapter <N>] [--json] [--strict]\n'
/** A stamp every projected record is written with; the field names the checker names in its own words. */
const STAMP_FIELDS = ['storyboard_slug', 'revision']
const STAMP_LABELS = { storyboard_slug: '分镜 slug', revision: '修订版号' }
const CUTS_FILE = 'chapter-cuts.json'
const SEQUENCE_NAME = /^sequence-.*\.json$/u

function isFile(target) {
  return fs.existsSync(target) && fs.statSync(target).isFile()
}

function readJson(file, label) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { document: null, reason: `无法读取${label}：${file}` }
  }
  try {
    return { document: JSON.parse(text), reason: null }
  } catch (error) {
    return { document: null, reason: `${label} JSON 解析失败：${file}（${error.message}）` }
  }
}

function scenesOf(document) {
  return document !== null && typeof document === 'object' && Array.isArray(document.scenes) ? document.scenes : []
}

/** The 分鏡 file: layout resolves its three dialect names and any legacy outline dir. Without an
 * outline directory there is nothing to find, so use the creation path layout would write to. */
function storyboardFile(layout, chapter) {
  return layout.dirs.outline ? layout.path('storyboard', chapter) : layout.writePath('storyboard', chapter)
}

/**
 * The `storyboard` stamp of a projected record (a `Sequence.Scene` or a `ChapterCut`), or null when
 * it carries none. null means "not projected", which is a blocking gap, not an empty stamp.
 */
function stampOf(record) {
  const stamp = record && typeof record === 'object' ? record.storyboard : null
  if (stamp === null || typeof stamp !== 'object' || Array.isArray(stamp)) return null
  return { storyboard_slug: stamp.storyboard_slug ?? null, revision: stamp.revision ?? null }
}

/** The chapter's scenes in 場序 (`order`): that order is what a cut's cast must follow. */
function chapterScenes(document, chapter) {
  return scenesOf(document)
    .filter((scene) => scene !== null && typeof scene === 'object' && scene.chapter === chapter)
    .sort((left, right) => (Number(left.order) || 0) - (Number(right.order) || 0))
}

/**
 * The union of an ordered scene list's `present_ids`, in order of first appearance: that order is
 * the projection rule for 出场顺序 (references/flow-storyboard.md：出场顺序＝各場 present_ids 按場序去重).
 * null means "there is no scene here", which skips the roster comparison. `where` names the scene
 * so a message can point at one place.
 */
function rosterOf(scenes) {
  if (!Array.isArray(scenes) || scenes.length === 0) return null
  const order = []
  const where = new Map()
  scenes.forEach((scene, index) => {
    const present = scene && typeof scene === 'object' && Array.isArray(scene.present_ids) ? scene.present_ids : []
    const label = `scenes[${String(scene && scene.id ? scene.id : index)}].present_ids`
    for (const name of present) {
      if (typeof name !== 'string' || name === '' || where.has(name)) continue
      order.push(name)
      where.set(name, label)
    }
  })
  return { order, where }
}

/** A cut's `cast`: a list of core `Ref` strings. An absent cast is an empty list here, because a
 * cut is the projection's output: no cast means nobody was projected into it, which is reportable. */
function castOf(cut) {
  const cast = cut && typeof cut === 'object' ? cut.cast : undefined
  if (!Array.isArray(cast)) return []
  return cast.filter((name) => typeof name === 'string' && name !== '')
}

/** One scene, named by its id so an error points at a place instead of an index the author must count. */
function sceneLabel(scene, index) {
  return scene && typeof scene === 'object' && typeof scene.id === 'string' && scene.id !== '' ? `第 ${String(index + 1)} 場（id「${scene.id}」）` : `第 ${String(index + 1)} 場`
}

/**
 * Compare one chapter's 分鏡, its 正本 scenes and its cut. All three missing is a skip, not an
 * error. Under --strict a chapter whose scenes exist with no 分鏡 source is reported too, because
 * a new chapter must lay out the 分鏡 before the 正本 copies it (references/flow-storyboard.md).
 */
function check(layout, chapter, options = {}) {
  const errors = []
  const warnings = []
  const boardPath = storyboardFile(layout, chapter)
  const sequencePath = layout.sequenceFile(chapter)
  const cutsPath = path.join(layout.dirs.outline || '', CUTS_FILE)
  const hasBoard = isFile(boardPath)
  const boardRel = layout.rel(boardPath)
  const cutsRel = layout.rel(cutsPath)

  const board = hasBoard ? readJson(boardPath, '分镜') : { document: null, reason: null }
  if (board.reason) errors.push(board.reason)
  const sequence = sequencePath === null ? { document: null, reason: null } : readJson(sequencePath, 'Sequence')
  if (sequence.reason) errors.push(sequence.reason)
  const cuts = isFile(cutsPath) ? readJson(cutsPath, '切點表') : { document: null, reason: null }
  if (cuts.reason) errors.push(cuts.reason)

  const scenes = sequencePath === null ? [] : chapterScenes(sequence.document, chapter)
  const sequenceRel = sequencePath === null ? null : layout.rel(sequencePath)
  const rows = cuts.document !== null && Array.isArray(cuts.document.cuts) ? cuts.document.cuts : []
  const cut = rows.find((row) => row !== null && typeof row === 'object' && row.chapter === chapter)

  if (!hasBoard && sequencePath === null && cut === undefined) {
    return { ok: errors.length === 0, chapter, storyboard: null, stamp: null, errors, warnings }
  }

  const hasId = board.document !== null && board.document.id !== undefined && board.document.id !== null
  const hasRevision = board.document !== null && Number.isInteger(board.document.revision)
  const storyboard = hasBoard && hasId
    ? { id: board.document.id, revision: hasRevision ? board.document.revision : null, file: boardRel }
    : null
  const stamp = cut === undefined ? null : stampOf(cut)

  // 1. a 分鏡 is there, but the chapter has no scene in the 正本: it was never projected.
  if (hasBoard && scenes.length === 0) {
    errors.push(`${boardRel} 在那裡，但第 ${String(chapter)} 章沒有任何 Sequence.Scene：分鏡沒有寫進正本，先把它投影進 sequence 檔`)
  }

  // 2. the 分鏡 itself has no identity, so nothing can be checked against it.
  if (hasBoard && (!hasId || !hasRevision)) {
    const missing = STAMP_FIELDS.filter((key) => (key === 'revision' ? !hasRevision : !hasId))
      .map((key) => `${key}（${STAMP_LABELS[key]}）`)
    errors.push(`${boardRel} 缺 ${missing.join('、')}：正本與切點無法記這份分鏡的身份`)
  }

  // 3. every scene of this chapter must carry the 分鏡's own stamp.
  const compare = (where, value) => {
    if (value === null) {
      errors.push(`${sequenceRel} 的 ${where} 沒有 storyboard 戳記：這一場不是從任何分鏡投影來的`)
      return
    }
    if (String(value.storyboard_slug) !== String(board.document.id)) {
      errors.push(`${sequenceRel} 的 ${where} 記的是分鏡 slug「${String(value.storyboard_slug)}」，${boardRel} 的 id 是「${String(board.document.id)}」：兩份不是同一個分鏡，正本要按這份分鏡重新投影`)
    }
    if (value.revision !== board.document.revision) {
      errors.push(`${sequenceRel} 的 ${where} 記的 revision 是 ${String(value.revision)}，${boardRel} 的 revision 是 ${String(board.document.revision)}：正本比它的分鏡舊（分鏡已改到第 ${String(board.document.revision)} 版），回分鏡重投影，不直接改正本`)
    }
  }
  const cellStamps = scenes.map((scene, index) => ({ where: sceneLabel(scene, index), value: stampOf(scene) }))
  if (hasBoard && hasId && hasRevision) {
    for (const cell of cellStamps) compare(cell.where, cell.value)
  }

  // 4. scenes exist, so the chapter must have a cut to view them.
  if (scenes.length > 0 && cut === undefined) {
    errors.push(`第 ${String(chapter)} 章有 Sequence.Scene 但 chapter-cuts.json 沒有對應切點`)
  }

  // 5. the cut is the same chapter view only when it names the same 分鏡 at the same revision.
  if (cut !== undefined && hasBoard && hasId && hasRevision) {
    compare(`切點「${String(cut.cut_slug ?? '')}」`, stampOf(cut))
  }

  // 5b. a stamp that points at a 分鏡 file that is not here is a pointer into nothing.
  if (!hasBoard && (cellStamps.some((cell) => cell.value !== null) || stampOf(cut) !== null)) {
    const value = stampOf(cut) ?? cellStamps.find((cell) => cell.value !== null).value
    errors.push(`${boardRel} 不存在，但正本或切點記著分鏡 slug「${String(value.storyboard_slug)}」（修订 ${String(value.revision)}）：戳記指向一份不在這裡的分鏡`)
  }

  // 6. 兩邊都是 core Ref，同一個字串就是同一個人，所以名單可以直接比。
  if (cut !== undefined && scenes.length > 0) {
    const cast = castOf(cut)
    const roster = rosterOf(scenes)
    const inRoster = new Set(roster.order)
    const inCast = new Set(cast)
    for (const name of cast) {
      if (inRoster.has(name)) continue
      errors.push(`${cutsRel} 的切點「${String(cut.cut_slug ?? '')}」cast 有「${name}」，但 ${sequenceRel} 各場的 present_ids 都沒有他：這一章他沒有出場，要嘛從 cast 刪掉，要嘛在分鏡裡讓他出場`)
    }
    for (const name of roster.order) {
      if (inCast.has(name)) continue
      errors.push(`${sequenceRel} 的 ${roster.where.get(name)} 有「${name}」，但 ${cutsRel} 的切點「${String(cut.cut_slug ?? '')}」cast 沒有他：把他補進 cast，或從那場的人名單裡刪掉`)
    }
    // 同一批人、只有順序不同：那是「出场顺序＝各場 present_ids 按場序去重」被違反。
    // 只提醒，不進 errors，也不影響 ok 與結束碼（--strict 的意義照舊只有第 7 條）。
    const sameOrder = cast.length === roster.order.length && cast.every((name, index) => roster.order[index] === name)
    const samePeople = new Set(cast).size === cast.length && cast.length === roster.order.length && cast.every((name) => inRoster.has(name))
    if (!sameOrder && samePeople) {
      warnings.push(`${cutsRel} 的切點「${String(cut.cut_slug ?? '')}」cast 順序是 ${cast.join('、')}，${sequenceRel} 各場 present_ids 第一次出現的順序是 ${roster.order.join('、')}：人是一樣的人，順序按場序去重才对，照分鏡重排 cast`)
    }
  }

  // 7. --strict: a chapter whose scenes exist with no 分鏡 source at all.
  if (options.strict && scenes.length > 0 && !hasBoard) {
    errors.push(`第 ${String(chapter)} 章的正本有場景卻沒有分鏡來源：${boardRel} 不存在（--strict：要先排分鏡再投影正本）`)
  }

  return { ok: errors.length === 0, chapter, storyboard, stamp, errors, warnings }
}

function parseArgs(argv) {
  const parsed = { json: false, strict: false, book: null, chapter: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') parsed.json = true
    else if (arg === '--strict') parsed.strict = true
    else if (arg === '--book') parsed.book = argv[(index += 1)] || null
    else if (arg === '--chapter') {
      const value = Number(argv[(index += 1)])
      if (!Number.isSafeInteger(value) || value < 1) return null
      parsed.chapter = value
    } else return null
  }
  if (parsed.book === null) return null
  return parsed
}

/**
 * Every chapter the book can check: one with a 分鏡 file, one a 正本's `scenes[].chapter` names, or
 * one `chapter-cuts.json` cuts. A chapter number is read out of the documents, never from a name.
 */
function scanChapters(layout) {
  const dir = layout.dirs.outline
  if (!dir || !fs.existsSync(dir)) return []
  const chapters = new Set()
  const add = (value) => {
    const number = Number(value)
    if (Number.isSafeInteger(number) && number >= 1) chapters.add(number)
  }
  for (const name of fs.readdirSync(dir)) {
    for (const digits of name.match(/\d{1,4}/gu) || []) {
      if (layoutModule.specNameCandidates('storyboard', Number(digits)).includes(name)) add(digits)
    }
    if (SEQUENCE_NAME.test(name)) {
      const document = readJson(path.join(dir, name), 'Sequence').document
      for (const scene of scenesOf(document)) if (scene !== null && typeof scene === 'object') add(scene.chapter)
    }
    if (name === CUTS_FILE) {
      const document = readJson(path.join(dir, name), '切點表').document
      for (const row of document !== null && typeof document === 'object' && Array.isArray(document.cuts) ? document.cuts : []) {
        if (row !== null && typeof row === 'object') add(row.chapter)
      }
    }
  }
  return Array.from(chapters).sort((left, right) => left - right)
}

function describe(report) {
  if (report.storyboard === null && report.stamp === null) return `${report.chapter} 章：跳過（沒有分鏡、沒有該章的正本場景，也沒有切點）`
  const board = report.storyboard === null ? '无分镜' : `分镜 ${report.storyboard.id} 修订 ${String(report.storyboard.revision)}`
  const stamp = report.stamp === null ? '无戳记' : `戳记 ${String(report.stamp.storyboard_slug)} 修订 ${String(report.stamp.revision)}`
  return `${report.chapter} 章：${board} / ${stamp}`
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE)
    return 0
  }
  const parsed = parseArgs(argv)
  if (!parsed) {
    process.stderr.write(USAGE)
    return 2
  }
  let layout
  try {
    layout = layoutModule.resolveBookLayout(path.resolve(parsed.book))
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 2
  }
  const chapters = parsed.chapter === null ? scanChapters(layout) : [parsed.chapter]
  const reports = chapters.map((chapter) => check(layout, chapter, { strict: parsed.strict }))

  if (parsed.json) {
    const body = parsed.chapter === null ? reports : (reports[0] ?? { ok: true, chapter: null, storyboard: null, stamp: null, errors: [], warnings: [] })
    process.stdout.write(`${JSON.stringify(body, null, 2)}\n`)
  } else {
    for (const report of reports) {
      process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${describe(report)}\n`)
      for (const message of report.errors) process.stdout.write(`  阻断 ${message}\n`)
      for (const message of report.warnings) process.stdout.write(`  提醒 ${message}\n`)
    }
    if (reports.length === 0) process.stdout.write('PASS 這本書沒有分鏡、沒有該章的正本場景，也沒有切點，無需核對\n')
  }
  return reports.every((report) => report.ok) ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  check,
  parseArgs,
  scanChapters,
  storyboardFile,
  stampOf,
  chapterScenes,
  castOf,
  rosterOf,
  STAMP_FIELDS,
}
