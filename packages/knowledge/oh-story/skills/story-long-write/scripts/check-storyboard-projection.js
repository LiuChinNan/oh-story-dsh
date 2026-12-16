#!/usr/bin/env node
/**
 * Deterministic 分镜 ↔ 细纲 projection verifier for story-long-write.
 *
 * Usage:
 *   node scripts/check-storyboard-projection.js --book <书目录> --chapter <N> [--json] [--strict]
 *   node scripts/check-storyboard-projection.js --book <书目录> [--json] [--strict]
 * Exit: 0 = pass, 1 = blocking failures, 2 = invalid invocation.
 *
 * 分镜 is the source and 细纲 is its projection (references/flow-storyboard.md). A 分镜 carries
 * `id` and `revision`; a chapter card carries the stamp it was projected with in
 * `sections.storyboard { id, revision }`. This checker asks whether the two are the same document
 * at the same revision:
 *   - a 分镜 exists but the card has no stamp: the 细纲 came from nowhere;
 *   - the two ids differ: the card was not projected from this 分镜;
 *   - the two revisions differ: the 细纲 is older than its own 分镜, so re-project from the 分镜;
 *   - the card has a stamp but no 分镜 file: the stamp points at a source that is not there;
 *   - neither exists: skipped, not an error (a book without 分镜 keeps writing 细纲 directly).
 * It compares identity and revision only. The structure of a 分镜 is guarded by
 * check-storyboard-contract.js and the 细纲 fields by check-outline-contract.js.
 *
 * Every path comes from layout.js (`resolveBookLayout`), never from a name built here: a 分镜 has
 * three dialect names, and the outline directory may be a legacy one.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutModule = require('./layout.js')

const USAGE = '用法: node scripts/check-storyboard-projection.js --book <书目录> [--chapter <N>] [--json] [--strict]\n'
/** A stamp the projection is written with; the field names the checker names in its own words. */
const STAMP_FIELDS = ['id', 'revision']
const STAMP_LABELS = { id: '分镜 id', revision: '修订版号' }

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

/** The 分镜 file: layout resolves its three dialect names and any legacy outline dir. Without an
 * outline directory there is nothing to find, so use the creation path layout would write to. */
function storyboardFile(layout, chapter) {
  return layout.dirs.outline ? layout.path('storyboard', chapter) : layout.writePath('storyboard', chapter)
}

/**
 * The chapter card document. layout's chapterOutline entry names the 细纲 Markdown, while the card
 * itself has one canonical name, chapter-{NNN}.json (story-long-write's outline_migrate.js and
 * story-proposal's targets.js both use it), so take the stem layout gives and swap the extension;
 * the directory still comes from layout.
 */
function cardFile(layout, chapter) {
  const dir = layout.dirs.outline || path.join(layout.root, 'outline')
  const stem = path.basename(layoutModule.specName('chapterOutline', 'en', chapter), '.md')
  return path.join(dir, stem + '.json')
}

/** The stamp of a chapter card, or null when it has none. */
function stampOf(card) {
  const sections = card && typeof card === 'object' ? card.sections : null
  const stamp = sections && typeof sections === 'object' ? sections.storyboard : null
  if (!stamp || typeof stamp !== 'object' || Array.isArray(stamp)) return null
  return { id: stamp.id ?? null, revision: stamp.revision ?? null }
}

/**
 * Compare one chapter's 分镜 and chapter card. Both missing is a skip, not an error.
 * Under --strict a chapter card with no 分镜 at all is reported too, because a new book or volume
 * must lay out the 分镜 before projecting the 细纲 (references/flow-storyboard.md 第六节).
 */
function check(layout, chapter, options = {}) {
  const errors = []
  const boardPath = storyboardFile(layout, chapter)
  const cardPath = cardFile(layout, chapter)
  const hasBoard = isFile(boardPath)
  const hasCard = isFile(cardPath)
  const boardRel = layout.rel(boardPath)
  const cardRel = layout.rel(cardPath)

  if (!hasBoard && !hasCard) {
    return { ok: true, chapter, storyboard: null, stamp: null, errors }
  }

  const board = hasBoard ? readJson(boardPath, '分镜') : { document: null, reason: null }
  const card = hasCard ? readJson(cardPath, '章卡') : { document: null, reason: null }
  if (board.reason) errors.push(board.reason)
  if (card.reason) errors.push(card.reason)

  const stamp = stampOf(card.document)
  const hasId = board.document !== null && board.document.id !== undefined && board.document.id !== null
  const hasRevision = board.document !== null && Number.isInteger(board.document.revision)
  const storyboard = hasBoard && hasId
    ? { id: board.document.id, revision: hasRevision ? board.document.revision : null, file: boardRel }
    : null

  // 1. a 分镜 is there but the card carries no stamp: the 细纲 was not projected from it.
  if (hasBoard && !stamp) {
    errors.push(`${cardRel} 的 sections.storyboard（分镜戳记）不存在或不是对象：${boardRel} 在那里，细纲的来历不明`)
  }

  // 2. the card carries a stamp but the 分镜 is not there: the stamp points at a missing source.
  if (stamp && !hasBoard) {
    errors.push(`${cardRel} 的 sections.storyboard 指向分镜 id「${String(stamp.id)}」（修订 ${String(stamp.revision)}），但分镜档不存在：${boardRel}`)
  }

  if (stamp && hasBoard) {
    // 3. the 分镜 itself has no identity, so the card cannot be checked against it.
    if (!hasId || !hasRevision) {
      const missing = STAMP_FIELDS.filter((key) => (key === 'revision' ? !hasRevision : !hasId))
        .map((key) => `${key}（${STAMP_LABELS[key]}）`)
      errors.push(`${boardRel} 缺 ${missing.join('、')}：章卡无法核对这份分镜的身份`)
    } else {
      // 4. both sides must name the same 分镜.
      if (String(stamp.id) !== String(board.document.id)) {
        errors.push(`${cardRel} 的 sections.storyboard.id 是「${String(stamp.id)}」，${boardRel} 的 id 是「${String(board.document.id)}」：两份不是同一个分镜，细纲要按这份分镜重新投影`)
      }
      // 5. and the same revision of it.
      if (stamp.revision !== board.document.revision) {
        errors.push(`${boardRel} 的 revision 是 ${String(board.document.revision)}，${cardRel} 记的是 ${String(stamp.revision)}：细纲比它的分镜旧（分镜已改到第 ${String(board.document.revision)} 版），回分镜重投影，不直接改细纲`)
      }
    }
  }

  // 6. --strict: a 细纲 exists with no 分镜 source at all.
  if (options.strict && hasCard && !hasBoard && !stamp) {
    errors.push(`${cardRel} 没有分镜来源：${boardRel} 不存在，且章卡也没有 sections.storyboard 戳记（--strict：新卷要先排分镜再投影细纲）`)
  }

  return { ok: errors.length === 0, chapter, storyboard, stamp, errors }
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

/** Every chapter that has a 分镜 or a chapter card in the book's outline dir. */
function scanChapters(layout) {
  const dir = layout.dirs.outline
  if (!dir || !fs.existsSync(dir)) return []
  const chapters = new Set()
  for (const name of fs.readdirSync(dir)) {
    for (const digits of name.match(/\d{1,4}/gu) || []) {
      const number = Number(digits)
      if (!Number.isSafeInteger(number) || number < 1) continue
      const isBoard = layoutModule.specNameCandidates('storyboard', number).includes(name)
      const isCard = name === path.basename(cardFile(layout, number))
      if (isBoard || isCard) chapters.add(number)
    }
  }
  return Array.from(chapters).sort((left, right) => left - right)
}

function describe(report) {
  if (report.storyboard === null && report.stamp === null) return `${report.chapter} 章：跳过（没有分镜也没有章卡）`
  const board = report.storyboard === null ? '无分镜' : `分镜 ${report.storyboard.id} 修订 ${String(report.storyboard.revision)}`
  const stamp = report.stamp === null ? '无戳记' : `戳记 ${String(report.stamp.id)} 修订 ${String(report.stamp.revision)}`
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
    const body = parsed.chapter === null ? reports : (reports[0] ?? { ok: true, chapter: null, storyboard: null, stamp: null, errors: [] })
    process.stdout.write(`${JSON.stringify(body, null, 2)}\n`)
  } else {
    for (const report of reports) {
      process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${describe(report)}\n`)
      for (const message of report.errors) process.stdout.write(`  阻断 ${message}\n`)
    }
    if (reports.length === 0) process.stdout.write('PASS 这本书没有分镜也没有章卡，无需核对\n')
  }
  return reports.every((report) => report.ok) ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  check,
  parseArgs,
  scanChapters,
  storyboardFile,
  cardFile,
  stampOf,
  STAMP_FIELDS,
}
