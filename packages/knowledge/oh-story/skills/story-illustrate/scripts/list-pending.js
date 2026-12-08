#!/usr/bin/env node
/**
 * Lists the IMG- entries of a book's visual-prompts.md and their illustration status.
 *
 * Usage:
 *   node scripts/list-pending.js [--json] [--pending-only] [--project <书目录>] [<图片提示词路径>]
 * Exit: 0 = listing produced, 2 = invalid invocation, 3 = visual prompts or book not found.
 *
 * This script never calls a model and never writes files: it only reports what a batch would
 * produce, so the confirmation step in SKILL.md has an exact list to show the author.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const layoutCore = require('./layout.js')

const USAGE = '用法: node scripts/list-pending.js [--json] [--pending-only] [--project <书目录>] [<图片提示词路径>]\n'

const HEADING = /^##\s+IMG-([A-Z0-9][A-Z0-9-]*)\s*·\s*(.+?)\s*$/
const FIELD = /^-\s*([^：:]{1,12})[：:]\s*(.*)$/
const ILLUSTRATION_DIRS = ['illustrations', '插画', '插圖']
const VERSION_FILE = /^IMG-([A-Z0-9][A-Z0-9-]*)_v(\d+)\.(?:png|jpe?g|webp)$/iu

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function parseEntries(text) {
  const entries = []
  let current = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const heading = HEADING.exec(line)
    if (heading) {
      current = { id: heading[1], name: heading[2], purpose: '' }
      entries.push(current)
      continue
    }
    if (line.startsWith('## ')) {
      current = null
      continue
    }
    if (current === null) continue
    const field = FIELD.exec(line)
    if (field && field[1] === '用途') current.purpose = field[2].trim()
  }
  return entries
}

/** Highest version already on disk for each IMG id, across canonical and legacy directories. */
function loadVersions(root) {
  const versions = new Map()
  for (const dir of ILLUSTRATION_DIRS) {
    const full = path.join(root, dir)
    if (!fs.existsSync(full)) continue
    for (const name of fs.readdirSync(full)) {
      const match = VERSION_FILE.exec(name)
      if (!match) continue
      const id = match[1]
      const version = Number(match[2])
      if (!versions.has(id) || versions.get(id) < version) versions.set(id, version)
    }
  }
  return versions
}

function list(file, options = {}) {
  const text = readText(file)
  if (text === null) return { ok: false, reason: `无法读取图片提示词：${file}` }

  const root = options.project ?? path.dirname(path.dirname(file))
  const versions = loadVersions(root)
  const items = parseEntries(text).map((entry) => {
    const version = versions.get(entry.id) ?? 0
    const next = version + 1
    return {
      id: `IMG-${entry.id}`,
      name: entry.name,
      purpose: entry.purpose,
      status: version > 0 ? 'done' : 'pending',
      version,
      target: `illustrations/IMG-${entry.id}_v${next}.png`
    }
  })
  const pending = items.filter((item) => item.status === 'pending')
  return { ok: true, file, root, items, pending }
}

function parseArgs(argv) {
  const parsed = { json: false, pendingOnly: false, project: null, file: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') parsed.json = true
    else if (arg === '--pending-only') parsed.pendingOnly = true
    else if (arg === '--project') parsed.project = argv[(index += 1)] || null
    else if (arg.startsWith('-')) return null
    else if (parsed.file === null) parsed.file = arg
    else return null
  }
  if (parsed.project === null && parsed.file === null) return null
  return parsed
}

function resolveTargets(parsed) {
  if (parsed.file) return { file: path.resolve(parsed.file), project: parsed.project ? path.resolve(parsed.project) : null }
  const project = path.resolve(parsed.project)
  try {
    const layout = layoutCore.resolveBookLayout(project)
    return { file: layout.path('visualPrompts'), project }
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
  const report = list(targets.file, { project: targets.project })
  if (!report.ok) {
    process.stderr.write(`${report.reason}\n`)
    return 3
  }

  const items = parsed.pendingOnly ? report.pending : report.items
  if (parsed.json) {
    process.stdout.write(`${JSON.stringify({ file: report.file, pending: report.pending.length, items }, null, 2)}\n`)
  } else if (items.length === 0) {
    process.stdout.write('没有待出图的 IMG 条目。\n')
  } else {
    process.stdout.write(`${report.file}\n`)
    for (const item of items) {
      const mark = item.status === 'pending' ? '待出图' : `已出图 v${item.version}`
      process.stdout.write(`  ${item.id}（${item.name}）· ${mark} → ${item.target}\n`)
    }
    process.stdout.write(`共 ${items.length} 条，其中待出图 ${report.pending.length} 条。\n`)
  }
  return 0
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = { list, parseArgs, parseEntries, loadVersions, ILLUSTRATION_DIRS }
