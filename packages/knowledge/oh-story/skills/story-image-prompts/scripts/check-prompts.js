#!/usr/bin/env node
/**
 * Deterministic 图片提示词 verifier for story-image-prompts.
 *
 * Usage:
 *   node scripts/check-prompts.js [--json] [--strict] [--project <书目录>] [<图片提示词路径>]
 * Exit: 0 = pass (no hard failures; soft warnings allowed unless --strict),
 *       1 = blocking failures (or soft warnings under --strict),
 *       2 = invalid invocation.
 *
 * Hard checks follow references/stage-contract.md: `## IMG-... · 名称` headings and unique ids
 * (IMG-01), a `- 参考：` field and REF slot syntax (IMG-09), a clean `### 可复制提示词` quote
 * block, and the 锁定词 of every 连戏锁 that names this entry (IMG-13). Reference-image paths and
 * scene-independent checks run only with --project.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutCore = require('./layout.js')

const USAGE = '用法: node scripts/check-prompts.js [--json] [--strict] [--project <书目录>] [<图片提示词路径>]\n'

const HEADING = /^##\s+IMG-([A-Z0-9][A-Z0-9-]*)\s*·\s*(.+?)\s*$/
const FIELD = /^-\s*([^：:]{1,12})[：:]\s*(.*)$/
const REF_SLOT = /REF-([A-Z0-9][A-Z0-9-]*)（顺序：(\d+)）·\s*([^《]+)《([^》]+)》（用途：([^；）]+)；控制：([^；）]+)；不得控制：([^；）]+)）/g
const REF_USES = ['外貌', '主体', '造型状态', '空间布局', '构图', '尺度', '效果', '起始帧', '结束帧', '风格']
const PROMPT_HEADING = /^###\s*可复制提示词\s*$/
const LOCK_LINE = /^-\s*连戏锁[：:]\s*(.+)$/
const LOCK_ITEMS = /插画项[：:]\s*([^）]*)/
const LOCK_WORD = /锁定词[：:]\s*(.+)$/
const FILLER = /\b(8k|4k|masterpiece|best quality|ultra[- ]detailed|hyper[- ]detailed|award[- ]winning)\b/iu
const IMAGE_EXT = /\.(png|jpe?g|webp)$/iu

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function parseEntries(lines) {
  const entries = []
  let current = null
  let subsection = null
  for (const raw of lines) {
    const line = raw.trim()
    if (line.startsWith('## ')) {
      current = { heading: line, fields: new Map(), prompt: [], subsections: [] }
      entries.push(current)
      subsection = null
      continue
    }
    if (current === null) continue
    if (line.startsWith('### ')) {
      subsection = line.replace(/^###\s*/u, '')
      current.subsections.push(subsection)
      continue
    }
    const field = FIELD.exec(line)
    if (field && subsection === null) {
      if (!current.fields.has(field[1])) current.fields.set(field[1], field[2].trim())
      continue
    }
    if (subsection !== null && PROMPT_HEADING.test(`### ${subsection}`)) current.prompt.push(line)
  }
  return entries
}

/** id -> { word, scope } for every 连戏锁 that names an IMG entry. */
function loadLocks(assetsFile) {
  const text = readText(assetsFile)
  const locks = new Map()
  if (text === null) return locks
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const lock = LOCK_LINE.exec(line)
    if (!lock) continue
    const items = LOCK_ITEMS.exec(lock[1])
    const word = LOCK_WORD.exec(lock[1])
    if (!items || !word) continue
    for (const token of items[1].split(/[、,]/u).map((value) => value.trim())) {
      const id = /^IMG-([A-Z0-9][A-Z0-9-]*)$/u.exec(token)
      if (id) locks.set(id[1], { word: word[1].trim(), line })
    }
  }
  return locks
}

function verify(file, options = {}) {
  const hard = []
  const soft = []
  const add = (code, message) => hard.push({ code, message })
  const warn = (code, message) => soft.push({ code, message })

  const text = readText(file)
  if (text === null) {
    add('PROMPT-00', `无法读取图片提示词：${file}`)
    return { ok: false, file, entries: 0, lockCheck: 'skipped', hard, soft }
  }

  const entries = parseEntries(text.split(/\r?\n/))
  if (entries.length === 0) add('PROMPT-01', '没有任何 `## IMG-... · 名称` 条目')

  const seen = new Map()
  for (const entry of entries) {
    const heading = HEADING.exec(entry.heading)
    const id = heading ? heading[1] : null
    const label = id ? `IMG-${id}（${heading[2]}）` : entry.heading
    if (!heading) {
      // Keep validating the broken entry's fields so a bad heading never hides a worse defect.
      add('PROMPT-01', `条目标题不合格式，应为「## IMG-<大写编号> · <名称>」：${entry.heading}`)
    } else if (seen.has(id)) {
      add('PROMPT-02', `编号重复：IMG-${id}（${seen.get(id)} 与 ${label}）`)
    } else {
      seen.set(id, label)
    }

    const reference = entry.fields.get('参考')
    if (reference === undefined) {
      add('PROMPT-03', `${label} 缺少「- 参考：」`)
    } else if (!/^无/u.test(reference)) {
      const slots = [...reference.matchAll(REF_SLOT)]
      if (slots.length === 0) {
        add('PROMPT-04', `${label} 的「- 参考：」既不是「无」也不符合 REF 槽位语法：${reference}`)
      }
      slots.forEach((slot, index) => {
        const [, refId, order, refPath, , use, control, forbidden] = slot
        if (Number(order) !== index + 1) {
          add('PROMPT-04', `${label} 的 REF-${refId} 顺序应为 ${index + 1}，实写 ${order}`)
        }
        if (!REF_USES.includes(use.trim())) {
          add('PROMPT-04', `${label} 的 REF-${refId} 用途「${use.trim()}」不在十项词表内`)
        }
        if (!refPath.trim()) add('PROMPT-04', `${label} 的 REF-${refId} 缺参考图路径`)
        if (!control.trim()) add('PROMPT-04', `${label} 的 REF-${refId} 缺「控制：」范围`)
        if (!forbidden.trim()) add('PROMPT-04', `${label} 的 REF-${refId} 缺「不得控制：」范围`)
        if (options.project && IMAGE_EXT.test(refPath.trim())) {
          const resolved = path.resolve(options.project, refPath.trim())
          if (!fs.existsSync(resolved)) add('PROMPT-05', `${label} 的参考图不存在：${refPath.trim()}`)
        }
      })
    }

    if (!entry.subsections.some((name_) => PROMPT_HEADING.test(`### ${name_}`))) {
      add('PROMPT-06', `${label} 缺少「### 可复制提示词」小节`)
    } else {
      const body = entry.prompt.filter((line) => line.length > 0)
      const quotes = body.filter((line) => line.startsWith('>'))
      if (quotes.length === 0) add('PROMPT-06', `${label} 的「### 可复制提示词」没有任何「>」引用块`)
      const stray = body.filter((line) => !line.startsWith('>'))
      if (stray.length > 0) {
        add('PROMPT-07', `${label} 的「### 可复制提示词」混入非引用行：${stray[0].slice(0, 60)}`)
      }
      const promptText = quotes.join(' ')
      if (/IMG-|REF-|LOCK-/u.test(promptText)) {
        add('PROMPT-07', `${label} 的提示词正文夹入 IMG-/REF-/LOCK- 编号`)
      }
      if (/\b(?:chapters|outline|settings)\//u.test(promptText) || /[A-Za-z]:\\|\/Users\//u.test(promptText)) {
        add('PROMPT-07', `${label} 的提示词正文夹入文件路径`)
      }
      const plain = promptText.replace(/^>\s?/u, '')
      if (plain.replace(/\s/gu, '').length < 60) warn('PROMPT-11', `${label} 的提示词过短，可能缺核心辨识特征`)
      const filler = FILLER.exec(plain)
      if (filler) warn('PROMPT-12', `${label} 的提示词含空泛画质词「${filler[0]}」，改用具体特征`)
      // Proper nouns are expected; a paragraph of Chinese means the body was written in the wrong language.
      const cjk = [...plain].filter((char) => /[\u4e00-\u9fff]/u.test(char)).length
      if (cjk >= 8 && cjk / Math.max(plain.length, 1) > 0.05) {
        warn('PROMPT-13', `${label} 的提示词正文中文占比过高（${cjk} 字），正文固定用英文（专名除外）`)
      }
    }

    if (!entry.fields.has('用途')) warn('PROMPT-14', `${label} 缺「- 用途：」，建议点明所依据的 visual-assets 条目`)
  }

  let lockCheck = 'skipped'
  if (options.project) {
    let assetsFile = null
    try {
      assetsFile = layoutCore.resolveBookLayout(options.project).path('visualAssets')
    } catch {
      assetsFile = null
    }
    if (assetsFile && fs.existsSync(assetsFile)) {
      lockCheck = 'checked'
      const locks = loadLocks(assetsFile)
      for (const [id, lock] of locks) {
        if (!seen.has(id)) continue
        const entry = entries.find((item) => HEADING.exec(item.heading)?.[1] === id)
        const body = entry ? entry.prompt.join(' ') : ''
        if (!body.includes(lock.word)) {
          add('PROMPT-08', `IMG-${id} 被连戏锁点名，但提示词正文未原字带入锁定词「${lock.word}」`)
        }
      }
    }
  }

  return {
    ok: hard.length === 0 && (!options.strict || soft.length === 0),
    file,
    entries: entries.length,
    lockCheck,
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
    return layoutCore.resolveBookLayout(path.resolve(parsed.project)).path('visualPrompts')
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
    process.stdout.write(`${report.ok ? 'PASS' : 'FAIL'} ${report.file}（${report.entries} 条，连戏锁核对：${report.lockCheck}）\n`)
    for (const item of report.hard) process.stdout.write(`  阻断 ${item.code} ${item.message}\n`)
    for (const item of report.soft) process.stdout.write(`  提醒 ${item.code} ${item.message}\n`)
  }
  return report.ok ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = { verify, parseArgs, parseEntries, loadLocks, REF_USES }
