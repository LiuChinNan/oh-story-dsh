#!/usr/bin/env node
/**
 * Deterministic 视觉设定 structural verifier for story-assets.
 *
 * Usage:
 *   node scripts/check-assets.js [--json] [--strict] [--project <书目录>] [<视觉设定路径>]
 * Exit: 0 = pass (no hard failures; soft warnings allowed unless --strict),
 *       1 = blocking failures (or soft warnings under --strict),
 *       2 = invalid invocation.
 *
 * Hard checks follow references/stage-contract.md: entry headings (AST-02/AST-03),
 * required 外观特征 (AST-03), 角色声线 non-empty and not 无 (AST-07),
 * 提示词名称 spelling (AST-13), 连戏锁 syntax and uniqueness (CON-07),
 * and CH{章号}-S{场次} scene existence against the book outline (AST-01).
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutCore = require('./layout.js')

const USAGE = '用法: node scripts/check-assets.js [--json] [--strict] [--project <书目录>] [<视觉设定路径>]\n'

const ENTRY_KINDS = ['人物', '造型', '地点', '道具']
const ENTRY_HEADING = /^##\s+(人物|造型|地点|道具)\s*·\s*(.+?)\s*$/
const FIELD = /^-\s*([^：:]{1,12})[：:]\s*(.*)$/
const TOP_FORMAT = ['制作形态', '製作形態']
const TOP_ERA = ['时代背景', '時代背景']
const LOCK = /^LOCK-([A-Z0-9][A-Z0-9-]*)《([^》]+)》\s*（([^）]*)）\s*·\s*锁定词[：:]\s*(.+)$/
const LOCK_SCOPE = /^(入画|入畫|全书|全書|CH\d{3}(?:、CH\d{3})*)$/
const SCENE_REF = /CH(\d{3})(?:-S(\d+))?/g
const CHAPTER_HEADING = /^###\s*第\s*(\d+)\s*章/
const SCENE_LINE = /^-\s*第[一二三四五六七八九十百]+场[：:]/

function readConfig(project) {
  const candidates = [path.join(project, '.story', 'config.json')]
  for (const file of candidates) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      /* fall through to defaults */
    }
  }
  return {}
}

/** chapter number -> number of scenes declared in that chapter's 细纲, or null when unknown. */
function loadOutlineScenes(project) {
  const scenes = new Map()
  let outlineDir = null
  try {
    outlineDir = layoutCore.resolveBookLayout(project).dir('outline')
  } catch {
    outlineDir = null
  }
  const dirs = [outlineDir, path.join(project, 'outline'), path.join(project, '大纲'), path.join(project, '大綱')]
    .filter((dir) => typeof dir === 'string')
  const seen = new Set()
  for (const dir of dirs) {
    if (seen.has(dir) || !fs.existsSync(dir)) continue
    seen.add(dir)
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.md')) continue
      const text = fs.readFileSync(path.join(dir, name), 'utf8')
      const lines = text.split(/\r?\n/)
      let current = null
      let count = 0
      let inScenes = false
      for (const line of lines) {
        const heading = CHAPTER_HEADING.exec(line.trim())
        if (heading) {
          if (current !== null && !scenes.has(current)) scenes.set(current, count)
          current = Number(heading[1])
          count = 0
          inScenes = false
          continue
        }
        if (current === null) continue
        const trimmed = line.trim()
        if (trimmed.startsWith('####')) {
          inScenes = /分场|分場/.test(trimmed)
          continue
        }
        if (inScenes && SCENE_LINE.test(trimmed)) count += 1
      }
      if (current !== null && !scenes.has(current)) scenes.set(current, count)
    }
  }
  return scenes
}

function verify(file, options = {}) {
  const hard = []
  const soft = []
  const add = (code, message) => hard.push({ code, message })
  const warn = (code, message) => soft.push({ code, message })

  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    add('ASSETS-00', `无法读取视觉设定：${file}`)
    return { ok: false, file, entries: 0, sceneCheck: 'skipped', hard, soft }
  }

  const lines = text.split(/\r?\n/)
  const entries = []
  let current = null
  const top = {}

  for (const raw of lines) {
    const line = raw.trim()
    if (line.startsWith('## ')) {
      const match = ENTRY_HEADING.exec(line)
      if (!match) {
        add('ASSETS-02', `条目标题不合格式，应为「## <${ENTRY_KINDS.join('|')}> · <名称>」：${line}`)
        // Keep validating the broken entry's fields so a bad heading never hides a worse defect.
        current = { kind: '未知', name: line.replace(/^##\s*/u, ''), fields: new Map() }
        entries.push(current)
        continue
      }
      current = { kind: match[1], name: match[2], fields: new Map(), line: line }
      const duplicate = entries.find((entry) => entry.kind === current.kind && entry.name === current.name)
      if (duplicate) add('ASSETS-03', `条目重复：${current.kind} · ${current.name}`)
      entries.push(current)
      continue
    }
    const field = FIELD.exec(line)
    if (!field) continue
    const [, name, value] = field
    if (current === null) {
      top[name] = value.trim()
      continue
    }
    if (current.fields.has(name)) warn('ASSETS-11', `${current.kind} · ${current.name} 重复字段「${name}」，只取首条`)
    else current.fields.set(name, value.trim())
  }

  const pick = (names) => names.map((name) => top[name]).find((value) => value !== undefined)

  if (!pick(TOP_FORMAT)) add('ASSETS-01', '文件顶部缺少 `- 制作形态：<画风形态与画幅>`')
  if (!pick(TOP_ERA)) add('ASSETS-01', '文件顶部缺少 `- 时代背景：`（无法判断年代时写「待创作者拍板」）')
  if (entries.length === 0) add('ASSETS-04', '没有任何 `## 人物|造型|地点|道具 · 名称` 条目')

  const lockIds = new Map()
  const scenes = options.project ? loadOutlineScenes(options.project) : null
  const voiceEnabled = entries.some((entry) => entry.kind === '人物' && entry.fields.has('角色声线'))

  for (const entry of entries) {
    const label = `${entry.kind} · ${entry.name}`
    const appearance = entry.fields.get('外观特征')
    if (!appearance) add('ASSETS-05', `${label} 缺少非空的「- 外观特征：」`)

    const state = entry.fields.get('本章状态')
    if (state !== undefined && state.length === 0) add('ASSETS-06', `${label} 的「- 本章状态：」为空`)
    if (state !== undefined && state.length > 0 && !/CH\d{3}/.test(state)) {
      warn('ASSETS-12', `${label} 的「- 本章状态：」未写任何 CH{三位章号}，起止章次难以复核`)
    }

    if (entry.fields.has('角色声线')) {
      const voice = entry.fields.get('角色声线')
      if (voice.length === 0 || voice === '无') add('ASSETS-07', `${label} 的「- 角色声线：」须非空且不为「无」`)
    } else if (voiceEnabled && entry.kind === '人物') {
      warn('ASSETS-13', `${label} 未填「- 角色声线：」，本书已启用声线，请复核该角色是否在正文有发声台词`)
    }

    if (entry.fields.has('提示词名称')) {
      const spelling = entry.fields.get('提示词名称')
      if (spelling.length === 0) add('ASSETS-08', `${label} 的「- 提示词名称：」为空`)
      else if (spelling !== '无' && [...spelling.replace(/、/g, '')].length < 2) {
        add('ASSETS-08', `${label} 的「- 提示词名称：」少于两个字符：${spelling}`)
      }
    }

    const lock = entry.fields.get('连戏锁')
    if (lock !== undefined) {
      const match = LOCK.exec(lock)
      if (!match) {
        add('ASSETS-09', `${label} 的连戏锁语法不合：${lock}`)
      } else {
        const [, id, target, scope, word] = match
        if (lockIds.has(id)) add('ASSETS-09', `连戏锁编号重复：LOCK-${id}（${lockIds.get(id)} 与 ${label}）`)
        else lockIds.set(id, label)
        const range = scope.split('；')[0].trim().replace(/^(?:章|章次|镜头|鏡頭)[：:]\s*/u, '')
        if (!LOCK_SCOPE.test(range)) {
          add('ASSETS-09', `${label} 的连戏锁生效范围应为「入画」「全书」或 CH{三位章号} 列表：${scope}`)
        }
        if (entry.kind === '造型' && !/^(入画|入畫)$/u.test(range)) {
          add('ASSETS-09', `${label} 的服装连戏锁必须挂在造型条目下并填「章：入画」：${scope}`)
        }
        if (!target.trim()) add('ASSETS-09', `${label} 的连戏锁缺少《名称》`)
        if (!word.trim()) add('ASSETS-09', `${label} 的连戏锁缺少锁定词`)
        else if (/[。.]$/.test(word.trim())) warn('ASSETS-14', `${label} 的锁定词以句号结尾，应为静态名词短语：${word}`)
      }
    }
  }

  if (scenes) {
    const refs = new Set()
    for (const match of text.matchAll(SCENE_REF)) refs.add(`${match[1]}:${match[2] ?? ''}`)
    for (const ref of [...refs].sort()) {
      const [chapter, scene] = ref.split(':')
      const number = Number(chapter)
      if (!scenes.has(number)) {
        add('ASSETS-10', `引用了 CH${chapter}，但 outline/ 里找不到该章细纲（或该细纲没有「### 第 N 章」标题）`)
        continue
      }
      if (scene === '') continue
      const declared = scenes.get(number)
      if (declared === 0) warn('ASSETS-15', `CH${chapter} 的细纲没有「#### 分场」，无法核对 S${scene}`)
      else if (Number(scene) < 1 || Number(scene) > declared) {
        add('ASSETS-10', `CH${chapter} 的细纲只有 ${declared} 场，却引用了 S${scene}`)
      }
    }
  }

  return {
    ok: hard.length === 0 && (!options.strict || soft.length === 0),
    file,
    entries: entries.length,
    sceneCheck: scenes ? 'checked' : 'skipped',
    hard,
    soft
  }
}

function parseArgs(argv) {
  const parsed = { json: false, strict: false, project: null, file: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') parsed.json = true
    else if (arg === '--strict') parsed.strict = true
    else if (arg === '--project') parsed.project = argv[(index += 1)] || null
    else if (arg.startsWith('-')) return null
    else if (parsed.file === null) parsed.file = arg
    else return null
  }
  if (parsed.project === null && parsed.file === null) return null
  return parsed
}

function resolveFile(parsed) {
  if (parsed.file) return path.resolve(parsed.file)
  try {
    return layoutCore.resolveBookLayout(path.resolve(parsed.project)).path('visualAssets')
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
  const file = resolveFile(parsed)
  if (!file) return 2
  const project = parsed.project ? path.resolve(parsed.project) : null
  const report = verify(file, { project, strict: parsed.strict })

  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${report.file}（${report.entries} 条，场次核对：${report.sceneCheck}）\n`)
    for (const item of report.hard) process.stdout.write(`  阻断 ${item.code} ${item.message}\n`)
    for (const item of report.soft) process.stdout.write(`  提醒 ${item.code} ${item.message}\n`)
  }
  return report.ok ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = { verify, parseArgs, loadOutlineScenes, ENTRY_KINDS }
