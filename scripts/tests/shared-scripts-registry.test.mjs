import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The shared tree is the single source of the per-skill copies. Two things can
 * silently break that: a shared file nobody registered in the manifest (so it is
 * never materialized), and a shared script that requires a sibling which stayed
 * behind in one skill (so the source only runs after a copy is installed).
 */

const root = resolve(import.meta.dirname, "..", "..");
const shared = join(root, "packages", "knowledge", "oh-story", "shared");
const skills = join(root, "packages", "knowledge", "oh-story", "skills");
const manifest = JSON.parse(readFileSync(join(shared, "manifest.json"), "utf8"));
const assets = new Map(manifest.assets.map((asset) => [asset.file, asset]));
const scriptsDir = join(shared, "scripts");
const scripts = readdirSync(scriptsDir).filter((name) => name.endsWith(".js")).sort();

function resolves(target) {
  const base = join(scriptsDir, target);
  return existsSync(base) || existsSync(base + ".js") || existsSync(base + ".json") || existsSync(join(base, "index.js"));
}

describe("shared script registry", () => {
  it("registers every shared script in the manifest", () => {
    const unregistered = scripts.filter((name) => !assets.has("scripts/" + name));
    assert.deepEqual(unregistered, [], "shared script without a manifest entry");
  });

  it("names only existing consumer skills", () => {
    const present = new Set(readdirSync(skills));
    for (const [file, asset] of assets) {
      for (const consumer of asset.consumers) {
        assert.ok(present.has(consumer), file + " names a missing skill: " + consumer);
      }
    }
  });

  it("keeps every shared script's relative require inside shared/scripts", () => {
    const missing = [];
    for (const name of scripts) {
      const text = readFileSync(join(scriptsDir, name), "utf8");
      // Only real require assignments, not paths quoted in comments or help text.
      for (const match of text.matchAll(/^\s*(?:const|let|var)\s+[^\n=]*=\s*require\(["'](\.[^"']+)["']\)/gmu)) {
        if (!resolves(match[1])) missing.push(name + ": " + match[1]);
      }
    }
    assert.deepEqual(missing, [], "shared script requires a file that is not shared");
  });
});
