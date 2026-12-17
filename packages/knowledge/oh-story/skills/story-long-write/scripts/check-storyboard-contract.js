#!/usr/bin/env node
/**
 * Deterministic 分镜 structural verifier for story-long-write.
 *
 * Usage:
 *   node scripts/check-storyboard-contract.js [--json] [--strict] [--project <书目录>] --chapter <N>
 *   node scripts/check-storyboard-contract.js [--json] [--strict] <分镜路径...>
 * Exit: 0 = pass (no hard failures; soft warnings allowed unless --strict),
 *       1 = blocking contract failures (or soft warnings under --strict),
 *       2 = invalid invocation.
 *
 * 分镜 is the source and 细纲 is its projection (references/flow-storyboard.md), so this checker
 * guards the structure the projection depends on: chapter identity, sequential scenes and shots,
 * the five fields per shot, and the closing cut.
 *
 * The file is JSON (references/data/storyboard.schema.json, $id oh-story/storyboard/v1). Two layers
 * of checking, in order:
 *   1. the schema: field presence, types, formats, one viewpoint per scene, non-empty fields;
 *   2. what a schema cannot see: chapter identity against the file name and --chapter, that shot
 *      order is 1..n with no gap, that two scenes do not share an id, and the soft pacing notes.
 * A schema failure is reported with the same codes the Markdown checker used, so the director sees
 * the same field names and the same blocking style.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const jsonSchema = require('./json-schema.js')
const layoutCore = require('./layout.js')

const USAGE = '用法: node scripts/check-storyboard-contract.js [--json] [--strict] [--project <书目录>] --chapter <N> | [--json] [--strict] <分镜路径...>\n'

const STORYBOARD_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'storyboard.schema.json'), 'utf8'))
const CORE_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8'))
const INTIMACY_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'intimacy.module.schema.json'), 'utf8'))
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')), 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA }

/** Chapter-level fields the checker names in its own words. */
const TOP_FIELDS = ['chapter', 'volume_segment', 'goal', 'word_target']
/** A scene must name its place, cast, one viewpoint and its purpose. */
const SCENE_FIELDS = ['place_slug', 'present_ids', 'viewpoint_id', 'purpose']
/** The five fields that make a shot complete. */
const SHOT_FIELD_HINT = '看什么/谁在动/藏住/声音/剪到'
const SHOT_FIELDS = ['looking_at', 'moving', 'hidden', 'sound', 'cut_to']
const CUT_FIELDS = ['scene_links', 'ends_at']
/** 藏住 is written as a word for “nothing hidden”, never left empty. */
const NOTHING_HIDDEN = new Set(['无', '無'])
/** A shot count of 1 is a transition; more than this usually means the scene should be split. */
const MANY_SHOTS = 6
/** Words per shot that read as over-cut or over-long. */
const MIN_WORDS_PER_SHOT = 80
const MAX_WORDS_PER_SHOT = 400
const CHAPTER_FROM_NAME = /(?:storyboard|分镜|分鏡)[-_]?第?(\d{1,4})/u

function readDocument(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { document: null, reason: `无法读取分镜：${file}` }
  }
  try {
    return { document: JSON.parse(text), reason: null }
  } catch (error) {
    return { document: null, reason: `分镜 JSON 解析失败：${file}（${error.message}）` }
  }
}

/** Name the field a person reads, not only the JSON key. */
const LABELS = {
  chapter: '章号',
  volume_segment: '卷纲段',
  goal: '本章目标',
  word_target: '字数目标',
  title: '章名',
  revision: '版号',
  place_slug: '地点',
  present_ids: '在场',
  viewpoint_id: '视点',
  purpose: '这场图什么',
  looking_at: '看什么',
  moving: '谁在动',
  hidden: '藏住',
  sound: '声音',
  cut_to: '剪到',
  scene_links: '场间衔接',
  ends_at: '本章停在哪',
}

/**
 * Map a schema error to the code the Markdown checker used for the same defect, so the
 * director's list of blocking codes does not change with the file format.
 */
function schemaErrorCode(message) {
  const where = message.split(':')[0].trim()
  const missing = /缺少必填 (\w+)/u.exec(message)
  if (missing) {
    const key = missing[1]
    if (key === 'scenes') return 'SB-05'
    if (key === 'shots') return 'SB-07'
    if (key === 'edit' || CUT_FIELDS.includes(key)) return 'SB-09'
    if (SHOT_FIELDS.includes(key)) return 'SB-08'
    if (SCENE_FIELDS.includes(key)) return 'SB-06'
    return 'SB-04'
  }
  if (where === '$.scenes' || where === '$') return 'SB-05'
  if (where.startsWith('$.edit')) return 'SB-09'
  if (/^\$\.scenes\[\d+\]\.shots/u.test(where)) return 'SB-08'
  if (where.startsWith('$.scenes')) return 'SB-06'
  return 'SB-04'
}

function describeError(message) {
  const where = message.split(':')[0].trim()
  const key = where.split('.').pop().replace(/\[\d+\]$/u, '')
  const label = LABELS[key]
  return label ? `${message}（${label}）` : message
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function nonEmptyArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every((item) => nonEmpty(item))
}

function verify(file, options = {}) {
  const hard = []
  const soft = []
  const add = (code, message) => hard.push({ code, message })
  const warn = (code, message) => soft.push({ code, message })

  const { document, reason } = readDocument(file)
  if (document === null) {
    add('SB-00', reason)
    return { ok: false, file, chapter: null, scenes: 0, shots: 0, hard, soft }
  }

  // 1. the contract itself: field presence, formats, one viewpoint, non-empty text fields.
  const schemaErrors = jsonSchema.validate(STORYBOARD_SCHEMA, document, STORYBOARD_SCHEMA, '$', SCHEMA_REFS)
  for (const message of schemaErrors) add(schemaErrorCode(message), `${file} ${describeError(message)}`)

  const scenes = Array.isArray(document.scenes) ? document.scenes : []
  const chapter = Number.isSafeInteger(document.chapter) ? document.chapter : null

  // 2. chapter identity: the file name and --chapter must agree with the document.
  for (const key of TOP_FIELDS) {
    const value = document[key]
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
      add('SB-04', `${file} 缺「${key}」（${LABELS[key]}）或为空`)
    }
  }
  const fromName = CHAPTER_FROM_NAME.exec(path.basename(file))
  if (fromName && chapter !== null && Number(fromName[1]) !== chapter) {
    add('SB-04', `${file} 文件名章号 ${fromName[1]} 与 chapter ${String(document.chapter)} 不一致`)
  }
  if (options.chapter !== undefined && options.chapter !== null && chapter !== options.chapter) {
    add('SB-04', `${file} chapter ${String(document.chapter)} 与请求的 --chapter ${options.chapter} 不一致`)
  }

  // 3. scenes: at least one, no id reused, every field filled, one viewpoint only.
  if (scenes.length === 0) add('SB-05', `${file} scenes 是空的：一章至少要有一场`)
  const seenIds = new Set()
  scenes.forEach((scene, index) => {
    if (!scene || typeof scene !== 'object') {
      add('SB-05', `${file} scenes[${index}] 不是一个对象`)
      return
    }
    if (seenIds.has(scene.id)) add('SB-05', `${file} 场 id「${String(scene.id)}」重复：场次不能重复或跳号，第 ${index + 1} 场与先前同名`)
    seenIds.add(scene.id)
    const where = `${file} 场 ${index + 1}（${String(scene.name ?? scene.id)}）`
    for (const key of SCENE_FIELDS) {
      const value = scene[key]
      const filled = key === 'present_ids' ? nonEmptyArray(value) : nonEmpty(value)
      if (!filled) add('SB-06', `${where} 缺「${key}」（${LABELS[key]}）或为空`)
    }
    // 视点只能是一个人：Ref 的格式允許一個值裡塞兩個名字，所以要像 Markdown 版一樣點名。
    const pov = typeof scene.viewpoint_id === 'string' ? scene.viewpoint_id : ''
    const refCount = (pov.match(/:/gu) || []).length
    if (pov && (/[、,，/]/u.test(pov) || refCount > 1)) {
      add('SB-06', `${where} 的视点（viewpoint_id）只能是一个人：${pov}`)
    }
    const shots = Array.isArray(scene.shots) ? scene.shots : []
    if (shots.length === 0) add('SB-07', `${where} 没有任何镜头`)
    if (shots.length === 1) warn('SB-11', `${where} 只有 1 个镜头，可能只是过场，考虑并进相邻场`)
    if (shots.length > MANY_SHOTS) warn('SB-12', `${where} 有 ${shots.length} 个镜头，超过 ${MANY_SHOTS} 个通常该拆场`)
    shots.forEach((shot, shotIndex) => {
      if (!shot || typeof shot !== 'object') {
        add('SB-07', `${where} shots[${shotIndex}] 不是一个对象`)
        return
      }
      if (shot.order !== shotIndex + 1) {
        add('SB-07', `${where} 的镜号应连续从 1 起，第 ${shotIndex + 1} 个镜写的是镜 ${String(shot.order)}`)
      }
      for (const key of SHOT_FIELDS) {
        if (!nonEmpty(shot[key])) add('SB-08', `${where} 镜 ${shotIndex + 1} 缺「${key}」（${LABELS[key]}）或为空`)
      }
    })
  })

  // 4. the closing cut: both fields, or the projection has nothing to end the chapter on.
  const edit = document.edit && typeof document.edit === 'object' ? document.edit : {}
  for (const key of CUT_FIELDS) {
    if (!nonEmpty(edit[key])) add('SB-09', `${file} edit 缺「${key}」（${LABELS[key]}）或为空`)
  }

  // 5. soft pacing notes: thresholds come from the shot count and the word target, not a fixed
  //    shot budget, because 镜数 is derived from 字数目标 by design.
  const shots = scenes.reduce((sum, scene) => sum + (Array.isArray(scene && scene.shots) ? scene.shots.length : 0), 0)
  const words = Number(document.word_target)
  if (Number.isSafeInteger(words) && words > 0 && shots > 0) {
    const perShot = words / shots
    if (perShot < MIN_WORDS_PER_SHOT) warn('SB-13', `${file} 每镜平均 ${Math.round(perShot)} 字，镜头切得过碎（建议 120–180 字）`)
    if (perShot > MAX_WORDS_PER_SHOT) warn('SB-14', `${file} 每镜平均 ${Math.round(perShot)} 字，镜头过少或过长（建议 120–180 字）`)
  }
  const hidden = scenes.flatMap((scene) => (Array.isArray(scene && scene.shots) ? scene.shots : []).map((shot) => shot && shot.hidden))
  if (hidden.length > 0 && hidden.every((value) => typeof value === 'string' && NOTHING_HIDDEN.has(value.trim()))) {
    warn('SB-15', `${file} 所有镜头都写「藏住：无」，本章没有信息差，读者会提前看穿`)
  }

  return {
    ok: hard.length === 0 && (!options.strict || soft.length === 0),
    file,
    chapter,
    scenes: scenes.length,
    shots,
    hard,
    soft
  }
}

function parseArgs(argv) {
  const parsed = { json: false, strict: false, project: null, chapter: null, files: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') parsed.json = true
    else if (arg === '--strict') parsed.strict = true
    else if (arg === '--project') parsed.project = argv[(index += 1)] || null
    else if (arg === '--chapter') {
      const value = Number(argv[(index += 1)])
      if (!Number.isSafeInteger(value) || value < 1) return null
      parsed.chapter = value
    } else if (arg.startsWith('-')) return null
    else parsed.files.push(arg)
  }
  if (parsed.files.length === 0 && (parsed.project === null || parsed.chapter === null)) return null
  return parsed
}

function resolveTargets(parsed) {
  if (parsed.files.length > 0) return parsed.files.map((file) => path.resolve(file))
  try {
    return [layoutCore.resolveBookLayout(path.resolve(parsed.project)).path('storyboard', parsed.chapter)]
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return null
  }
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
  const targets = resolveTargets(parsed)
  if (!targets) return 2
  const reports = targets.map((file) => verify(file, { chapter: parsed.chapter, strict: parsed.strict }))

  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2)}\n`)
  } else {
    for (const report of reports) {
      process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${report.file}（${report.scenes} 场，${report.shots} 镜）\n`)
      for (const item of report.hard) process.stdout.write(`  阻断 ${item.code} ${item.message}\n`)
      for (const item of report.soft) process.stdout.write(`  提醒 ${item.code} ${item.message}\n`)
    }
  }
  return reports.every((report) => report.ok) ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  verify,
  parseArgs,
  TOP_FIELDS,
  SCENE_FIELDS,
  SHOT_FIELDS,
  CUT_FIELDS,
  SHOT_FIELD_HINT,
  MANY_SHOTS,
  MIN_WORDS_PER_SHOT,
  MAX_WORDS_PER_SHOT,
}
