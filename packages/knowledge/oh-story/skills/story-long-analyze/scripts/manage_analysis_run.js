#!/usr/bin/env node
"use strict";
/**
 * Plan, commit, split, and recover long-analysis batches.
 *
 * Runtime state lives only in the managed block of `_progress.md`. Plans are
 * printed as JSON and are never persisted. Batch caches are complete recovery
 * evidence, not a second state database. An existing chapter summary is never
 * overwritten: to redo a chapter, delete its summary and plan again.
 */

const fs = require("fs");
const path = require("path");
const {
  md5,
  isFile,
  existsPath,
  atomicWrite,
  decodeUtf8Strict,
  parseCsvRows,
  parseStrictInt,
} = require("./build_chapter_index.js");
const {
  inspect,
  sortKeysDeep,
  listMdFiles,
  resolveReal,
  toPosix,
} = require("./inspect_existing_assets.js");
const { RunError, countOccurrences, loadState, normalized, rangeMd5, readIndex, writeState } = require("./analysis-run-state.js");
const { CACHE_END, MODEL_START, MODEL_END, BATCH_ID_RE, POINT_HEADER_RE, POINT_TAG_RE, OBS_START, OBS_END, escapeRegExp, minPlotPoints, parseBatchId, parseCache, parseModelOutput, renderCache, renderSummary } = require("./analysis-run-parse.js");
const { MAX_CHAPTERS, MAX_CHARS, cacheComplete, cachePath, charsByChapter, completedBatch, isDir, listBatchCaches, parseChapterWindow, planCommand, relPosix, requireRoot, summaryPath } = require("./analysis-run-plan.js");
const { commitCommand, digestCommand, markStageCommand, repairCommand, splitCommand } = require("./analysis-run-commands.js");
const { computeProseMetrics, proseStatsCommand } = require("./analysis-run-metrics.js");




const SUBCOMMAND_HELP = {
  plan:
    "usage: manage_analysis_run.js plan --root DIR [--index PATH] [--expected-chapters N] [--intent continue|enhance] [--next N] [--chapters A-B]\n\n" +
    "Compute remaining analysis batches without mutating state.\n",
  commit:
    "usage: manage_analysis_run.js commit --root DIR --batch-id ID --input FILE [--range-md5 SHA] [--source-file PATH ...]\n\n" +
    "Validate and atomically commit one extraction batch into chapter summaries and _progress.md.\n",
  split:
    "usage: manage_analysis_run.js split --root DIR --batch-id ID [--at CHAPTER]\n\n" +
    "Split an oversized batch (at CHAPTER or auto-midpoint by char count) and persist the split boundary.\n",
  "repair-progress":
    "usage: manage_analysis_run.js repair-progress --root DIR [--batch-id ID]\n\n" +
    "Rebuild or recover _progress.md runtime state from existing verified summaries and caches.\n",
  "mark-stage":
    "usage: manage_analysis_run.js mark-stage --root DIR --stage stage1..stage6 [--status completed|completed_with_errors] [--output PATH] [--prepare]\n\n" +
    "Verify required outputs for a stage and record stage completion in _progress.md.\n",
  digest:
    "usage: manage_analysis_run.js digest --root DIR --part observations|chapters [--chapters A-B] [--fields LIST] [--points none|brief|full]\n\n" +
    "Emit compact observations or chapter summaries for downstream synthesis.\n",
  "prose-stats":
    "usage: manage_analysis_run.js prose-stats (--root DIR [--index PATH] [--chapters A-B] | --file PATH) [--format json|markdown]\n\n" +
    "Measure deterministic prose metrics (char count, paragraph median, dialogue ratio, punctuation, POV) with author-note stripping. Defaults to <root>/chapter_index.csv when --root is used.\n",
};

function printHelp(command = null) {
  if (command && SUBCOMMAND_HELP[command]) {
    process.stdout.write(SUBCOMMAND_HELP[command]);
    return;
  }
  process.stdout.write(
    "usage: manage_analysis_run.js {plan,commit,split,repair-progress,mark-stage,digest,prose-stats} ...\n\n" +
    "Plan, commit, split, recover, and measure prose stats for long-analysis batches.\n" +
    "Run `manage_analysis_run.js <subcommand> --help` for subcommand flags.\n"
  );
}

function parseArgs(argv) {
  if (!argv.length) {
    throw new Error("command is required (choose from: plan, commit, split, repair-progress, mark-stage, digest, prose-stats)");
  }
  if (argv[0] === "-h" || argv[0] === "--help") {
    printHelp();
    return { help: true };
  }
  const command = argv[0];
  const rest = argv.slice(1);
  if (!["plan", "commit", "split", "repair-progress", "mark-stage", "digest", "prose-stats"].includes(command)) {
    throw new Error(`unknown_command:${command}`);
  }
  const args = {
    command,
    root: null,
    index: null,
    expectedChapters: null,
    intent: "continue",
    next: null,
    chapters: null,
    input: null,
    batchId: null,
    rangeMd5: null,
    sourceFiles: [],
    at: null,
    stage: null,
    status: "completed",
    output: null,
    prepare: false,
    part: null,
    fields: null,
    points: "none",
    file: null,
    format: "json",
  };

  for (let i = 0; i < rest.length; i += 1) {
    const tok = rest[i];
    if (tok === "-h" || tok === "--help") {
      printHelp(command);
      return { help: true };
    }
    let flag = tok;
    let inlineVal = null;
    const eqIdx = tok.indexOf("=");
    if (tok.startsWith("--") && eqIdx !== -1) {
      flag = tok.slice(0, eqIdx);
      inlineVal = tok.slice(eqIdx + 1);
    }
    const nextVal = () => {
      if (inlineVal !== null) return inlineVal;
      if (i + 1 >= rest.length) throw new Error(`missing_argument:${flag}`);
      i += 1;
      return rest[i];
    };
    const nextInt = () => {
      const raw = nextVal();
      const v = parseStrictInt(raw);
      if (v === null) throw new Error(`invalid_int:${flag}:${raw}`);
      return v;
    };

    if (flag === "--root") args.root = nextVal();
    else if (flag === "--index") args.index = nextVal();
    else if (flag === "--expected-chapters" && command === "plan") args.expectedChapters = nextInt();
    else if (flag === "--intent" && command === "plan") {
      const v = nextVal();
      if (v !== "continue" && v !== "enhance") throw new Error(`invalid_intent:${v}`);
      args.intent = v;
    } else if (flag === "--next" && command === "plan") args.next = nextInt();
    else if (flag === "--chapters" && (command === "plan" || command === "digest" || command === "prose-stats")) args.chapters = nextVal();
    else if (flag === "--file" && command === "prose-stats") args.file = nextVal();
    else if (flag === "--format" && command === "prose-stats") {
      const v = nextVal();
      if (v !== "json" && v !== "markdown") throw new Error(`invalid_format:${v}`);
      args.format = v;
    } else if (flag === "--input" && command === "commit") args.input = nextVal();
    else if (flag === "--batch-id" && (command === "commit" || command === "split" || command === "repair-progress")) args.batchId = nextVal();
    else if (flag === "--range-md5" && command === "commit") args.rangeMd5 = nextVal();
    else if (flag === "--source-file" && command === "commit") args.sourceFiles.push(nextVal());
    else if (flag === "--at" && command === "split") args.at = nextInt();
    else if (flag === "--stage" && command === "mark-stage") {
      const v = nextVal();
      if (!["stage1", "stage2", "stage3", "stage4", "stage5", "stage6"].includes(v)) throw new Error(`invalid_stage:${v}`);
      args.stage = v;
    } else if (flag === "--status" && command === "mark-stage") {
      const v = nextVal();
      if (v !== "completed" && v !== "completed_with_errors") throw new Error(`invalid_status:${v}`);
      args.status = v;
    } else if (flag === "--output" && command === "mark-stage") args.output = nextVal();
    else if (flag === "--prepare" && command === "mark-stage") args.prepare = true;
    else if (flag === "--part" && command === "digest") {
      const v = nextVal();
      if (v !== "observations" && v !== "chapters") throw new Error(`invalid_part:${v}`);
      args.part = v;
    } else if (flag === "--fields" && command === "digest") args.fields = nextVal();
    else if (flag === "--points" && command === "digest") {
      const v = nextVal();
      if (!["none", "brief", "full"].includes(v)) throw new Error(`invalid_points:${v}`);
      args.points = v;
    } else {
      throw new Error(`unknown_argument:${tok}`);
    }
  }

  if (!args.root && !(command === "prose-stats" && args.file)) throw new Error("--root is required");
  if (command === "commit" && (!args.input || !args.batchId)) throw new Error("--input and --batch-id are required");
  if (command === "split" && !args.batchId) throw new Error("--batch-id is required");
  if (command === "mark-stage" && !args.stage) throw new Error("--stage is required");
  if (command === "digest" && !args.part) throw new Error("--part is required");
  return args;
}

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
    if (args.help) return 0;
  } catch (err) {
    process.stderr.write(`error: ${err.message}\n`);
    return 2;
  }

  const handlers = {
    plan: planCommand,
    commit: commitCommand,
    split: splitCommand,
    "repair-progress": repairCommand,
    "mark-stage": markStageCommand,
    digest: digestCommand,
    "prose-stats": proseStatsCommand,
  };

  try {
    const payload = handlers[args.command](args);
    if (args.command === "digest") {
      process.stdout.write(payload.text);
      return 0;
    }
    if (args.command === "prose-stats" && args.format === "markdown") {
      process.stdout.write(payload.markdown_table);
      return 0;
    }
    process.stdout.write(JSON.stringify(sortKeysDeep(payload), null, 2) + "\n");
    return payload.ok === false ? 2 : 0;
  } catch (err) {
    const payload = {
      ok: false,
      error: err instanceof RunError ? err.code : "io_error",
      detail: err && err.message ? err.message : String(err),
    };
    if (err instanceof RunError && err.authorMessage) {
      payload.author_message = err.authorMessage;
    }
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
    return 2;
  }
}

module.exports = {
  RunError,
  planCommand,
  commitCommand,
  splitCommand,
  repairCommand,
  markStageCommand,
  digestCommand,
  proseStatsCommand,
  computeProseMetrics,
  main,
};

if (require.main === module) {
  process.exitCode = main();
}
