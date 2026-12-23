import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
/* global process */

/**
 * Every document in docs/ that a generator in scripts/ writes is a tracked file.
 * If nobody runs the generator's own --check, the page rots silently: the schema
 * changed, the diagram page kept the old fields, and the next reader trusts it.
 * Before this test existed, only the layout contract was gated (by
 * scripts/tests/layout-contract-sync.test.mjs); docs/api/index.html was already
 * stale at the time the gate was added.
 *
 * The list of guarded generators is not written here. It is derived from the
 * repository: a script under scripts/ counts as a guarded generator when it
 * accepts a --check flag and names a tracked file under docs/ as its output.
 * That way a future generator is picked up automatically instead of having to be
 * remembered, and prose references such as "見 `docs/DATA-CONTRACT.md`" are
 * ignored because they are not tracked generated outputs.
 *
 * scripts/sync-layout-contract.mjs writes a generated .ts module, not a file
 * under docs/, so the derivation does not find it. It is listed explicitly
 * below for uniformity: the same generated-artefact class is then covered by one
 * aggregate (docs:check) instead of two unrelated entry points. It stays
 * harmless as a double guard, because scripts/tests/layout-contract-sync.test.mjs
 * already runs the same command.
 */

const root = resolve(import.meta.dirname, "..", "..");

const scriptsDir = join(root, "scripts");

/** Explicit opt-ins the path derivation cannot see, with the reason above. */
const MANUAL_GENERATORS = ["sync-layout-contract.mjs"];

const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const isTracked = (relativePath) =>
  spawnSync("git", ["ls-files", "--error-unmatch", "--", relativePath], {
    cwd: root,
    encoding: "utf8"
  }).status === 0;

/** True when the script declares a --check mode it can be run with. */
const supportsCheck = (source) => /["'`]--check["'`]/.test(source);

/**
 * Output paths under docs/ that the script itself refers to, in the two forms
 * the generators use: join(root, "docs", …) or a literal "docs/….md" string.
 */
function referencedDocPaths(source) {
  const paths = new Set();
  for (const match of source.matchAll(/\bjoin\(\s*(?:root|__dirname)\s*((?:\s*,\s*"[^"]+")+)/g)) {
    const segments = [...match[1].matchAll(/"([^"]+)"/g)].map((segment) => segment[1]);
    if (segments[0] !== "docs") continue;
    paths.add(segments.join("/"));
  }
  for (const match of source.matchAll(/"(docs\/[^"\s]+)"/g)) {
    paths.add(match[1]);
  }
  return [...paths];
}

/**
 * A generator needs a docs freshness gate when it writes (writeFileSync) and the
 * file it names under docs/ is tracked. Prose mentions of other docs files, and
 * generated copies that are deliberately git-ignored, do not qualify.
 */
const detectedGenerators = readdirSync(scriptsDir)
  .filter((name) => name.endsWith(".mjs"))
  .filter((name) => {
    const source = readFileSync(join(scriptsDir, name), "utf8");
    if (!supportsCheck(source) || !/\bwriteFileSync\(/.test(source)) return false;
    return referencedDocPaths(source).some(isTracked);
  })
  .sort();

const guardedGenerators = [...new Set([...detectedGenerators, ...MANUAL_GENERATORS])].sort();

describe("generated documents stay fresh", () => {
  it("derives at least the known docs generators from scripts/", () => {
    // Guards the derivation itself: if this set collapses to the manual list, the
    // scan is broken and the aggregate would pass while nothing is checked.
    for (const name of ["build-api-diagrams.mjs", "build-kind-inventory.mjs", "build-adult-template-doc.mjs"]) {
      assert.ok(detectedGenerators.includes(name), `${name} should be detected as a docs generator`);
    }
  });

  it("every docs generator is listed in the docs:check aggregate", () => {
    const aggregate = packageJson.scripts["docs:check"];
    assert.equal(typeof aggregate, "string", "package.json must define a docs:check script");
    // The aggregate may call the checks by their own names (other docs cite those
    // names), so resolve each entry to the command it actually runs.
    const runCommands = aggregate
      .split("&&")
      .map((command) => command.trim())
      .filter(Boolean)
      .map((command) => {
        const scripted = /^pnpm\s+([\w:.-]+)$/.exec(command);
        return scripted ? String(packageJson.scripts[scripted[1]] ?? command) : command;
      });
    for (const name of guardedGenerators) {
      assert.ok(
        runCommands.some((command) => command.includes(name) && command.includes("--check")),
        `docs:check must run "node scripts/${name} --check" (resolved: ${runCommands.join(" | ")})`
      );
    }
  });

  it("verify still runs docs:check", () => {
    const verify = packageJson.scripts.verify;
    assert.ok(
      /\bpnpm docs:check\b/.test(verify),
      "the verify chain must include pnpm docs:check, otherwise the gate only runs by hand"
    );
  });

  it("each listed --check command exits 0", () => {
    for (const name of guardedGenerators) {
      const result = spawnSync(process.execPath, [join(scriptsDir, name), "--check"], {
        cwd: root,
        encoding: "utf8"
      });
      const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
      assert.equal(
        result.status,
        0,
        `node scripts/${name} --check failed (a generated document is stale):\n${output}`
      );
    }
  });
});
