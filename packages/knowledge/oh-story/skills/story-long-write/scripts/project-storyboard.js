#!/usr/bin/env node
/**
 * Deterministic layered projection writer for story-long-write.
 *
 * Usage:
 *   node scripts/project-storyboard.js --book <dir> --chapter <N> [--write] [--json]
 * Exit: 0 = nothing blocking, 1 = blocking failures, 2 = invalid invocation.
 *
 * The 分鏡 is the source and the projection goes down the layers (references/flow-storyboard.md):
 * the 分鏡's scenes are copied into the `Sequence.Scene`s that name them (present_ids plus the
 * board stamp), and the chapter cut is the view over that chapter's scenes (cast = present_ids
 * union in scene order, stamp = the one stamp those scenes agree on). The chapter card is not
 * read or written any more: `chapter-*.json` no longer carries a projection.
 *
 * The two layers themselves are project_layers.js' job; this file only resolves paths, reads the
 * three inputs, and writes back the two files the projection produced. Nothing is invented: a
 * sequence scene whose id the 分鏡 does not have is reported, not cleared, and mixed stamps are an
 * error rather than a guess.
 *
 * Without --write nothing is written (試算). Writing is proposal-gated: --write refuses,
 * exit 1, unless the book's .story/proposals/accepted/ carries accepted items that write
 * `sequence:<N>` and `chapter-cuts` (the flow in references/flow-storyboard.md §四); an
 * unchanged replay writes nothing and stays exit 0. Writing is idempotent: the second run
 * finds the same bytes, reports `changed: false`, and leaves both files alone.
 *
 * Path logic is not duplicated: `storyboardFile` comes from check-storyboard-projection.js, the 正本
 * file comes from `layout.sequenceFile(chapter)` (the same resolver the checker uses), and every
 * directory comes from layout.js.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutModule = require('./layout.js')
const projectionModule = require('./check-storyboard-projection.js')
const layerModule = require('./project_layers.js')

const USAGE = '用法: node project-storyboard.js --book <dir> --chapter <N> [--write] [--json]\n'
const CUTS_FILE = 'chapter-cuts.json'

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

function bytes(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

/** The 正本 file for this chapter. One implementation lives in layout.js, shared with the checker,
 * so this is only the shape the CLI and its tests call it by. */
function sequenceFile(layout, chapter) {
  return layout.sequenceFile(chapter)
}

/**
 * Project one chapter: 分鏡 -> Sequence -> chapter-cuts. Returns { chapter, ok, changed, stamp,
 * cast, errors } and writes only when asked and nothing is blocking.
 */
function projectChapter(layout, chapter, options = {}) {
  const boardPath = projectionModule.storyboardFile(layout, chapter)
  const empty = { chapter, ok: true, changed: false, stamp: null, cast: null, errors: [] }
  const failures = (errors) => ({ chapter, ok: false, changed: false, stamp: null, cast: null, errors })
  const outline = layout.dirs.outline
  if (!outline) return failures([`這本書沒有 outline 目錄：${layout.root}`])

  if (!isFile(boardPath)) return failures([`分鏡檔不存在：${boardPath}`])
  const board = readJson(boardPath, '分鏡')
  if (board.reason !== null) return failures([board.reason])

  const sequencePath = sequenceFile(layout, chapter)
  if (sequencePath === null) return failures([`找不到第 ${String(chapter)} 章所屬的 sequence 檔`])
  const sequence = readJson(sequencePath, 'Sequence')
  if (sequence.reason !== null) return failures([sequence.reason])

  const cutsPath = path.join(outline, CUTS_FILE)
  if (!isFile(cutsPath)) return failures([`${CUTS_FILE} 不存在：${cutsPath}`])
  const cuts = readJson(cutsPath, '切點表')
  if (cuts.reason !== null) return failures([cuts.reason])

  let result
  try {
    result = layerModule.projectLayers({ board: board.document, sequence: sequence.document, cuts: cuts.document })
  } catch (error) {
    return failures([`${boardPath}：${error.message}`])
  }
  if (result.errors.length > 0) {
    const cut = (Array.isArray(result.cuts.cuts) ? result.cuts.cuts : []).find((row) => row.chapter === chapter)
    return {
      chapter,
      ok: false,
      changed: false,
      stamp: cut === undefined || cut.storyboard === undefined ? null : cut.storyboard,
      cast: cut === undefined || cut.cast === undefined ? null : cut.cast,
      errors: result.errors,
    }
  }

  const sequenceBytes = bytes(result.sequence)
  const cutsBytes = bytes(result.cuts)
  const changed = sequenceBytes !== fs.readFileSync(sequencePath, 'utf8') || cutsBytes !== fs.readFileSync(cutsPath, 'utf8')
  if (options.write === true && changed) {
    // Proposal gate (references/flow-storyboard.md §四): a real write needs an
    // accepted proposal for both the sequence and the cuts. An unchanged replay
    // writes nothing, so it never needs the gate. The refusal keeps the dry-run
    // report and names the exact next step.
    const missing = layerModule.missingProposalTargets(layout.root, [sequencePath, cutsPath])
    if (missing.length > 0) {
      const cut = (Array.isArray(result.cuts.cuts) ? result.cuts.cuts : []).find((row) => row.chapter === chapter)
      return {
        chapter,
        ok: false,
        changed: false,
        stamp: cut === undefined || cut.storyboard === undefined ? null : cut.storyboard,
        cast: cut === undefined || cut.cast === undefined ? null : cut.cast,
        errors: [layerModule.proposalGateMessage(layout.root, missing)],
      }
    }
    fs.writeFileSync(sequencePath, sequenceBytes, 'utf8')
    fs.writeFileSync(cutsPath, cutsBytes, 'utf8')
  }

  const cut = (Array.isArray(result.cuts.cuts) ? result.cuts.cuts : []).find((row) => row.chapter === chapter)
  return {
    chapter,
    ok: true,
    changed,
    stamp: cut === undefined || cut.storyboard === undefined ? null : cut.storyboard,
    cast: cut === undefined || cut.cast === undefined ? null : cut.cast,
    errors: [],
  }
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
  if (parsed.book === null || parsed.chapter === null) return null
  return parsed
}

function describe(report, options) {
  if (report.stamp === null && report.errors.length === 0) {
    return `${report.chapter} 章：切點表沒有這一章的切點，只投影 Sequence（${mode(report, options)}）`
  }
  if (report.stamp === null) return `${report.chapter} 章：無法投影`
  const people = report.cast === null ? 0 : report.cast.length
  return `${report.chapter} 章：戳記 ${String(report.stamp.storyboard_slug)} 修訂 ${String(report.stamp.revision)}，出場 ${String(people)} 人（${mode(report, options)}）`
}

function mode(report, options) {
  return options.write ? (report.changed ? '已更新' : '未變更') : '試算'
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE)
    return 0
  }
  const parsed = parseArgs(argv)
  if (parsed === null) {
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
  const report = projectChapter(layout, parsed.chapter, { write: parsed.write })

  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${describe(report, parsed)}\n`)
    for (const message of report.errors) process.stdout.write(`  阻断 ${message}\n`)
  }
  return report.ok ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  USAGE,
  parseArgs,
  sequenceFile,
  projectChapter,
}
