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
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutCore = require('./layout.js')

const USAGE = '用法: node scripts/check-storyboard-contract.js [--json] [--strict] [--project <书目录>] --chapter <N> | [--json] [--strict] <分镜路径...>\n'

const TOP_FIELDS = ['章号', '卷纲段', '本章目标', '字数目标']
const SCENE_HEADING = /^##\s*场\s*(\d+)\s*[：:]\s*(.+?)\s*$/
const SCENE_FIELDS = ['地点', '在场', '视点', '这场图什么']
const SHOT_HEADING = /^###\s*镜\s*(\d+)\s*$/
const SHOT_FIELDS = ['看什么', '谁在动', '藏住', '声音', '剪到']
const CUT_FIELDS = ['场间衔接', '本章停在哪']
const FIELD = /^-\s*([^：:]{1,12})[：:]\s*(.*)$/
const CHAPTER_FROM_NAME = /(?:storyboard|分镜|分鏡)[-_]?第?(\d{1,4})/u

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function verify(file, options = {}) {
  const hard = []
  const soft = []
  const add = (code, message) => hard.push({ code, message })
  const warn = (code, message) => soft.push({ code, message })

  const text = readText(file)
  if (text === null) {
    add('SB-00', `无法读取分镜：${file}`)
    return { ok: false, file, scenes: 0, shots: 0, hard, soft }
  }

  const top = new Map()
  const scenes = []
  let scene = null
  let shot = null
  let inCut = false

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const sceneHeading = SCENE_HEADING.exec(line)
    if (sceneHeading) {
      scene = { number: Number(sceneHeading[1]), name: sceneHeading[2], fields: new Map(), shots: [] }
      scenes.push(scene)
      shot = null
      inCut = false
      continue
    }
    if (/^##\s*本章剪接\s*$/u.test(line)) {
      inCut = true
      scene = null
      shot = null
      continue
    }
    if (line.startsWith('## ')) {
      add('SB-01', `无法识别的小节标题，应为「## 场 N：名称」或「## 本章剪接」：${line}`)
      scene = null
      shot = null
      inCut = false
      continue
    }
    const shotHeading = SHOT_HEADING.exec(line)
    if (shotHeading) {
      if (scene === null) {
        add('SB-02', `镜 ${shotHeading[1]} 出现在任何场之外`)
        continue
      }
      shot = { number: Number(shotHeading[1]), fields: new Map() }
      scene.shots.push(shot)
      continue
    }
    if (line.startsWith('### ')) {
      add('SB-03', `无法识别的镜标题，应为「### 镜 N」：${line}`)
      continue
    }
    const field = FIELD.exec(line)
    if (!field) continue
    const [, name, value] = field
    if (shot !== null) {
      if (!shot.fields.has(name)) shot.fields.set(name, value.trim())
    } else if (scene !== null) {
      if (!scene.fields.has(name)) scene.fields.set(name, value.trim())
    } else if (inCut) {
      if (!top.has(name)) top.set(`cut:${name}`, value.trim())
    } else if (!top.has(name)) {
      top.set(name, value.trim())
    }
  }

  for (const name of TOP_FIELDS) {
    if (!top.get(name)) add('SB-04', `顶部缺「- ${name}：」或为空`)
  }
  const chapter = Number(top.get('章号'))
  if (top.get('章号') && !Number.isSafeInteger(chapter)) add('SB-04', `「章号」不是整数：${top.get('章号')}`)
  const fromName = CHAPTER_FROM_NAME.exec(path.basename(file))
  if (fromName && Number(fromName[1]) !== chapter) {
    add('SB-04', `文件名章号 ${fromName[1]} 与「章号」${String(top.get('章号'))} 不一致`)
  }
  if (options.chapter !== undefined && options.chapter !== null && chapter !== options.chapter) {
    add('SB-04', `「章号」${String(top.get('章号'))} 与请求的 --chapter ${options.chapter} 不一致`)
  }
  const target = top.get('字数目标')
  if (target && !/^\d+$/u.test(target.replace(/[，,\s]/gu, ''))) {
    add('SB-04', `「字数目标」应为纯数字：${target}`)
  }

  if (scenes.length === 0) add('SB-05', '没有任何「## 场 N：名称」小节')
  scenes.forEach((item, index) => {
    if (item.number !== index + 1) add('SB-05', `场次应连续从 1 起，第 ${index + 1} 个场写的是场 ${item.number}`)
    for (const name of SCENE_FIELDS) {
      if (!item.fields.get(name)) add('SB-06', `场 ${item.number} 缺「- ${name}：」或为空`)
    }
    const pov = item.fields.get('视点') ?? ''
    if (/[、,，/]/u.test(pov)) add('SB-06', `场 ${item.number} 的视点只能是一个人：${pov}`)
    if (item.shots.length === 0) add('SB-07', `场 ${item.number} 没有任何镜头`)
    if (item.shots.length === 1) warn('SB-11', `场 ${item.number} 只有 1 个镜头，可能只是过场，考虑并进相邻场`)
    if (item.shots.length > 6) warn('SB-12', `场 ${item.number} 有 ${item.shots.length} 个镜头，超过 6 个通常该拆场`)
    item.shots.forEach((item2, shotIndex) => {
      if (item2.number !== shotIndex + 1) {
        add('SB-07', `场 ${item.number} 的镜号应连续从 1 起，第 ${shotIndex + 1} 个镜写的是镜 ${item2.number}`)
      }
      for (const name of SHOT_FIELDS) {
        if (!item2.fields.get(name)) add('SB-08', `场 ${item.number} 镜 ${item2.number} 缺「- ${name}：」或为空`)
      }
    })
  })

  for (const name of CUT_FIELDS) {
    if (!top.get(`cut:${name}`)) add('SB-09', `「## 本章剪接」缺「- ${name}：」或为空`)
  }

  const shots = scenes.reduce((sum, item) => sum + item.shots.length, 0)
  const words = Number((target ?? '').replace(/[，,\s]/gu, ''))
  if (Number.isSafeInteger(words) && words > 0 && shots > 0) {
    const perShot = words / shots
    if (perShot < 80) warn('SB-13', `每镜平均 ${Math.round(perShot)} 字，镜头切得过碎（建议 120–180 字）`)
    if (perShot > 400) warn('SB-14', `每镜平均 ${Math.round(perShot)} 字，镜头过少或过长（建议 120–180 字）`)
  }
  const hidden = scenes.flatMap((item) => item.shots.map((item2) => item2.fields.get('藏住')))
  if (hidden.length > 0 && hidden.every((value) => value === '无')) {
    warn('SB-15', '所有镜头都写「藏住：无」，本章没有信息差，读者会提前看穿')
  }

  return {
    ok: hard.length === 0 && (!options.strict || soft.length === 0),
    file,
    chapter: Number.isSafeInteger(chapter) ? chapter : null,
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

module.exports = { verify, parseArgs, TOP_FIELDS, SCENE_FIELDS, SHOT_FIELDS, CUT_FIELDS }
