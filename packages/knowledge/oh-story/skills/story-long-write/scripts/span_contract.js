#!/usr/bin/env node
'use strict'
/**
 * span_contract.js - the paragraph span contract of a chapter's prose.
 *
 * Every prose paragraph is wrapped in exactly one outermost `<span ...>...</span>` that carries
 * `x-beat` and `x-pov` (both required) and may carry `x-flashback`. The span wraps the whole
 * paragraph, never nests, never crosses a blank line (references: paragraph span contract).
 *
 * Beats are a two-level tree: a child carries `parent_id`, so `x-beat` names a leaf and ancestry
 * resolves it to its root. A 切點 (cut) assigns ROOT beats to a chapter, so the current chapter's
 * beat set is `cuts[].beat_ids` for `chapter`. A paragraph that cites another chapter's beat is
 * a 倒敘 and must say which cut it came from: `x-flashback="<主章 cut_slug>"`.
 *
 * Validation is mechanical mapping completeness, not narrative order: a chapter may cite its beats
 * in any order, and one beat may be cited by several paragraphs (progress counts once).
 * The uncited beats of the current cut are warnings, because a beat can be intentionally left
 * unwritten in a draft. A caller that wants them blocking passes `requireComplete: true` in the
 * same input object, and `ok` still counts errors only, never warnings.
 *
 * Out of scope here (other contracts own them): whether a cut lists child beats instead of roots,
 * the beat tree's own shape, and `x-pov` being a real character id beyond membership in cast.
 */

const fs = require('fs')

const USAGE = '用法: node span_contract.js --input <file.json> [--json]\n'

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function sameValue(left, right) {
  if (left === right) return true
  const number = Number(left)
  const other = Number(right)
  return Number.isFinite(number) && Number.isFinite(other) && number === other
}

/** The double-quoted attributes of one opening tag, in document order. */
function attributesOf(tag) {
  const found = {}
  const pattern = /([A-Za-z_:][-A-Za-z0-9_:]*)="([^"]*)"/gu
  let result = pattern.exec(tag)
  while (result !== null) {
    found[result[1]] = result[2]
    result = pattern.exec(tag)
  }
  return found
}

function attributeText(attributes, name) {
  const value = text(attributes[name])
  return value === '' ? null : value
}

/**
 * Split prose into paragraphs and read each one's span.
 * Returns one row per paragraph: { index, text, span, error }. `index` is the 1-based paragraph
 * number; `span` is { beat, pov, flashback } only when exactly one outermost span wraps the
 * whole paragraph, else null, and `text` then falls back to the trimmed paragraph.
 */
function parseSpans(prose) {
  if (typeof prose !== 'string') return []
  const rows = []
  for (const chunk of prose.split(/\r?\n[ \t\r]*\r?\n/gu)) {
    const paragraph = chunk.trim()
    if (paragraph === '') continue
    // A Markdown heading is a section label, not prose: it carries no beat and needs no span.
    if (!paragraph.includes('\n') && /^#{1,6}\s/u.test(paragraph)) continue
    const index = rows.length + 1
    const openings = paragraph.match(/<span\b/gu) ?? []
    const closeAt = paragraph.lastIndexOf('</span>')
    const tagEnd = paragraph.indexOf('>')
    const wrapped = openings.length === 1
      && paragraph.startsWith('<span')
      && tagEnd !== -1
      && closeAt > tagEnd
      && paragraph.endsWith('</span>')

    if (openings.length > 1) {
      rows.push({ index, text: paragraph, span: null, error: '段落只能有一個 span，且不得巢狀' })
      continue
    }
    if (!wrapped) {
      rows.push({ index, text: paragraph, span: null, error: '段落沒有 span 包覆' })
      continue
    }

    const attributes = attributesOf(paragraph.slice(0, tagEnd))
    const inner = paragraph.slice(tagEnd + 1, closeAt).trim()
    rows.push({
      index,
      text: inner,
      span: {
        beat: attributeText(attributes, 'x-beat'),
        pov: attributeText(attributes, 'x-pov'),
        flashback: attributeText(attributes, 'x-flashback'),
      },
      error: null,
    })
  }
  return rows
}

/**
 * Resolve a beat to its root by following parent_id. Returns { root }, { cycle: true } when the
 * ancestry walks a beat it has already seen, or { unknownParent } when it points at a beat the
 * table does not know.
 */
function rootOf(beatId, byId) {
  let current = beatId
  const seen = new Set([beatId])
  for (;;) {
    const entry = byId.get(current)
    const parent = entry === undefined ? null : text(entry.parent_id)
    if (parent === '') return { root: current }
    if (seen.has(parent)) return { cycle: true, at: current }
    if (!byId.has(parent)) return { unknownParent: parent, at: current }
    seen.add(parent)
    current = parent
  }
}

/**
 * Validate one chapter's prose against the beat tree, the cut table and the chapter's cast.
 * Returns { ok, errors, warnings, cited, missing }. Warnings never change `ok`.
 */
function validateSpans(input) {
  const errors = []
  const warnings = []
  const cited = []
  const missing = []
  if (!isObject(input)) return { ok: false, errors: ['輸入必須是物件'], warnings, cited, missing }

  const beats = listOf(input.beats)
  const cuts = listOf(input.cuts)
  const cast = new Set(listOf(input.cast).map((name) => text(name)).filter((name) => name !== ''))
  const requireComplete = input.requireComplete === true
  const chapter = input.chapter

  const byId = new Map()
  for (const entry of beats) {
    if (!isObject(entry)) continue
    const id = text(entry.id)
    if (id !== '' && !byId.has(id)) byId.set(id, entry)
  }
  const rootIds = (cut) => new Set(listOf(cut.beat_ids).map((id) => text(id)).filter((id) => id !== ''))
  const currentCut = cuts.find((cut) => isObject(cut) && sameValue(cut.chapter, chapter))
  if (currentCut === undefined) errors.push(`找不到第 ${String(chapter)} 章對應的切點`)
  const currentRoots = currentCut === undefined ? new Set() : rootIds(currentCut)

  const citedRoots = new Set()
  for (const row of parseSpans(input.prose)) {
    const at = `第 ${String(row.index)} 段`
    if (row.error !== null) {
      errors.push(`${at}：${row.error}`)
      continue
    }
    const beatId = row.span.beat
    const pov = row.span.pov
    if (beatId === null) errors.push(`${at}：x-beat 必填`)
    if (pov === null) errors.push(`${at}：x-pov 必填`)
    if (pov !== null && !cast.has(pov)) errors.push(`${at}：x-pov「${pov}」不在本章 cast`)
    if (beatId === null) continue

    if (!cited.includes(beatId)) cited.push(beatId)
    if (!byId.has(beatId)) {
      errors.push(`${at}：x-beat「${beatId}」不存在`)
      continue
    }

    const resolved = rootOf(beatId, byId)
    if (resolved.cycle === true) {
      errors.push(`beat 的 parent_id 成環：${String(beatId)}`)
      continue
    }
    if (resolved.unknownParent !== undefined) {
      errors.push(`${at}：beat「${beatId}」的 parent_id「${resolved.unknownParent}」不在 beat 表，解析不到母 beat`)
      continue
    }
    citedRoots.add(resolved.root)
    // 沒有切點時判不了「屬於別章」，那一段只留「找不到切點」這一個錯誤。
    if (currentCut === undefined || currentRoots.has(resolved.root)) continue

    const home = cuts.find((cut) => isObject(cut) && rootIds(cut).has(resolved.root))
    if (row.span.flashback === null) {
      errors.push(`${at}：beat「${beatId}」屬於別章，需要 x-flashback`)
      continue
    }
    if (home === undefined) {
      errors.push(`${at}：beat「${beatId}」不屬於任何切點，x-flashback「${row.span.flashback}」無從對照`)
      continue
    }
    const homeId = text(home.cut_slug)
    if (row.span.flashback !== homeId) errors.push(`${at}：x-flashback「${row.span.flashback}」與主章「${homeId}」不符`)
  }

  for (const beatId of [...currentRoots].sort()) {
    if (citedRoots.has(beatId)) continue
    missing.push(beatId)
    const message = `這章的 beat「${beatId}」沒有在正文出現`
    if (requireComplete) errors.push(message)
    else warnings.push(message)
  }

  return { ok: errors.length === 0, errors, warnings, cited, missing }
}

function parseArgs(argv) {
  const parsed = { input: null, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') parsed.json = true
    else if (arg === '--input') {
      const value = argv[(index += 1)]
      if (typeof value !== 'string' || value === '') return null
      parsed.input = value
    } else return null
  }
  if (parsed.input === null) return null
  return parsed
}

/**
 * One input file holding a whole validateSpans object, so the contract can be checked from CI or
 * a hook without a book layout. Exit: 0 = ok, 1 = not ok, 2 = bad invocation or unreadable file.
 */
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
  let raw
  try {
    raw = fs.readFileSync(parsed.input, 'utf8')
  } catch (error) {
    process.stderr.write(`無法讀取輸入檔：${parsed.input}（${error.message}）\n`)
    return 2
  }
  let input
  try {
    input = JSON.parse(raw)
  } catch (error) {
    process.stderr.write(`輸入檔 JSON 解析失敗：${parsed.input}（${error.message}）\n`)
    return 2
  }

  const result = validateSpans(input)
  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return result.ok ? 0 : 1
  }
  process.stdout.write(`${result.ok ? 'PASS' : 'FAIL'}\n`)
  for (const message of result.errors) process.stdout.write(`  阻断 ${message}\n`)
  for (const message of result.warnings) process.stdout.write(`  提醒 ${message}\n`)
  return result.ok ? 0 : 1
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = {
  USAGE,
  parseArgs,
  parseSpans,
  rootOf,
  validateSpans,
}
