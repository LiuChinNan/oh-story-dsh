/**
 * Materializes an overlay fixture into a temporary directory.
 *
 * A fixture directory under `scripts/demo-fixtures/story/` that carries an
 * `overlay.json` stores only its delta against a base book: every file inside
 * it overrides or adds to the base, and `remove` lists base paths it deletes.
 * Tests call `fixtureDir(name)` and get a complete, independent book; the
 * repository keeps one copy of the shared book instead of one per fixture.
 *
 * The materialized directory equals the previously committed fixture byte for
 * byte (verified when the overlay was introduced), so tests read the same
 * content at the same relative paths.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const STORY = fileURLToPath(new URL("../../demo-fixtures/story", import.meta.url));
const cache = new Map();
const tempDirs = [];

const cleanup = () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs.length = 0;
};
process.once("exit", cleanup);

/** Returns the materialized path of a story fixture, cached per process. */
export function fixtureDir(name) {
  if (cache.has(name)) return cache.get(name);
  const root = join(STORY, name);
  if (!existsSync(root)) throw new Error(`unknown story fixture: ${String(name)}`);
  const manifestPath = join(root, "overlay.json");
  if (!existsSync(manifestPath)) {
    cache.set(name, root);
    return root;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), `oh-story-${name}-`));
  tempDirs.push(dir);
  cpSync(join(STORY, manifest.base), dir, { recursive: true });
  for (const rel of manifest.remove) rmSync(join(dir, rel), { recursive: true, force: true });
  cpSync(root, dir, {
    recursive: true,
    filter: (src) => basename(src) !== "overlay.json",
  });
  cache.set(name, dir);
  return dir;
}
