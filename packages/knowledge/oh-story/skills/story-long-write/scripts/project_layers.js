#!/usr/bin/env node
/**
 * Layered projection for story-long-write.
 *
 *   storyboard scene  --(1)-->  Sequence.Scene.present_ids + storyboard stamp
 *   Sequence.Scene    --(2)-->  ChapterCut.cast + ChapterCut.storyboard stamp
 *
 * Each layer only copies facts its source already owns; nothing is invented.
 * A chapter cut is a view over the Sequence scenes of that chapter, so its cast
 * is the ordered union of their present_ids and its stamp must be the single
 * stamp those scenes agree on. Inconsistent stamps are an error, never a guess.
 *
 * Usage:
 *   node project_layers.js --input <file.json> [--write] [--json]
 * The input is { board, sequence, cuts } and, with --write, sequence_path and
 * cuts_path. Exit: 0 = no errors, 1 = projection errors, 2 = usage.
 */

'use strict'

const fs = require('fs')

const USAGE = '用法: node project_layers.js --input <file.json> [--write] [--json]\n'

function stampOf(board) {
  if (board === null || typeof board !== 'object' || Array.isArray(board)) {
    throw new Error('分鏡不是物件：project 需要一份分鏡文件')
  }
  if (board.id === null || board.id === undefined || board.id === '') {
    throw new Error('分鏡沒有 id：戳記要記它')
  }
  if (!Number.isSafeInteger(board.revision)) {
    throw new Error(`分鏡「${String(board.id)}」的 revision 不是整數`)
  }
  return { storyboard_slug: board.id, revision: board.revision }
}

function scenesById(board) {
  return new Map((Array.isArray(board.scenes) ? board.scenes : []).map((scene) => [scene.id, scene]))
}

/**
 * Layer 1: every Sequence scene that names a storyboard scene gets that scene's
 * present_ids and the board stamp. Scenes without a source are left untouched and
 * reported, so a partial storyboard cannot silently clear a roster.
 */
function projectSequence(sequence, board) {
  const stamp = stampOf(board)
  const byId = scenesById(board)
  const missing = []
  const scenes = (Array.isArray(sequence.scenes) ? sequence.scenes : []).map((scene) => {
    const source = byId.get(scene.scene_id)
    if (source === undefined) {
      missing.push(scene.scene_id ?? scene.id)
      return scene
    }
    return {
      ...scene,
      present_ids: Array.isArray(source.present_ids) ? [...source.present_ids] : [],
      storyboard: { ...stamp },
    }
  })
  return { sequence: { ...sequence, scenes }, stamp, missing }
}

/**
 * Layer 2: a cut is the chapter view of those scenes. Cast is the ordered union
 * of present_ids (scene order, then the scene's own order), and the stamp is only
 * written when every scene of the chapter carries the same one.
 */
function projectCuts(cuts, sequence) {
  const errors = []
  const rows = (Array.isArray(cuts.cuts) ? cuts.cuts : []).map((cut) => {
    const scenes = (Array.isArray(sequence.scenes) ? sequence.scenes : [])
      .filter((scene) => scene.chapter === cut.chapter)
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
    if (scenes.length === 0) {
      errors.push(`第 ${String(cut.chapter)} 章沒有 Sequence.Scene，無法投影 cast 與戳記`)
      return cut
    }
    const stamps = new Set(scenes.map((scene) => (scene.storyboard
      ? `${scene.storyboard.storyboard_slug}@${String(scene.storyboard.revision)}`
      : 'missing')))
    const cast = []
    for (const scene of scenes) {
      for (const name of scene.present_ids ?? []) if (!cast.includes(name)) cast.push(name)
    }
    const next = { ...cut, cast }
    if (stamps.size !== 1 || stamps.has('missing')) {
      errors.push(`第 ${String(cut.chapter)} 章的 Sequence.Scene 戳記不一致或缺少：${[...stamps].join('、')}`)
    } else {
      next.storyboard = { ...scenes.find((scene) => scene.storyboard).storyboard }
    }
    return next
  })
  return { cuts: { ...cuts, cuts: rows }, errors }
}

/** Both layers in order: storyboard -> Sequence -> cuts. */
function projectLayers({ board, sequence, cuts }) {
  const first = projectSequence(sequence, board)
  const second = projectCuts(cuts, first.sequence)
  const errors = [
    ...(first.missing.length > 0 ? [`分鏡沒有這些場，Sequence 未投影：${first.missing.join('、')}`] : []),
    ...second.errors,
  ]
  return { sequence: first.sequence, cuts: second.cuts, errors }
}

function parseArgs(argv) {
  const parsed = { input: null, write: false, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--write') parsed.write = true
    else if (arg === '--json') parsed.json = true
    else if (arg === '--input') {
      const value = argv[(index += 1)]
      if (typeof value !== 'string' || value === '') return null
      parsed.input = value
    } else return null
  }
  return parsed.input === null ? null : parsed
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
  let input
  try {
    input = JSON.parse(fs.readFileSync(parsed.input, 'utf8'))
  } catch (error) {
    process.stderr.write(`無法讀取或解析輸入檔：${parsed.input}（${error.message}）\n`)
    return 2
  }
  let result
  try {
    result = projectLayers(input)
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 2
  }
  if (parsed.write) {
    if (result.errors.length > 0) {
      process.stderr.write(`有投影錯誤，未寫檔：${result.errors.join('；')}\n`)
      return 1
    }
    if (typeof input.sequence_path !== 'string' || typeof input.cuts_path !== 'string') {
      process.stderr.write('--write 需要輸入帶 sequence_path 與 cuts_path\n')
      return 2
    }
    fs.writeFileSync(input.sequence_path, `${JSON.stringify(result.sequence, null, 2)}\n`, 'utf8')
    fs.writeFileSync(input.cuts_path, `${JSON.stringify(result.cuts, null, 2)}\n`, 'utf8')
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  return result.errors.length === 0 ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  USAGE,
  parseArgs,
  projectCuts,
  projectLayers,
  projectSequence,
  stampOf,
}
