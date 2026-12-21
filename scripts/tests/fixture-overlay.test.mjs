import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";

import { fixtureDir } from "./helpers/fixture-overlay.mjs";

/**
 * Guards for the overlay fixture family.
 *
 * These encode failures that actually happened while building it: a manifest
 * that removed a path the base never had, an overlay that both removed and
 * provided the same file, a materialized sub book missing its kept chapters,
 * a working directory committed into a fixture, and an exit cleanup that
 * deleted a real fixture because it was cached like a temp copy.
 */
const STORY = join(import.meta.dirname, "..", "demo-fixtures", "story");
const names = () => readdirSync(STORY, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const overlays = () =>
  names()
    .filter((name) => existsSync(join(STORY, name, "overlay.json")))
    .map((name) => ({ name, manifest: JSON.parse(readFileSync(join(STORY, name, "overlay.json"), "utf8")) }));

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

describe("overlay fixture family", () => {
  it("names an existing base and removes only paths the base owns", () => {
    for (const { name, manifest } of overlays()) {
      assert.equal(typeof manifest.base, "string", `${name}: base 必須是字串`);
      const base = join(STORY, manifest.base);
      assert.ok(existsSync(base), `${name}: base 不存在 ${manifest.base}`);
      assert.ok(Array.isArray(manifest.remove), `${name}: remove 必須是陣列`);
      for (const rel of manifest.remove) {
        assert.ok(existsSync(join(base, rel)), `${name}: remove 列了 base 沒有的 ${rel}`);
      }
    }
  });

  it("never removes a path it also provides", () => {
    for (const { name, manifest } of overlays()) {
      for (const rel of manifest.remove) {
        assert.equal(existsSync(join(STORY, name, rel)), false, `${name}: ${rel} 同時被 remove 與提供`);
      }
    }
  });

  it("materializes every sub fixture with chapters 9-13 and a checkpoint", () => {
    for (const name of names().filter((n) => n.startsWith("antqueen-sub-"))) {
      const dir = fixtureDir(name);
      const chapters = readdirSync(join(dir, "chapters"));
      for (const chapter of [9, 10, 11, 12, 13]) {
        assert.ok(chapters.some((file) => file.includes(`第${String(chapter).padStart(3, "0")}章`)), `${name}: 缺第${chapter}章`);
      }
      assert.ok(existsSync(join(dir, "tracking/_tracking-state.json")), `${name}: 缺 checkpoint`);
    }
  });

  it("carries no working directory inside a fixture", () => {
    for (const name of names()) {
      const work = join(STORY, name, ".story", "work");
      assert.equal(existsSync(work), false, `${name}: .story/work 不該進 fixture`);
    }
  });

  it("exit cleanup removes only temp copies, never a real fixture directory", () => {
    const helper = pathToFileURL(join(import.meta.dirname, "helpers", "fixture-overlay.mjs")).href;
    const child = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `import { fixtureDir } from ${JSON.stringify(helper)}; fixtureDir("蟻后的前夜");`],
      { cwd: join(import.meta.dirname, "..", ".."), encoding: "utf8" }
    );
    assert.equal(child.status, 0, child.stderr);
    assert.ok(existsSync(join(STORY, "蟻后的前夜", "chapters")), "非 overlay 的 fixture 原目錄不得被清理刪除");
  });
});
