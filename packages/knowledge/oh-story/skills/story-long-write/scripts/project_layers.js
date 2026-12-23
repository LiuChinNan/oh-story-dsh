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
 * cuts_path. --write is proposal-gated (references/flow-storyboard.md §四): it
 * also needs book (the book root), and it writes nothing unless the book's
 * .story/proposals/accepted/ already carries an accepted item that writes each
 * target being written. Exit: 0 = no errors, 1 = projection errors or the gate
 * refused, 2 = usage.
 */

'use strict'

const fs = require('fs')
const path = require('path')

const USAGE = '用法: node project_layers.js --input <file.json> [--write] [--json]\n'

const WRITING_OPS = ['create', 'replace', 'append']

/**
 * The proposal gate. It reuses story-proposal's own ledger readers:
 * proposal-ledger.js listProposalFiles/readProposalFile (one JSON file per
 * proposal under .story/proposals/<status>/, records schema-checked on read),
 * and targets.js parseTarget/formatTarget for the canonical target form.
 * They are reached by sibling path, the established cross-skill pattern
 * (proposal-adopt.js's siblingScript): these skills ship in the same bundle.
 * The require is lazy so a dry-run never loads the ledger module.
 * The match: an item covers its logical target when the canonical target
 * strings agree (parseTarget normalises sequence:001 to sequence:1),
 * item_status is 'accepted', and op writes the target (create/replace/append;
 * delete does not).
 */
function siblingScript(skill, name) {
  const file = path.resolve(__dirname, '..', '..', skill, 'scripts', name);
  if (!fs.existsSync(file)) throw new Error(`找不到 ${skill}/scripts/${name}：${file}（這些技能必須一起部署）`)
  return require(file)
}

function proposalLedger() {
  return siblingScript('story-proposal', 'proposal-ledger.js')
}

function targetRegistry() {
  return siblingScript('story-proposal', 'targets.js')
}

/** Canonical "kind:id" (or kind) for a target object, or null when malformed. */
function canonicalTarget(registry, target) {
  try {
    return registry.formatTarget(registry.parseTarget(registry.formatTarget(target)))
  } catch {
    return null // an unparseable item target can match nothing
  }
}

/** Canonical target strings covered by accepted, writing proposal items. */
function acceptedWriteTargets(book) {
  const covered = new Set()
  const ledger = proposalLedger()
  const registry = targetRegistry()
  for (const file of ledger.listProposalFiles(book, 'accepted')) {
    let record
    try {
      record = ledger.readProposalFile(file)
    } catch {
      continue // a record the ledger's own reader rejects is not a decision
    }
    for (const item of record.items) {
      if (item === null || typeof item !== 'object') continue
      if (item.item_status !== 'accepted' || !WRITING_OPS.includes(item.op)) continue
      const canonical = canonicalTarget(registry, item.target)
      if (canonical !== null) covered.add(canonical)
    }
  }
  return covered
}

/** The logical target a projected output file belongs to, per targets.js path forms. */
function targetOfOutputFile(file) {
  const name = path.basename(file)
  const sequence = /^sequence-(\d+)\.json$/iu.exec(name)
  if (sequence) return { kind: 'sequence', id: String(Number(sequence[1])) }
  if (name.toLowerCase() === 'chapter-cuts.json') return { kind: 'chapter-cuts', id: null }
  return null
}

/** Which of the output files have no accepted writing proposal; [] means the gate passes. */
function missingProposalTargets(book, files) {
  const covered = acceptedWriteTargets(book)
  const registry = targetRegistry()
  const missing = []
  for (const file of files) {
    const target = targetOfOutputFile(file)
    if (target === null) {
      missing.push('（無法從檔名歸屬 target 的輸出檔：' + path.basename(file) + '）')
      continue
    }
    const canonical = canonicalTarget(registry, target) ?? formatTargetFallback(target)
    if (!covered.has(canonical)) missing.push(canonical)
  }
  return missing
}

function formatTargetFallback(target) {
  return target.id === null ? target.kind : target.kind + ':' + target.id
}

/** The exact next step, named in the refusal so the flow can continue without guessing. */
function proposalGateMessage(book, missing) {
  const proposal = path.join('.story', 'proposals')
  return `未寫入：缺少已接受的提案：${missing.join('、')}。`
    + `下一步：把這些 target 寫成提案 items（op replace）→ `
    + 'node {story-proposal 根}/scripts/proposal.js create --book ' + path.resolve(book) + ' --input {提案.json}'
    + '（提案在 ' + path.join(path.resolve(book), proposal) + '/）→ '
    + 'node {story-proposal 根}/scripts/proposal.js accept --book ' + path.resolve(book) + ' --id {id} --all'
    + ' → 重跑 --write。'
}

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
    if (typeof input.book !== 'string' || input.book === '') {
      process.stderr.write('--write 需要輸入帶 book（書根；已接受提案的帳本在書的 .story/proposals/ 裡）\n')
      return 2
    }
    const missing = missingProposalTargets(input.book, [input.sequence_path, input.cuts_path])
    if (missing.length > 0) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`) // the dry-run stays on stdout
      process.stderr.write(`${proposalGateMessage(input.book, missing)}\n`)
      return 1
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
  acceptedWriteTargets,
  missingProposalTargets,
  parseArgs,
  projectCuts,
  projectLayers,
  projectSequence,
  proposalGateMessage,
  siblingScript,
  stampOf,
  targetOfOutputFile,
}
