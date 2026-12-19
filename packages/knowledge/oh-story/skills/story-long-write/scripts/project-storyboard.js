#!/usr/bin/env node
/**
 * Deterministic 分镜 → 章卡 projection writer for story-long-write.
 *
 * Usage:
 *   node scripts/project-storyboard.js --book <书目录> [--chapter <N>] [--write] [--json]
 * Exit: 0 = nothing blocking, 1 = blocking failures, 2 = invalid invocation.
 *
 * This is the writing half of check-storyboard-projection.js: the 分镜 is the source and the
 * chapter card is its projection (references/flow-storyboard.md). Here the projection is
 * produced, not judged — the same two facts the checker compares are what gets written:
 *   - `sections.storyboard { storyboard_slug, revision }`: which 分镜 and which revision of it
 *     this 细纲 came from;
 *   - `sections.cast`: the 出场名單 built by that checker's `rosterOf` — every scene's
 *     `present_ids` in scene order, deduplicated. No name is invented here.
 *
 * It writes only into an existing chapter card. A 分镜 with no card is a blocking error:
 * 先建立章卡再投影, so a projection never creates a 章 on its own. Without --write nothing is
 * written (試算), and writing the same 分镜 twice leaves identical bytes: the second run finds
 * `changed: false` and leaves the file alone.
 *
 * Path and roster logic are not duplicated: `storyboardFile`, `cardFile` and `rosterOf` come from
 * check-storyboard-projection.js, and every directory comes from layout.js.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutModule = require('./layout.js')
const projectionModule = require('./check-storyboard-projection.js')

const USAGE = '用法: node scripts/project-storyboard.js --book <书目录> [--chapter <N>] [--write] [--json]\n'

function isFile(target) {
  return fs.existsSync(target) && fs.statSync(target).isFile()
}

function readJson(file, label) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { document: null, reason: `無法讀取${label}：${file}` }
  }
  try {
    return { document: JSON.parse(text), reason: null }
  } catch (error) {
    return { document: null, reason: `${label} JSON 解析失敗：${file}（${error.message}）` }
  }
}

/**
 * The projection of one 分镜: the stamp this chapter card must carry, and the 出场名單 built
 * from its scenes. Nothing is invented — a 分镜 without scenes projects no roster (cast: null),
 * which leaves any existing cast untouched.
 */
function project(board) {
  if (board === null || typeof board !== 'object' || Array.isArray(board)) {
    throw new Error('分镜不是物件：project 需要一份分镜文件的内容')
  }
  if (board.id === null || board.id === undefined || board.id === '') {
    throw new Error('分镜沒有 id：章卡的 sections.storyboard.storyboard_slug 要記它，先替這份分镜補 id')
  }
  if (!Number.isSafeInteger(board.revision)) {
    throw new Error(`分镜「${String(board.id)}」的 revision 不是整數：章卡的戳記要記它排在第幾版`)
  }
  const roster = projectionModule.rosterOf(board)
  return {
    stamp: { storyboard_slug: board.id, revision: board.revision },
    cast: roster === null ? null : roster.order,
  }
}

/**
 * A new chapter card with the projection applied. The input card is never touched: its other keys
 * and sections are kept exactly, `sections.storyboard` is replaced, and `sections.cast` is written
 * only when the 分镜 actually names people.
 */
function applyProjection(card, projection) {
  if (card === null || typeof card !== 'object' || Array.isArray(card)) {
    throw new Error('章卡不是物件：applyProjection 需要一份章卡文件的内容')
  }
  if (projection === null || typeof projection !== 'object' || Array.isArray(projection)
    || projection.stamp === null || typeof projection.stamp !== 'object' || Array.isArray(projection.stamp)) {
    throw new Error('投影結果不完整：先叫 project(分镜) 取得戳記與名單')
  }
  const sections = card.sections !== null && typeof card.sections === 'object' && !Array.isArray(card.sections)
    ? { ...card.sections }
    : {}
  sections.storyboard = { ...projection.stamp }
  if (projection.cast !== null) {
    sections.cast = Array.isArray(projection.cast) ? [...projection.cast] : projection.cast
  }
  return { ...card, sections }
}

/**
 * Project one chapter: read its 分镜, read its existing chapter card, and report what the card
 * would become. A chapter without a 分镜 is a skip, not an error.
 */
function projectChapter(layout, chapter, options = {}) {
  const boardPath = projectionModule.storyboardFile(layout, chapter)
  const cardPath = projectionModule.cardFile(layout, chapter)
  const empty = { chapter, ok: true, changed: false, stamp: null, cast: null, errors: [] }
  if (!isFile(boardPath)) return empty

  const failures = (errors) => ({ chapter, ok: false, changed: false, stamp: null, cast: null, errors })
  const board = readJson(boardPath, '分镜')
  if (board.reason) return failures([board.reason])
  if (!isFile(cardPath)) return failures([`${layout.rel(cardPath)} 不存在：先建立章卡再投影`])

  let projection
  try {
    projection = project(board.document)
  } catch (error) {
    return failures([`${layout.rel(boardPath)}：${error.message}`])
  }
  const card = readJson(cardPath, '章卡')
  if (card.reason) return failures([card.reason])
  let next
  try {
    next = applyProjection(card.document, projection)
  } catch (error) {
    return failures([`${layout.rel(cardPath)}：${error.message}`])
  }

  const changed = JSON.stringify(next) !== JSON.stringify(card.document)
  if (options.write && changed) fs.writeFileSync(cardPath, JSON.stringify(next, null, 2) + '\n', 'utf8')
  return { chapter, ok: true, changed, stamp: projection.stamp, cast: projection.cast, errors: [] }
}

function parseArgs(argv) {
  const parsed = { book: null, chapter: null, write: false, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--write') parsed.write = true
    else if (arg === '--json') parsed.json = true
    else if (arg === '--book') {
      const value = argv[(index += 1)]
      if (typeof value !== 'string' || value === '') return null
      parsed.book = value
    } else if (arg === '--chapter') {
      const value = Number(argv[(index += 1)])
      if (!Number.isSafeInteger(value) || value < 1) return null
      parsed.chapter = value
    } else return null
  }
  if (parsed.book === null) return null
  return parsed
}

function describe(report, options) {
  if (report.stamp === null) {
    if (report.errors.length > 0) return `${report.chapter} 章：無法投影`
    return `${report.chapter} 章：跳過（這一章沒有分镜可投影）`
  }
  const mode = options.write ? (report.changed ? '已更新' : '未變更') : '試算'
  const people = report.cast === null ? 0 : report.cast.length
  return `${report.chapter} 章：戳記 ${String(report.stamp.storyboard_slug)} 修訂 ${String(report.stamp.revision)}，出場 ${String(people)} 人（${mode}）`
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
  const chapters = parsed.chapter === null ? projectionModule.scanChapters(layout) : [parsed.chapter]
  const reports = chapters.map((chapter) => projectChapter(layout, chapter, { write: parsed.write }))

  if (parsed.json) {
    const body = parsed.chapter === null
      ? reports
      : (reports[0] ?? { chapter: parsed.chapter, ok: true, changed: false, stamp: null, cast: null, errors: [] })
    process.stdout.write(`${JSON.stringify(body, null, 2)}\n`)
  } else {
    for (const report of reports) {
      process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${describe(report, parsed)}\n`)
      for (const message of report.errors) process.stdout.write(`  阻断 ${message}\n`)
    }
    if (reports.length === 0) process.stdout.write('PASS 這本書沒有分镜，無需投影\n')
  }
  return reports.every((report) => report.ok) ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  project,
  applyProjection,
  projectChapter,
  parseArgs,
  USAGE,
}
